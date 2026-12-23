/**
 * ★ v3.32.2 — رفع PDF ذكي يتجاوز حدود جسم الطلب في الاستضافة
 * السبب الجذري لفشل «بعض ملفات PDF»: الاستضافة السحابية (Vercel Serverless)
 * ترفض أي جسم طلب يتجاوز ~4.5MB قبل بلوغ الكود — فكانت الملفات الأكبر تفشل
 * بخطأ عام «حاول مجدداً» بينما تنجح الصغيرة.
 * المنطق الاحترافي المطبَّق:
 *  - ملف ≤3.5MB → مسار مباشر واحد إلى /api/media (سلوك سابق بلا تغيير)
 *  - ملف أكبر → تقسيمه قطعاً 3MB ورفع كل قطعة طلباً مستقلاً إلى /api/media/chunk
 *    مع إعادة محاولة لكل قطعة، ثم /api/media/finalize يدمجها تدفّقياً في GridFS
 *    ويستأنف القطع الناقصة فقط إن فشل شيء (409 + قائمة missing)
 *  - تنظيف جلسة القطع عند الفشل النهائي، وتنظيف مهملات 24 ساعة على الخادم
 *  - حد الحجم: غير محدود إطلاقاً — أي PDF مهما كان ضخماً
 * التوكن يُرفق تلقائياً عبر installAuthFetch لكل نداءات /api/.
 */

const DIRECT_MAX = 3.5 * 1024 * 1024; /* تحت حد جسم الطلب (4.5MB) بأمان */
const CHUNK_SIZE = 3 * 1024 * 1024; /* القطعة الواحدة بعيدة عن الحد حتى مع ترويسات multipart */
const CHUNK_ATTEMPTS = 3; /* إعادة محاولة لكل قطعة عند انقطاع عابر */
const RESUME_ROUNDS = 3; /* جولات استئناف للقطع الناقصة قبل الاستسلام */

/** رفض صريح من الخادم — بلا جدوى من إعادة المحاولة */
class ChunkReject extends Error {}

function randomId(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

async function jsonError(r: Response): Promise<string> {
  try {
    const j = await r.json();
    if (j?.error) return String(j.error);
  } catch {}
  return "";
}

/** رفع قطعة واحدة مع إعادة محاولة عند الانقطاعات العابرة */
async function sendChunk(uploadId: string, index: number, total: number, blob: Blob): Promise<void> {
  let lastMsg = "";
  for (let attempt = 1; attempt <= CHUNK_ATTEMPTS; attempt++) {
    try {
      const fd = new FormData();
      fd.append("file", blob, `${index}.bin`);
      fd.append("uploadId", uploadId);
      fd.append("index", String(index));
      fd.append("total", String(total));
      const r = await fetch("/api/media/chunk", { method: "POST", body: fd });
      if (r.ok) return;
      const msg = await jsonError(r);
      /* رفض صريح (طلب سيئ/قطعة فائتة الحجم/صيغة) — لا تُعَد المحاولة */
      if (r.status === 400 || r.status === 413 || r.status === 415)
        throw new ChunkReject(msg || "رفض الخادم قطعة من الملف");
      lastMsg = msg || `خطأ خادم ${r.status}`;
    } catch (e) {
      if (e instanceof ChunkReject) throw e;
      lastMsg = e instanceof Error && e.message ? e.message : "انقطاع الاتصال";
    }
    if (attempt < CHUNK_ATTEMPTS) await new Promise((res) => setTimeout(res, 400 * attempt));
  }
  throw new Error(lastMsg || "تعذر رفع قطعة من الملف");
}

/** تنظيف جلسة القطع (لا بقايا يتيمة في GridFS) */
async function abortSession(uploadId: string): Promise<void> {
  try {
    await fetch("/api/media/chunk", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uploadId }),
    });
  } catch {}
}

/**
 * رفع ملف PDF إلى وسائط المركز — يعيد رابط /api/media/<name>.pdf أياً كان حجمه.
 * onProgress: نسبة 0..100 (على مستوى القطع المكتملة للمسار المجزّأ).
 * يرمي Error برسالة واضحة عند الفشل النهائي.
 */
export async function uploadPdfToMedia(
  file: File,
  onProgress?: (pct: number) => void
): Promise<string> {
  /* المسار المباشر — الملفات الصغيرة كما كانت تماماً */
  if (file.size <= DIRECT_MAX) {
    const fd = new FormData();
    fd.append("file", file);
    const r = await fetch("/api/media", { method: "POST", body: fd });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j?.url) {
      onProgress?.(100);
      return String(j.url);
    }
    throw new Error(j?.error || "فشل رفع الملف — حاول مجدداً");
  }

  /* المسار المجزّأ — أي PDF مهما كان حجمه */
  const uploadId = randomId();
  const total = Math.ceil(file.size / CHUNK_SIZE);
  let doneCount = 0;
  let pending: number[] = Array.from({ length: total }, (_, i) => i);

  try {
    for (let round = 0; round < RESUME_ROUNDS; round++) {
      for (const i of pending) {
        const blob = file.slice(i * CHUNK_SIZE, Math.min(file.size, (i + 1) * CHUNK_SIZE));
        await sendChunk(uploadId, i, total, blob);
        doneCount++;
        onProgress?.(Math.min(99, Math.round((doneCount / total) * 99)));
      }
      /* طلب التجميع النهائي */
      const fr = await fetch("/api/media/finalize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uploadId, total }),
      });
      const fj = await fr.json().catch(() => ({}));
      if (fr.ok && fj?.url) {
        onProgress?.(100);
        return String(fj.url);
      }
      /* 409 = قطع ناقصة → استئناف ما فقد فقط بلا إعادة من الصفر */
      const missing = Array.isArray(fj?.missing) ? (fj.missing as number[]) : [];
      pending = missing.filter((n) => Number.isInteger(n) && n >= 0 && n < total);
      if (!pending.length) throw new Error(fj?.error || "فشل تجميع الملف بعد رفع القطع");
    }
    throw new Error("تعذر إكمال رفع الملف — تحقق من الاتصال وحاول مجدداً");
  } catch (e) {
    await abortSession(uploadId);
    throw e instanceof Error ? e : new Error("فشل رفع الملف — حاول مجدداً");
  }
}
