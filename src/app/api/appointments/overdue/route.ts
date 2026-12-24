/**
 * ★ v3.35: المسح الدوري للحجوزات الفائتة — يُستدعى تلقائياً عند فتح صفحة المواعيد للإدارة/المساعد
 * الحجز الفائت = تاريخه مضى (يوم كامل بعد الموعد) وحالته لم تُصرف بعد (لا منتهٍ ولا ملغى)
 * عند أول كشف: تُعلَّم كل البطاقات الجديدة overdueNotified=true وتُرسل إشعار واحد
 * مجمّع (عدد الحجوزات الفائتة) إلى حساب الإدارة والمساعد حصراً مع رابط صفحة المواعيد
 * الاستدعاءات اللاحقة بلا حجوزات جديدة = لا إشعار (لا إغراق في الجرس)
 */
import { ok, handle } from "@/lib/api-helpers";
import { Appointment } from "@/lib/models";
import { requireUser } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { overdueAppointmentsText } from "@/lib/notify-text";
import { notifyStaff } from "@/lib/push";

/** تاريخ اليوم بتوقيت الجزائر (YYYY-MM-DD) — الحجز الفائت يبدأ من اليوم التالي لموعده */
function todayStr(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Algiers" }).format(new Date());
}

export async function GET() {
  return handle(async () => {
    await requireUser(["admin", "assistant"]);
    const today = todayStr();
    const missed = await Appointment.find({
      date: { $lt: today },
      status: { $in: ["pending", "confirmed"] },
      overdueNotified: { $ne: true },
    })
      .sort({ date: 1 })
      .limit(200)
      .lean<{ _id: unknown; date: string; time: string }[]>();
    if (!missed.length) return ok({ newCount: 0 });

    await Appointment.updateMany(
      { _id: { $in: missed.map((a) => a._id) } },
      { $set: { overdueNotified: true } }
    );
    await notifyStaff(overdueAppointmentsText({ count: missed.length }), "appointments", "appointments");
    await logAudit(
      { _id: null, name: "النظام", role: "system" },
      "appointments.overdue",
      `حجوزات فائتة: ${missed.length}`,
      missed.map((a) => `${a.date} ${a.time}`).join(" | ").slice(0, 400)
    );
    return ok({ newCount: missed.length });
  });
}
