/**
 * أنشطة المركز العامة — تغذي نافذة الإثبات الاجتماعي (v3.20)
 * GET عام: آخر الأنشطة الحقيقية (حجز موعد / مقعد تكوين / شراء كتاب)
 * — نبضة واحدة لكل مستخدم (الأحدث) لضمان دوران كل المستخدمين دون تكرار
 * — بيانات محدودة عمداً: الاسم الأول فقط + نوع النشاط وتفاصيله وزمنه
 *   (الاسم الأول يُخزَّن حصراً عند إنشاء النشاط — دون بقية الاسم أو الهاتف)
 * ★ v3.36.1: بقرار صريح من صاحب المركز تُستعاد النافذة بسلوكها الأصلي
 *   (الاسم الأول + شارتا طريقة الجلسة وموعدها) — مستوى الخصوصية المقبول
 *   رسمياً؛ الهوية الكاملة والهاتف لا يُخزنان أصلاً في هذا السجل إطلاقاً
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
        /* ★ v3.36.1: الاسم الأول كما خُزن عند إنشاء النشاط (بلا هوية كاملة ولا هاتف) */
        name: r.name || "",
        labels: {
          ar: labels.ar || "",
          fr: labels.fr || labels.ar || "",
          en: labels.en || labels.ar || "",
          tr: labels.tr || labels.en || labels.ar || "",
          es: labels.es || labels.en || labels.ar || "",
        },
        at: r.createdAt,
        /* ★ v3.24: تفاصيل إضافية آمنة (طريقة الجلسة / موعدها) */
        meta: {
          mode: ((r.meta as { mode?: string } | undefined)?.mode || "") as string,
          when: ((r.meta as { when?: string } | undefined)?.when || "") as string,
        },
      });
      if (items.length >= MAX) break;
    }

    return ok({ activities: items });
  });
    /* ★ v3.28: كاش الحافة للنسخة العامة فقط */
    return withPublicCache(__res, true);
}
