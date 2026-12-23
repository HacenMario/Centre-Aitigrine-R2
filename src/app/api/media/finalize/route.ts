/**
 * ★ v3.32.2 — رفع مجزّأ (الخطوة 2: التجميع النهائي)
 * تتحقق من اكتمال كل قطع الجلسة في GridFS ثم تدمجها بالترتيب تدفّقياً
 * (بلا تحميل كامل في الذاكرة) في ملف وسائط نهائي بنمط /api/media/<name>.pdf
 * وتحذف القطع الوسيطة. إن نقصت أي قطعة تُرفض الجلسة بقائمة الناقص
 * فيستأنف العميل القطع المفقودة فقط دون إعادة الرفع من الصفر.
 * POST /api/media/finalize (JSON: uploadId, total) → { ok, url, type: "pdf", size }
 * صلاحيات: الإدارة والمساعد فقط (نفس /api/media)
 */
import { NextRequest, NextResponse } from "next/server";
import { ok, fail, handle } from "@/lib/api-helpers";
import { requireUser } from "@/lib/auth";
import { assembleChunked } from "@/lib/media-store";
import crypto from "crypto";

export const runtime = "nodejs";
export const maxDuration = 300;

const ID_RE = /^[A-Za-z0-9]{16,64}$/;

export async function POST(req: NextRequest) {
  return handle(async () => {
    await requireUser(["admin", "assistant"]);
    const b = await req.json().catch(() => ({}));
    const uploadId = String(b?.uploadId || "").trim();
    const total = Math.floor(Number(b?.total));
    if (!ID_RE.test(uploadId)) return fail(400, "معرّف جلسة الرفع غير صالح");
    if (!Number.isInteger(total) || total < 1 || total > 20000) return fail(400, "عدد القطع غير صالح");

    const name = `${Date.now()}-${crypto.randomBytes(6).toString("hex")}.pdf`;
    try {
      const { size } = await assembleChunked(uploadId, total, name, "application/pdf");
      return ok({ url: `/api/media/${name}`, type: "pdf", size });
    } catch (e) {
      /* نقص قطع → 409 بقائمة الفهارس الناقصة ليستأنف العميل ما فقد فقط */
      const m = (e as Error)?.message || "";
      const mm = m.match(/^قطع ناقصة: ([\d,\s…]+)/);
      if (mm) {
        const missing = mm[1]
          .split(",")
          .map((s) => Number(s.trim()))
          .filter((n) => Number.isInteger(n));
        return NextResponse.json({ error: m, missing }, { status: 409 });
      }
      throw e;
    }
  });
}
