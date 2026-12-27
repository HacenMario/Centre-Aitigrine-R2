/**
 * ★ v3.33.1: ترحيل ملف وسائط قديم من GridFS إلى R2 — POST /api/media/migrate
 * الهدف: تحرير مساحة قاعدة MongoDB من الوسائط المرفوعة قبل تفعيل R2 —
 * الملف يُنسخ إلى R2، يُتحقق من الحجم بالبايت، ثم تُحذف نسخة GridFS.
 * الروابط /api/media/<name> والاستخدام في السلايدر/الكتب/الفواتير لا تتغير إطلاقاً
 * (القراءة تفضل R2 تلقائياً بعد الترحيل).
 * صلاحيات: الإدارة والمساعد (نفس صلاحيات إدارة الوسائط — بلا حذف محتوى، نقل فقط).
 */
import { NextRequest } from "next/server";
import { ok, fail, handle } from "@/lib/api-helpers";
import { requireUser } from "@/lib/auth";
import { migrateMediaToR2 } from "@/lib/media-store";
import { logAudit, auditTarget } from "@/lib/audit";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  return handle(async () => {
    const me = await requireUser(["admin", "assistant"]);
    const body = (await req.json().catch(() => ({}))) as { name?: string };
    const name = String(body.name || "").trim();
    /* نفس قاعدة GET: اسم ملف بسيط فقط — منع اجتياز المسارات */
    if (!/^[A-Za-z0-9._-]+$/.test(name)) return fail(400, "اسم ملف غير صالح");

    let result: { freed: number; copied: boolean } | null = null;
    try {
      result = await migrateMediaToR2(name);
    } catch (e) {
      return fail(503, String((e as Error)?.message || "فشل الترحيل"));
    }
    if (!result) return fail(404, "لا توجد نسخة في قاعدة البيانات — الملف موجود في R2 أصلاً");

    await logAudit(me, "media.migrate", auditTarget("media", name), `freed=${result.freed}`);
    return ok({ ok: true, freed: result.freed, copied: result.copied });
  });
}
