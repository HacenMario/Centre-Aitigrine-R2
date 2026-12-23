/**
 * مخزن وسائط المركز — GridFS في MongoDB (v3.7.1)
 * ★ سبب التغيير: بيئات الاستضافة السحابية (Serverless/Lambda) تجعل مجلد التطبيق
 *   للقراءة فقط — كان رفع الصور/الفيديو يفشل بالخطأ:
 *   "EROFS: read-only file system, open '/var/task/uploads/…'"
 * ★ الحل: حفظ الملفات داخل MongoDB عبر GridFS —
 *   - تعمل في أي بيئة (محلية أو سحابية) بلا مجلدات كتابة
 *   - الملفات دائمة تُحفظ مع قاعدة البيانات (لا تضيع مع إعادة النشر)
 *   - تدعم الملفات الأكبر من 16MB عبر التقسيم التلقائي لقطع 255KB
 *   - الروابط تبقى كما هي /api/media/<name> — لا تغيير في الواجهة ولا في البيانات
 * الملفات القديمة المرفوعة على القرص (بيئة محلية سابقة) تُقرأ كخطة بديلة تلقائياً.
 */
import { GridFSBucket } from "mongodb";
import { connectDB } from "./mongo";
import fs from "fs";
import path from "path";
import { Readable } from "stream";

const BUCKET_NAME = "media";

/** حاوية GridFS لوسائط المركز (كائن خفيف — يُنشأ عند كل طلب على الاتصال المشترك) */
export async function mediaBucket(): Promise<GridFSBucket> {
  const conn = await connectDB();
  const db = conn.connection?.db;
  if (!db) throw new Error("قاعدة البيانات غير مهيأة — تعذر الوصول إلى GridFS");
  return new GridFSBucket(db, { bucketName: BUCKET_NAME });
}

/** حفظ ملف في GridFS */
export async function putMedia(name: string, buf: Buffer, contentType: string): Promise<void> {
  const bucket = await mediaBucket();
  /* ★ v3.10: حذف أي نسخ سابقة بنفس الاسم أولاً — كان GridFS يراكم تكرارات
     والقراءة (limit:1) قد تعيد النسخة القديمة! */
  try {
    const old = await bucket.find({ filename: name }, { limit: 20 }).toArray();
    for (const f of old) {
      try { await bucket.delete(f._id); } catch {}
    }
  } catch {}
  await new Promise<void>((resolve, reject) => {
    const up = bucket.openUploadStream(name, { contentType });
    up.on("finish", () => resolve());
    up.on("error", reject);
    up.end(buf);
  });
}

/**
 * ★ v3.32: حفظ بالتدفّق المباشر — لملفات PDF الكبيرة (الكتب الإلكترونية بلا حد للحجم).
 * لا يحمّل الملف كاملاً في الذاكرة (كان arrayBuffer يستهلك الذاكرة ويُسقط الرفوع الضخمة
 * بخطأ عام «حاول مجدداً») — الوارد يُمرَّر قطعة قطعة إلى GridFS مهما كان حجمه.
 */
export async function putMediaStream(name: string, source: ReadableStream, contentType: string): Promise<void> {
  const bucket = await mediaBucket();
  try {
    const old = await bucket.find({ filename: name }, { limit: 20 }).toArray();
    for (const f of old) {
      try { await bucket.delete(f._id); } catch {}
    }
  } catch {}
  await new Promise<void>((resolve, reject) => {
    const up = bucket.openUploadStream(name, { contentType });
    up.on("finish", () => resolve());
    up.on("error", (e) => {
      try { source.cancel(); } catch {}
      reject(e);
    });
    Readable.fromWeb(source as unknown as import("stream/web").ReadableStream)
      .on("error", (e) => {
        try { up.destroy(e); } catch {}
        reject(e);
      })
      .pipe(up);
  });
}

/** معلومات ملف في GridFS — حجمه بالبايت، أو null إن لم يوجد */
export async function mediaMeta(
  name: string
): Promise<{ size: number; contentType: string } | null> {
  const bucket = await mediaBucket();
  const files = await bucket
    .find({ filename: name }, { limit: 1 })
    .toArray();
  if (!files.length) return null;
  return { size: files[0].length, contentType: files[0].contentType || "" };
}

