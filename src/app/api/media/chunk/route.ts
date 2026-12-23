/**
 * ★ v3.32.2 — رفع مجزّأ للملفات الكبيرة فوق حدود جسم الطلب (الخطوة 1: استقبال القطع)
 * السبب: الاستضافة السحابية (Vercel Serverless) ترفض أي جسم طلب يتجاوز ~4.5MB
 * قبل وصوله إلى الكود — فكانت ملفات PDF الأكبر من ذلك تفشل بخطأ عام «حاول مجدداً»
 * بينما تنجح الصغيرة. كل قطعة هنا طلب HTTP مستقل أصغر من الحد، وتُخزَّن في GridFS
 * باسم __chunk/<uploadId>/<index>.bin حتى تجميعها في /api/media/finalize.
 * POST /api/media/chunk (FormData: file, uploadId, index, total) → { ok, index }
 * DELETE /api/media/chunk (JSON: uploadId) → إحباط الجلسة وحذف كل قطعها
 * صلاحيات: الإدارة والمساعد فقط (نفس /api/media)
 */
import { NextRequest } from "next/server";
import { ok, fail, handle } from "@/lib/api-helpers";
import { requireUser } from "@/lib/auth";
import { putMediaStream, chunkName, deleteChunkSession, purgeStaleChunks } from "@/lib/media-store";

export const runtime = "nodejs";
export const maxDuration = 300;

/* القطعة الواحدة ≤4MB — أصغر من حد جسم الطلب في الاستضافة (4.5MB) بأمان */
const CHUNK_MAX = 4 * 1024 * 1024;
const ID_RE = /^[A-Za-z0-9]{16,64}$/;

export async function POST(req: NextRequest) {
  return handle(async () => {
    await requireUser(["admin", "assistant"]);
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!file || typeof file === "string") return fail(400, "لم يُرفق ملف القطعة");

    const uploadId = String(form?.get("uploadId") || "").trim();
    const index = Math.floor(Number(form?.get("index")));
    const total = Math.floor(Number(form?.get("total")));
    if (!ID_RE.test(uploadId)) return fail(400, "معرّف جلسة الرفع غير صالح");
    if (!Number.isInteger(total) || total < 1 || total > 20000) return fail(400, "عدد القطع غير صالح");
    if (!Number.isInteger(index) || index < 0 || index >= total) return fail(400, "فهرس القطعة غير صالح");

    const f = file as File;
    if (f.size > CHUNK_MAX) return fail(413, "حجم القطعة يتجاوز الحد المسموح (4MB)");

    /* تنظيف دوري لقطع الجلسات المهجورة (لم تكتمل خلال 24 ساعة) */
    purgeStaleChunks().catch(() => {});

    await putMediaStream(chunkName(uploadId, index), f.stream(), "application/octet-stream");
    return ok({ index });
  });
}

export async function DELETE(req: NextRequest) {
  return handle(async () => {
    await requireUser(["admin", "assistant"]);
    const b = await req.json().catch(() => ({}));
    const uploadId = String(b?.uploadId || "").trim();
    if (!ID_RE.test(uploadId)) return fail(400, "معرّف جلسة الرفع غير صالح");
    const removed = await deleteChunkSession(uploadId);
    return ok({ removed });
  });
}
