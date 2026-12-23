/**
 * رفع وسائط المركز (صور وفيديو) — v3.7.1
 * ★ v3.18: GET = قائمة الوسائط المخزنة للإدارة/المساعد (تبويب «الوسائط المخزنة»)
 *   مع فحص استخدام شامل (سلايدر/إعلانات/تكوينات/فواتير/…) وتصنيف كل ملف: مستخدم أم يتيم
 * ★ v3.7.1: الحفظ في MongoDB عبر GridFS بدل القرص — بيئات الاستضافة السحابية
 *   (Serverless/Lambda) تجعل مجلد التطبيق للقراءة فقط وكان الرفع يفشل بخطأ EROFS.
 *   (النظام الأقدم كان يخزن base64 في مستند الإعدادات — حد MongoDB 16MB كان يفشل
 *    حفظ أي فيديو؛ ثم انتقلنا للقرص؛ الآن GridFS = يعمل في كل البيئات وبدون حدود)
 * POST /api/media  (FormData: file) → { ok, url: "/api/media/<name>" }
 * صلاحيات: الإدارة والمساعد فقط
 * ★ v3.32: PDF الكتب الإلكترونية بلا حد للحجم (رفع تدفّقي يصمد للملفات الضخمة)
 */
import { NextRequest } from "next/server";
import { ok, fail, handle } from "@/lib/api-helpers";
import { requireUser } from "@/lib/auth";
import { putMedia, putMediaStream, listMedia } from "@/lib/media-store";
import { r2Configured } from "@/lib/r2";
import { scanMediaUsage, type MediaUsageKind } from "@/lib/media-usage";
import crypto from "crypto";

export const runtime = "nodejs";
export const maxDuration = 300;

const MAX_SIZE = 200 * 1024 * 1024; // 200MB حد الفيديو/الصور (بقي كما هو)
/* ★ v3.32: PDF الكتب الإلكترونية بلا حد للحجم — يُقبل أي ملف PDF مهما كان حجمه،
   ويُخزَّن بالتدفّق المباشر في GridFS دون تحميل كامل في الذاكرة */
const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "application/pdf": "pdf", // ★ v3.25: كتب القارئ الداخلي
};

/* ★ v3.32.1: خطة الامتداد — حين يرسل المتصفح MIME خاطئاً/فارغاً (octet-stream)
   نحكم من امتداد اسم الملف الحقيقي بدل رفض ملف سليم */
const EXT_BY_MIME_BY_EXT: Record<string, string> = {
  jpg: "jpg",
  jpeg: "jpg",
  png: "png",
  webp: "webp",
  gif: "gif",
  mp4: "mp4",
  webm: "webm",
  mov: "mov",
  pdf: "pdf",
};

/**
 * GET /api/media — قائمة ملفات GridFS من الأكبر إلى الأصغر
 * لكل ملف: الاسم/الحجم/النوع/التاريخ + usage (أين يستخدم) + used
 * ⚠️ عند تعذر الفحص: كل الملفات تعود used=true (وضع محافظ — الحماية أولاً)
 */
export async function GET() {
  return handle(async () => {
    await requireUser(["admin", "assistant"]);
    const files = await listMedia();
    const names = files.map((f) => f.name);
    let usage = new Map<string, MediaUsageKind[]>();
    let scanOk = true;
    try {
      usage = await scanMediaUsage(names);
    } catch (e) {
      scanOk = false;
      console.error("media usage scan failed:", (e as Error)?.message);
    }
    const rows = files.map((f) => {
      const u = usage.get(f.name) || [];
      return { ...f, usage: u, used: scanOk ? u.length > 0 : true };
    });
    const total = rows.reduce((s, f) => s + f.size, 0);
    const orphans = rows.filter((r) => !r.used);
    return ok({
      files: rows,
      /* ★ v3.33.1: هل تخزين R2 مفعّل؟ + مصدر كل ملف (r2/gridfs) — لعرض مكان التخزين وزر الترحيل */
      r2: r2Configured(),
      stats: {
        count: rows.length,
        total,
        orphans: orphans.length,
        orphanBytes: orphans.reduce((s, r) => s + r.size, 0),
        scanOk,
      },
    });
  });
}

export async function POST(req: NextRequest) {
  return handle(async () => {
    await requireUser(["admin", "assistant"]);
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!file || typeof file === "string") return fail(400, "لم يُرفق أي ملف");
    const f = file as File;

    const mime = f.type || "application/octet-stream";
    let ext = EXT_BY_MIME[mime];
    /* ★ v3.32.1: بعض المتصفحات وWebView وأدلة ملفات أندرويد ترسل application/octet-stream
       أو نوعاً فارغاً لملفات PDF (خاصة المنزّلة من تطبيقات أخرى) فكان الرفع يُرفض
       رغم أن الملف سليم — نعتمد امتداد اسم الملف الحقيقي كخطة ثانية قبل أي رفض */
    if (!ext) {
      const e2 = (f.name || "").toLowerCase().split(".").pop() || "";
      ext = EXT_BY_MIME_BY_EXT[e2] || "";
      if (ext) console.log(`media upload: mime fallback «${mime}» → ext «${ext}» (file: ${f.name})`);
    }
    if (!ext)
      return fail(415, "صيغة غير مدعومة — الصور (JPG/PNG/WebP) والفيديو (MP4/WebM/MOV) وPDF فقط");

    const name = `${Date.now()}-${crypto.randomBytes(6).toString("hex")}.${ext}`;

    /* ★ v3.32: PDF بلا حد للحجم — تدفّق مباشر إلى GridFS مهما كان حجم الملف */
    if (ext === "pdf") {
      /* التخزين بالنوع الصحيح دائماً — حتى عندما أرسل المتصفح octet-stream */
      await putMediaStream(name, f.stream(), ext === "pdf" ? "application/pdf" : mime);
      return ok({ url: `/api/media/${name}`, type: "pdf", size: f.size });
    }

    if (f.size > MAX_SIZE)
      return fail(413, "الملف أكبر من الحد المسموح (200MB)");

    const buf = Buffer.from(await f.arrayBuffer());
    await putMedia(name, buf, mime);
    return ok({ url: `/api/media/${name}`, type: mime.startsWith("video") ? "video" : "image", size: f.size });
  });
}
