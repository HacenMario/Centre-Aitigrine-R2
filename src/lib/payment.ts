/**
 * ★ v3.34: معلومات استلام مستحقات الأخصائيين — توحيد التحقق والتطبيع
 * RIP بريدي موب: 20 رقماً متتالياً (تُحذف المسافات/النقاط تلقائياً)
 * CCP: رقم الحساب (حتى 10 أرقام) + المفتاح (رقمان) — يُقبلان معاً أو المفتاح يُستنتج
 * القيم تُخزَّن أرقاماً فقط بصيغة موحدة: RIP "00234567890123456789" و CCP "0012345678/34"
 * الدوال تعيد: null = قيمة غير صالحة | "" = تفريغ مقصود | نص = القيمة المطبَّعة
 */

/** تطبيع RIP بريدي موب — 20 رقماً بالضبط بعد إزالة الفواصل */
export function normalizeRip(raw: unknown): string | null {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  const digits = s.replace(/\D/g, "");
  if (digits.length !== 20) return null;
  return digits;
}

/** تطبيع CCP — رقم الحساب + المفتاح؛ يقبل "12345678 90" أو "12345678/90" أو أرقاماً فقط */
export function normalizeCcp(raw: unknown): string | null {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  /* حافظ على الفاصل إن وجد لفصل المفتاح عن الحساب */
  const m = s.match(/^(\d[\d\s.\-]{0,14}?)\s*[\/\s]?\s*(\d{1,2})$/);
  let account = "";
  let key = "";
  if (m) {
    account = m[1].replace(/\D/g, "");
    key = m[2];
  } else {
    const digits = s.replace(/\D/g, "");
    if (digits.length < 8 || digits.length > 12) return null;
    account = digits.slice(0, -2);
    key = digits.slice(-2);
  }
  if (account.length < 6 || account.length > 10) return null;
  return `${account}/${key.padStart(2, "0")}`;
}
