/**
 * عميل Cloudflare R2 — تخزين كائنات متوافق مع S3 — v3.33.0
 * ─────────────────────────────────────────────────────────────────
 * ★ الهدف: فصل الوسائط الثقيلة (صور المركز، فيديوهاته، وملفات PDF للكتب
 *   الإلكترونية) عن قاعدة MongoDB — بدل أن تنمو GridFS داخل Atlas وتملأ
 *   الخطة المجانية (512MB)، تُخزَّن الوسائط في R2:
 *   - 10GB تخزين مجاناً شهرياً (20 ضعف الخطة الحالية لملفات فقط)
 *   - بلا حصص يومية للقراءة أو الكتابة (1M كتابة + 10M قراءة شهرياً)
 *   - الخروج (egress) مجاني بالكامل
 *   - بروتوكول S3 API القياسي عبر مكتبة @aws-sdk الرسمية
 *
 * التهيئة (متغيرات البيئة — على Vercel أو محلياً في .env):
 *   R2_ACCOUNT_ID        معرّف حساب Cloudflare (يُبنى منه نقطة النهاية تلقائياً)
 *   R2_ENDPOINT          بديل صريح لنقطة النهاية S3 (يتقدم على ACCOUNT_ID)
 *   R2_ACCESS_KEY_ID     معرّف مفتاح الوصول من R2 API Token (صلاحية Object Read & Write)
 *   R2_SECRET_ACCESS_KEY سر مفتاح الوصول
 *   R2_BUCKET            اسم الحاوية (مثال: ait-media)
 *
 * ★ سلوك التراجع الآمن: بلا هذه المتغيرات (أو بناقصها) تعمل طبقة الوسائط
 *   على GridFS في MongoDB كما كانت تماماً — لا انكسار ولا سلوك جديد.
 *   وعند اكتمال التهيئة: الجديد يُكتب في R2 والقديم الموجود في GridFS
 *   يُقرأ من هناك تلقائياً (قراءة متسلسلة: R2 أولاً ثم GridFS) — فلا
 *   يحتاج الملف القديم أي ترحيل ليعمل، والروابط /api/media/<name> كما هي.
 */
import {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
} from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import { Readable } from "stream";

export type R2Meta = { size: number; contentType: string };
export type R2Row = { name: string; size: number; contentType: string; date: string };

/** قراءة التهيئة من البيئة في كل نداء (سمح بتبديل المفاتيح دون إعادة تشغيل محلي) */
function cfg() {
  const accountId = (process.env.R2_ACCOUNT_ID || "").trim();
  const endpoint =
    (process.env.R2_ENDPOINT || "").trim() ||
    (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : "");
  return {
    endpoint,
    keyId: (process.env.R2_ACCESS_KEY_ID || "").trim(),
    secret: (process.env.R2_SECRET_ACCESS_KEY || "").trim(),
    bucket: (process.env.R2_BUCKET || "").trim(),
  };
}

/** هل تهيئة R2 مكتملة؟ (نقطة نهاية + المفتاحان + اسم الحاوية) */
export function r2Configured(): boolean {
  const c = cfg();
  return Boolean(c.endpoint && c.keyId && c.secret && c.bucket);
}

/* عميل S3 مشترك — يُنشأ مرة عند أول استعمال بعد اكتمال التهيئة */
let _s3: S3Client | null = null;
let _s3Endpoint = "";
function s3(): S3Client {
  const c = cfg();
  if (!_s3 || _s3Endpoint !== c.endpoint) {
    _s3 = new S3Client({
      region: "auto",
      endpoint: c.endpoint,
      credentials: { accessKeyId: c.keyId, secretAccessKey: c.secret },
    });
    _s3Endpoint = c.endpoint;
  }
  return _s3;
}

function bucket(): string {
  return cfg().bucket;
}

/** تمييز خطأ «الملف غير موجود» من أخطاء الاتصال/الصلاحيات الحقيقية */
function isNotFound(e: unknown): boolean {
  const err = e as { name?: string; $metadata?: { httpStatusCode?: number } };
  return err?.name === "NotFound" || err?.$metadata?.httpStatusCode === 404 || err?.name === "NoSuchKey";
}

/* ─────────────── الكتابة ─────────────── */

/** حفظ ملف من ذاكرة (Buffer) — للفاتورة والملفات الصغيرة */
export async function r2Put(name: string, buf: Buffer, contentType: string): Promise<void> {
  await s3().send(
    new PutObjectCommand({ Bucket: bucket(), Key: name, Body: buf, ContentType: contentType || "application/octet-stream" })
  );
}

