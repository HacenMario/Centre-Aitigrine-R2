/**
 * التحليلات الإدارية (★ v3.31) — GET للإدارة فقط
 * يكمل لوحة القيادة بعدّاداتها التشغيلية بمؤشرات تحليلية أعمق:
 * — معدل امتلاء فتحات كل أخصائي (آخر 30 يوماً): المحجوزة النشطة ÷ المتاحة من weeklyHours
 * — الاتجاه الشهري (6 أشهر): مكتملة/ملغاة + نسبة الإلغاء (من النتائج الفعلية) + عملاء جدد/عائدون
 *   (الجديد = عميل أول موعد له داخل الشهر نفسه — بُني على أول موعد في تاريخ المركز كله)
 * — أداء الأخصائيين: مكتملة، إلغاءات، إيراد صافٍ (سعر − خصم)، متوسط التقييم وعدده
 */
import { ok, handle } from "@/lib/api-helpers";
import { Appointment, Rating, User } from "@/lib/models";
import { requireUser } from "@/lib/auth";
import { mapToObj } from "@/lib/map";

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export async function GET() {
  return handle(async () => {
    await requireUser(["admin"]);

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const d30 = new Date(today);
    d30.setDate(d30.getDate() - 29);
    const d30str = ymd(d30);
    const d6 = new Date(today.getFullYear(), today.getMonth() - 5, 1);
    const d6str = ymd(d6);

    const specs = await User.find({ role: "specialist", active: true })
      .select("name weeklyHours")
      .lean<{ _id: unknown; name: string; weeklyHours?: unknown }[]>();

    /* ── الفتحات المتاحة لكل أخصائي في آخر 30 يوماً (من أوقاته المحفوظة) ── */
    const availMap = new Map<string, number>();
    for (const s of specs) {
      const wh = mapToObj(s.weeklyHours) as Record<string, string[]>;
      let avail = 0;
      for (let i = 0; i < 30; i++) {
        const d = new Date(d30);
        d.setDate(d30.getDate() + i);
        avail += (wh[String(d.getDay())] || []).length;
      }
      availMap.set(String(s._id), avail);
    }

    /* مواعيد آخر 30 يوماً — أساس الامتلاء ومعدل الإلغاء */
    const rows30 = await Appointment.find({ date: { $gte: d30str } })
      .select("specialistId status")
      .lean<{ specialistId: unknown; status: string }[]>();
    const bookedMap = new Map<string, number>();
    let completed30 = 0;
    let cancelled30 = 0;
    for (const r of rows30) {
      const sid = String(r.specialistId);
      if (r.status === "cancelled") {
        cancelled30++;
        continue;
      }
      if (r.status === "completed") completed30++;
      bookedMap.set(sid, (bookedMap.get(sid) || 0) + 1);
    }
    const fillRate = specs
      .map((s) => {
        const available = availMap.get(String(s._id)) || 0;
        const booked = bookedMap.get(String(s._id)) || 0;
        return {
          id: String(s._id),
          name: s.name,
          available,
          booked,
          rate: available > 0 ? Math.round((booked / available) * 100) : 0,
        };
      })
      .sort((a, b) => b.rate - a.rate);

    /* ── الاتجاه الشهري (6 أشهر) ── */
    const monthKeys: string[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
      monthKeys.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
    }
    const rows6 = await Appointment.find({ date: { $gte: d6str } })
      .select("date status specialistId clientId price discount")
      .lean<{ date: string; status: string; specialistId: unknown; clientId: unknown; price: number; discount: number }[]>();

    /* أول موعد لكل عميل في تاريخ المركز كله — أساس تمييز الجديد من العائد */
    const firstRows = await Appointment.aggregate([
      { $group: { _id: "$clientId", first: { $min: "$date" } } },
    ]) as { _id: unknown; first: string }[];
    const firstMap = new Map(firstRows.map((r) => [String(r._id), String(r.first || "")]));

    const monthly = monthKeys.map((m) => ({
      month: m,
      completed: 0,
      cancelled: 0,
      cancelRate: 0,
      newClients: 0,
      returningClients: 0,
    }));
    const monthIdx = new Map(monthKeys.map((m, i) => [m, i]));
    const monthClients = new Map<string, Set<string>>();
    const perfMap = new Map<string, { completed: number; cancelled: number; revenue: number }>();
    for (const r of rows6) {
      const m = String(r.date || "").slice(0, 7);
      const idx = monthIdx.get(m);
      if (idx === undefined) continue;
      const sid = String(r.specialistId);
      const perf = perfMap.get(sid) || { completed: 0, cancelled: 0, revenue: 0 };
      if (r.status === "cancelled") {
        monthly[idx].cancelled++;
        perf.cancelled++;
      } else if (r.status === "completed") {
        monthly[idx].completed++;
        perf.completed++;
        perf.revenue += Math.max(0, (Number(r.price) || 0) - (Number(r.discount) || 0));
        const set = monthClients.get(m) || new Set<string>();
        set.add(String(r.clientId));
        monthClients.set(m, set);
      }
      perfMap.set(sid, perf);
    }
    /* الجدد مقابل العائدين — من الجلسات المكتملة لكل شهر */
    for (const [m, set] of monthClients) {
      const idx = monthIdx.get(m);
      if (idx === undefined) continue;
      let nw = 0;
      let ret = 0;
      for (const c of set) {
        if ((firstMap.get(c) || "").slice(0, 7) === m) nw++;
        else ret++;
      }
      monthly[idx].newClients = nw;
      monthly[idx].returningClients = ret;
    }
    /* نسبة الإلغاء من النتائج الفعلية (مكتملة + ملغاة) — أصدق من الخلط مع المواعيد المستقبلية */
    for (const m of monthly) {
      const outcomes = m.completed + m.cancelled;
      m.cancelRate = outcomes > 0 ? Math.round((m.cancelled / outcomes) * 100) : 0;
    }

    /* ── أداء الأخصائيين + التقييمات ── */
    const ratingAgg = await Rating.aggregate([
      { $group: { _id: "$specialistId", avg: { $avg: "$stars" }, count: { $sum: 1 } } },
    ]);
    const ratingMap = new Map(
      (ratingAgg as { _id: unknown; avg: number; count: number }[]).map((r) => [
        String(r._id),
        { avg: Math.round(r.avg * 10) / 10, count: r.count },
      ])
    );
    const specialistPerf = specs
      .map((s) => {
        const p = perfMap.get(String(s._id)) || { completed: 0, cancelled: 0, revenue: 0 };
        const rt = ratingMap.get(String(s._id));
        return {
          id: String(s._id),
          name: s.name,
          completed: p.completed,
          cancelled: p.cancelled,
          revenue: Math.round(p.revenue),
          rating: rt?.avg || 0,
          ratingCount: rt?.count || 0,
        };
      })
      .sort((a, b) => b.completed - a.completed);

    /* ── المؤشرات العامة ── */
    const fills = fillRate.filter((f) => f.available > 0);
    const fillAvg = fills.length ? Math.round(fills.reduce((a, f) => a + f.rate, 0) / fills.length) : 0;
    const outcomes30 = completed30 + cancelled30;
    const cancelRate30 = outcomes30 > 0 ? Math.round((cancelled30 / outcomes30) * 100) : 0;
    const overall = await Rating.aggregate([
      { $group: { _id: null, avg: { $avg: "$stars" }, count: { $sum: 1 } } },
    ]);
    const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
    const newClientsMonth = await User.countDocuments({
      role: "client",
      createdAt: { $gte: monthStart },
    });

    return ok({
      kpis: {
        fillAvg,
        cancelRate30,
        avgRating: overall[0] ? Math.round(overall[0].avg * 10) / 10 : 0,
        ratingCount: overall[0]?.count || 0,
        newClientsMonth,
      },
      fillRate,
      monthly,
      specialistPerf,
    });
  });
}