/** فتح ملف من GridFS كتدفق — يدعم مجالاً اختيارياً (نمط HTTP الشامل start..end) */
export async function openMedia(
  name: string,
  startInclusive?: number,
  endInclusive?: number
): Promise<ReadableStream> {
  const bucket = await mediaBucket();
  /* نهاية GridFS حصرية (exclusive) — نحوّلها من نمط HTTP الشامل */
  const opts: { start: number; end?: number } = { start: startInclusive ?? 0 };
  if (typeof endInclusive === "number") opts.end = endInclusive + 1;
  const node = bucket.openDownloadStreamByName(name, opts);
  /* تجاهل انقطاع العميل — يمنع أعطال unhandled error */
  node.on("error", () => node.destroy());
  return Readable.toWeb(node) as unknown as ReadableStream;
}

/* ─────────────── v3.18: إدارة الوسائط المخزنة ─────────────── */

export type MediaFileRow = {
  name: string;
  size: number;
  contentType: string;
  date: string; // ISO
};

/** قائمة كل ملفات GridFS مرتبة من الأكبر — تبويب «الوسائط المخزنة» */
export async function listMedia(): Promise<MediaFileRow[]> {
  const bucket = await mediaBucket();
  const files = await bucket.find({}).sort({ length: -1 }).toArray();
  return files.map((f) => ({
    name: f.filename,
    size: f.length || 0,
    contentType: f.contentType || "",
    date: f.uploadDate ? new Date(f.uploadDate).toISOString() : "",
  }));
}

/**
 * حذف ملف من GridFS باسمه — v3.18
 * bucket.delete الرسمي ينظف media.files + كل قطعه في media.chunks معاً بلا بقايا.
 * يعيد البايتات المحررة، أو null إن لم يوجد الملف.
 * ⛔ الاستدعاء مسؤولية المسار: يجب فحص scanMediaUsage أولاً ورفض الملفات المستخدمة.
 */
export async function deleteMediaByName(name: string): Promise<number | null> {
  const bucket = await mediaBucket();
  const files = await bucket.find({ filename: name }).toArray();
  if (!files.length) return null;
  let freed = 0;
  for (const f of files) {
    freed += f.length || 0;
    await bucket.delete(f._id);
  }
  return freed;
}

/* ─────────────── v3.32.2: الرفع المجزّأ فوق حدود جسم الطلب ───────────────
 * الاستضافة السحابية (Vercel Serverless) ترفض أي طلب يتجاوز 4.5MB قبل بلوغ
 * الكود أصلاً — فكانت PDF الكتب الكبيرة (>4.5MB) تفشل بخطأ عام «حاول مجدداً»
 * بينما تنجح الصغيرة (بعضها يقبل وبعضها يرفض). الحل: العميل يقسّم الملف قطعاً
 * صغيرة آمنة، وكل قطعة طلب مستقل يُخزَّن في GridFS، ثم تُجمَّع القطع بالترتيب
 * تدفّقياً (بلا تحميل كامل في الذاكرة) وتُنظَّف القطع الوسيطة فوراً.
 */

/** بادئة أسماء ملفات القطع الوسيطة في GridFS (نفس الدلو media) */
export const CHUNK_PREFIX = "__chunk/";

/** اسم ملف قطعة داخل GridFS: __chunk/<uploadId>/<فهرس مبطَّن>.bin */
export function chunkName(uploadId: string, index: number): string {
  return `${CHUNK_PREFIX}${uploadId}/${String(index).padStart(6, "0")}.bin`;
}

/** قطع جلسة رفع واحدة مرتبة بالفهرس: [{ index, name, length }] */
export async function listChunkSession(
  uploadId: string
): Promise<{ index: number; name: string; length: number }[]> {
  const bucket = await mediaBucket();
  const files = await bucket
    .find({ filename: { $regex: `^${CHUNK_PREFIX}${uploadId}/` } })
    .toArray();
  /* ⚠️ الفهرس 0 شرعي — لا تستخدم || -1 على القيمة المحوَّلة (الصفر falsy!)
     فكان فهرس القطعة الأولى يتحول إلى -1 ويُحسب ناقصاً في التجميع */
  return files
    .map((f) => {
      const n = Number(f.filename.split("/").pop()?.replace(/\.bin$/, ""));
      return {
        index: Number.isFinite(n) && n >= 0 ? n : -1,
        name: f.filename,
        length: f.length || 0,
      };
    })
    .filter((c) => c.index >= 0)
    .sort((a, b) => a.index - b.index);
}

