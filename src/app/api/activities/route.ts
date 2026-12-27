/**
 * أنشطة المركز العامة — تغذي نافذة الإثبات الاجتماعي (v3.20)
 * GET عام: آخر الأنشطة الحقيقية (حجز موعد / مقعد تكوين / شراء كتاب)
 * — نبضة واحدة لكل مستخدم (الأحدث) لضمان دوران كل المستخدمين دون تكرار
 * ★ v3.36 (F-01): إخفاء هوية كامل — لا أسماء ولا مواعيد أو طرق جلسات للعموم.
 *   الاسم الأول وتفاصيل الموعد بيانات حساسة في سياق عيادة نفسية (القانون 18-07)
 *   ولا يصح نشرها دون رضا صريح؛ النافذة تعرض «نشاطاً مجهول الهوية» فقط،
 *   والتفاصيل الكاملة تبقى للإدارة في سجل التدقيق والحسابات.
 */
import { ok, handle, withPublicCache } from "@/lib/api-helpers";
import { ActivityLog } from "@/lib/models";

const MAX = 20;

export async function GET() {
  /* ★ v3.28: النداء الموثق (توكن) بلا كاش — استجابته متغيرة حسب المستخدم */
  const __res = await handle(async () => {
    const rows = await ActivityLog.find({})
      .sort({ createdAt: -1 })
      .limit(MAX * 4)
      .lean<Record<string, unknown>[]>();

    /* نبضة واحدة لكل مستخدم — أحدث نشاط له، ثم الأحدث أولاً */
    const seen = new Set<string>();
    const items: Record<string, unknown>[] = [];
    for (const r of rows) {
      const uid = String(r.userId || "");
      if (uid && seen.has(uid)) continue;
      if (uid) seen.add(uid);
      const labels = (r.labels || {}) as Record<string, string>;
      items.push({
        kind: r.kind,
        /* ★ v3.36 (F-01): الاسم مُخفى نهائياً — الواجهة تعرض «•» ونوع النشاط وزمنه فقط */
        name: "",
        labels: {
          ar: labels.ar || "",
          fr: labels.fr || labels.ar || "",
          en: labels.en || labels.ar || "",
          tr: labels.tr || labels.en || labels.ar || "",
          es: labels.es || labels.en || labels.ar || "",
        },
        at: r.createdAt,
        /* ★ v3.36 (F-01): طريقة الجلسة وموعدها الدقيق لا يُنشران للعموم إطلاقاً */
        meta: { mode: "", when: "" },
      });
      if (items.length >= MAX) break;
    }

    return ok({ activities: items });
  });
    /* ★ v3.28: كاش الحافة للنسخة العامة فقط */
    return withPublicCache(__res, true);
}
