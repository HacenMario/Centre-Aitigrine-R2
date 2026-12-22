/**
 * إدارة ذاتية للتوفر (★ v3.31)
 * PATCH: الأخصائي يحدّث أوقات استقباله الأسبوعية من ملفه الشخصي
 * — نفس بنية weeklyHours التي يضبطها الأدمين من الحسابات، فالحجز يتبعها فوراً
 *   دون أي تغيير في منطق الحجز نفسه (احترام الأوقات المحفوظة حصراً — v3.12)
 * — كل حفظ يوثَّق في سجل التدقيق ويصل الإدارة إشعاراً فورياً
 * — حين تقفل الإدارة التعديل الذاتي (allowSelfSchedule=false) يُرفض الحفظ بلغة واضحة
 */
import { NextRequest } from "next/server";
import { ok, fail, handle } from "@/lib/api-helpers";
import { User } from "@/lib/models";
import { requireUser, toSafeUser } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { availabilitySelfUpdateText } from "@/lib/notify-text";
import { notifyStaff } from "@/lib/push";

/** تحقق بنية الأوقات: { "0": ["09:00", …], … } — الأيام 0-6 وكل يوم حتى 24 فتحة HH:mm */
function normalizeWeeklyHours(input: unknown): Record<string, string[]> | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const out: Record<string, string[]> = {};
  for (const [day, slots] of Object.entries(input as Record<string, unknown>)) {
    if (!/^[0-6]$/.test(day)) return null;
    if (!Array.isArray(slots)) return null;
    const times: string[] = [];
    for (const s of slots) {
      const t = String(s || "");
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) return null;
      times.push(t);
    }
    if (times.length > 24) return null;
    /* بلا تكرارات ومرتبة تصاعدياً — نفس ما تنتجه واجهة النقر */
    if (times.length) out[day] = [...new Set(times)].sort();
  }
  return out;
}

export async function PATCH(req: NextRequest) {
  return handle(async () => {
    const me = await requireUser(["specialist"]);
    if (me.allowSelfSchedule === false)
      return fail(403, "إدارة أوقات الاستقبال محصورة بالإدارة حالياً — تواصل مع صاحب المركز لتعديلها");
    const b = await req.json().catch(() => ({}));
    const wh = normalizeWeeklyHours(b.weeklyHours);
    if (!wh) return fail(400, "بنية الأوقات غير صحيحة — أعد المحاولة");
    const u = await User.findByIdAndUpdate(me._id, { $set: { weeklyHours: wh } }, { new: true }).lean();
    if (!u) return fail(404, "الحساب غير موجود");
    const daysCount = Object.keys(wh).length;
    await logAudit(
      { _id: me._id, name: me.name, role: me.role },
      "availability.self_update",
      `أخصائي: ${me.name}`,
      `تحديث ذاتي لأوقات الاستقبال (${daysCount} يوم في الأسبوع)`,
      String(me._id)
    );
    notifyStaff(availabilitySelfUpdateText({ specialistName: me.name, daysCount }), "general", "accounts");
    return ok({ user: toSafeUser(u) });
  });
}