/**
 * تجميع قطع جلسة رفع في ملف نهائي واحد — تدفّقياً وبترتيب الفهرس.
 * تُرفض الجلسة إن نقصت أي قطعة (تعيد قائمة الفهارس الناقصة) بلا أي كتابة.
 * بعد النجاح تُحذف كل القطع الوسيطة. يعيد حجم الملف النهائي بالبايت.
 */
export async function assembleChunked(
  uploadId: string,
  total: number,
  finalName: string,
  contentType: string
): Promise<{ size: number }> {
  const bucket = await mediaBucket();
  const chunks = await listChunkSession(uploadId);
  const have = new Set(chunks.map((c) => c.index));
  const missing: number[] = [];
  for (let i = 0; i < total; i++) if (!have.has(i)) missing.push(i);
  if (missing.length)
    throw new Error(`قطع ناقصة: ${missing.slice(0, 10).join(", ")}${missing.length > 10 ? " …" : ""}`);

  await new Promise<void>((resolve, reject) => {
    let done = false;
    const up = bucket.openUploadStream(finalName, { contentType });
    up.on("finish", () => { done = true; resolve(); });
    up.on("error", (e) => { if (!done) reject(e); });

    /* تمرير القطع واحداً تلو الآخر بالترتيب — كل قطعة تدفّق كامل لا يحمَّل في الذاكرة */
    (async () => {
      try {
        for (const c of chunks) {
          const src = bucket.openDownloadStreamByName(c.name);
          await new Promise<void>((res, rej) => {
            src.on("error", rej);
            up.on("error", (e) => { try { src.destroy(); } catch {} rej(e); });
            src.on("end", () => res());
            src.pipe(up, { end: false });
          });
        }
        up.end();
      } catch (e) {
        if (!done) { try { up.destroy(e as Error); } catch {} reject(e as Error); }
      }
    })();
  });

  await deleteChunkSession(uploadId);
  return { size: (await mediaMeta(finalName))?.size ?? 0 };
}

/** حذف كل قطع جلسة رفع (إحباط/تنظيف) — يعيد عدد القطع المحذوفة */
export async function deleteChunkSession(uploadId: string): Promise<number> {
  const bucket = await mediaBucket();
  const files = await bucket
    .find({ filename: { $regex: `^${CHUNK_PREFIX}${uploadId}/` } })
    .toArray();
  for (const f of files) {
    try { await bucket.delete(f._id); } catch {}
  }
  return files.length;
}

/** حذف قطع الرفع المهجورة الأقدم من المدة المحددة (جلسات لم تكتمل) */
export async function purgeStaleChunks(maxAgeMs = 24 * 60 * 60 * 1000): Promise<number> {
  const bucket = await mediaBucket();
  const cutoff = new Date(Date.now() - maxAgeMs);
  const files = await bucket
    .find({ filename: { $regex: `^${CHUNK_PREFIX}` }, uploadDate: { $lt: cutoff } })
    .limit(200)
    .toArray();
  for (const f of files) {
    try { await bucket.delete(f._id); } catch {}
  }
  return files.length;
}

/* ───────── خطة بديلة: الملفات القديمة على القرص (توافق رجعي فقط) ───────── */

export function diskMediaStat(name: string): fs.Stats | null {
  try {
    return fs.statSync(path.join(process.cwd(), "uploads", name));
  } catch {
    return null;
  }
}

export function openDiskMedia(
  name: string,
  startInclusive?: number,
  endInclusive?: number
): ReadableStream {
  const full = path.join(process.cwd(), "uploads", name);
  const node = fs.createReadStream(full, {
    start: startInclusive ?? 0,
    ...(typeof endInclusive === "number" ? { end: endInclusive } : {}),
  });
  node.on("error", () => node.destroy());
  return Readable.toWeb(node) as unknown as ReadableStream;
}