/**
 * حفظ تدفّق مباشر بلا حد للحجم — يُرفع على أجزاء multipart تلقائياً
 * (lib-storage Upload) — لرفع الكتب الضخمة وقطع الرفع المجزأ.
 * يقبل تدفّق ويب (من طلب الرفع) أو تدفّق Node (من التجميع الداخلي).
 */
export async function r2PutStream(
  name: string,
  source: ReadableStream | NodeJS.ReadableStream,
  contentType: string
): Promise<void> {
  const node = typeof (source as ReadableStream).getReader === "function"
    ? Readable.fromWeb(source as unknown as import("stream/web").ReadableStream)
    : (source as Readable);
  const up = new Upload({
    client: s3(),
    params: { Bucket: bucket(), Key: name, Body: node, ContentType: contentType || "application/octet-stream" },
    /* قطع 8MB — مناسبة لملفات PDF الضخمة مع استهلاك ذاكرة ثابت */
    queueSize: 4,
    partSize: 8 * 1024 * 1024,
    leavePartsOnError: false,
  });
  await up.done();
}

/* ─────────────── القراءة ─────────────── */

/** معلومات كائن — حجمه ونوعه، أو null إن لم يوجد */
export async function r2Head(name: string): Promise<R2Meta | null> {
  try {
    const r = await s3().send(new HeadObjectCommand({ Bucket: bucket(), Key: name }));
    return { size: r.ContentLength ?? 0, contentType: r.ContentType || "" };
  } catch (e) {
    if (isNotFound(e)) return null;
    throw e;
  }
}

/**
 * فتح كائن كتدفّق ويب — يدعم مجالاً اختيارياً بنمط HTTP الشامل
 * (start..end حصرية الطرفين كما في ترويسة Range) لتمرير الفيديو
 * وقراءة صفحات PDF عند الطلب في القارئ الداخلي.
 */
export async function r2Open(
  name: string,
  startInclusive?: number,
  endInclusive?: number
): Promise<ReadableStream> {
  const params: { Bucket: string; Key: string; Range?: string } = { Bucket: bucket(), Key: name };
  if (typeof startInclusive === "number") {
    params.Range =
      typeof endInclusive === "number"
        ? `bytes=${startInclusive}-${endInclusive}`
        : `bytes=${startInclusive}-`;
  }
  const r = await s3().send(new GetObjectCommand(params));
  if (!r.Body) throw new Error("R2: جسم الاستجابة فارغ");
  return r.Body.transformToWebStream() as unknown as ReadableStream;
}

/* ─────────────── الحذف والقوائم ─────────────── */

/** حذف كائن — تجاهل عدم الوجود (حذف متسامح) */
export async function r2Delete(name: string): Promise<void> {
  try {
    await s3().send(new DeleteObjectCommand({ Bucket: bucket(), Key: name }));
  } catch (e) {
    if (!isNotFound(e)) throw e;
  }
}

/** استنتاج نوع المحتوى من الامتداد (قائمة R2 لا تعيد ContentType) */
const MIME_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
  gif: "image/gif", mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime",
  pdf: "application/pdf", bin: "application/octet-stream",
};

/**
 * قائمة كائنات بادئة معينة بترقيم صفحات كامل (حتى آلاف الكائنات).
 * مرتبة من الأكبر حجماً — تُستعمل لقائمة الوسائط ولجلسات الرفع المجزأ.
 */
export async function r2List(prefix?: string): Promise<R2Row[]> {
  const rows: R2Row[] = [];
  let token: string | undefined;
  do {
    const r = await s3().send(
      new ListObjectsV2Command({
        Bucket: bucket(),
        ...(prefix ? { Prefix: prefix } : {}),
        MaxKeys: 1000,
        ...(token ? { ContinuationToken: token } : {}),
      })
    );
    for (const o of r.Contents || []) {
      const name = o.Key || "";
      const ext = name.split(".").pop()?.toLowerCase() || "";
      rows.push({
        name,
        size: o.Size || 0,
        contentType: MIME_BY_EXT[ext] || "",
        date: o.LastModified ? new Date(o.LastModified).toISOString() : "",
      });
    }
    token = r.IsTruncated ? r.NextContinuationToken : undefined;
  } while (token);
  rows.sort((a, b) => b.size - a.size);
  return rows;
}
