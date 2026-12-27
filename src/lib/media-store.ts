/**
 * مخزن وسائط المركز — v3.33.0: Cloudflare R2 أولاً + GridFS رجوعاً تلقائياً
 * ─────────────────────────────────────────────────────────────────────
 * ★ سبب التغيير: وسائط المركز (صور/فيديو/PDF الكتب) كانت تنمو داخل MongoDB
 *   عبر GridFS وتملأ الخطة المجانية (130MB/512MB والكتب وحدها تحسم الباقي).
 *   الحل الاحترافي: الوسائط تُخزَّن في Cloudflare R2 (10GB مجاناً، بلا حصص
 *   يومية للقراءة/الكتابة، egress مجاني) بينما تبقى قاعدة البيانات للميتاداتا
 *   فقط — انظر src/lib/r2.ts لتفاصيل التهيئة.
 *
 * ★ قواعد التوجيه بين الخلفيتين (كلاهما شفاف للمستدعي):
 *   - الكتابة: R2 إن اكتملت تهيئته (R2_ACCOUNT_ID/ENDPOINT + المفتاحان +
 *     R2_BUCKET)، وإلا GridFS كما كانت — بلا أي سلوك جديد عند غياب الإعداد.
 *   - القراءة: R2 أولاً ثم GridFS تلقائياً — الملفات القديمة الموجودة في
 *     GridFS تُقرأ من مكانها بلا ترحيل ولا روابط تتغير (/api/media/<name>).
 *   - الحذف: من الخلفيتين معاً (متسامح مع المفقود) — تعيد البايتات المحررة.
 *   - القائمة: دمج الخلفيتين بلا تكرار وباستبعاد قطع الرفع الوسيطة.
 * - الملفات القديمة على القرص (بيئة محلية أولى) تبقى خطة قراءة ثالثة — لم تُمس.
 */
import { GridFSBucket } from "mongodb";
import { connectDB } from "./mongo";
import { r2Configured, r2Put, r2PutStream, r2Head, r2Open, r2Delete, r2List } from "./r2";
import fs from "fs";
import path from "path";
import { Readable } from "stream";

const BUCKET_NAME = "media";

/** حاوية GridFS لوسائط المركز (كائن خفيف — يُنشأ عند كل طلب على الاتصال المشترك) */
export async function mediaBucket(): Promise<GridFSBucket> {
  const conn = await connectDB();
  const db = conn.connection?.db;
  if (!db) throw new Error("قاعدة البيانات غير مهيأة — تعذر الوصول إلى GridFS");
  return new GridFSBucket(db, { bucketName: BUCKET_NAME });
}

/** حفظ ملف في الخلفية المفعّلة (R2 إن مهيّأ — الكتابة فوق الاسم نفسه ذرّية فيه) */
export async function putMedia(name: string, buf: Buffer, contentType: string): Promise<void> {
  if (r2Configured()) {
    await r2Put(name, buf, contentType);
    return;
  }
  const bucket = await mediaBucket();
  /* حذف أي نسخ سابقة بنفس الاسم أولاً — كان GridFS يراكم تكرارات
     والقراءة (limit:1) قد تعيد النسخة القديمة! */
  try {
    const old = await bucket.find({ filename: name }, { limit: 20 }).toArray();
    for (const f of old) {
      try { await bucket.delete(f._id); } catch {}
    }
  } catch {}
  await new Promise<void>((resolve, reject) => {
    const up = bucket.openUploadStream(name, { contentType });
    up.on("finish", () => resolve());
    up.on("error", reject);
    up.end(buf);
  });
}

/**
 * حفظ بالتدفّق المباشر — لملفات PDF الكبيرة والقطع المجزأة (بلا حد للحجم).
 * في R2 يُرفع على أجزاء multipart تلقائياً (lib-storage) بذاكرة ثابتة،
 * وفي GridFS يُمرَّر قطعة قطعة كما كان — الوارد يبقى كما هو في الحالتين.
 */
export async function putMediaStream(name: string, source: ReadableStream, contentType: string): Promise<void> {
  if (r2Configured()) {
    await r2PutStream(name, source, contentType);
    return;
  }
  const bucket = await mediaBucket();
  try {
    const old = await bucket.find({ filename: name }, { limit: 20 }).toArray();
    for (const f of old) {
      try { await bucket.delete(f._id); } catch {}
    }
  } catch {}
  await new Promise<void>((resolve, reject) => {
    const up = bucket.openUploadStream(name, { contentType });
    up.on("finish", () => resolve());
    up.on("error", (e) => {
      try { source.cancel(); } catch {}
      reject(e);
    });
    Readable.fromWeb(source as unknown as import("stream/web").ReadableStream)
      .on("error", (e) => {
        try { up.destroy(e); } catch {}
        reject(e);
      })
      .pipe(up);
  });
}

/** فتح ملف كتدفّق Node من الخلفية المتاحة (R2 أولاً ثم GridFS) — للقطع المجزأة */
async function openChunkNode(name: string): Promise<NodeJS.ReadableStream> {
  if (r2Configured()) {
    try {
      return Readable.fromWeb(await r2Open(name) as unknown as import("stream/web").ReadableStream);
    } catch (e) {
      const err = e as { name?: string };
      if (err?.name !== "NotFound" && err?.name !== "NoSuchKey") throw e;
      /* غير موجود في R2 — ربما قطعة قديمة من جلسة بدأت قبل التهيئة → GridFS */
    }
  }
  const bucket = await mediaBucket();
  return bucket.openDownloadStreamByName(name);
}

/** معلومات ملف — حجمه ونوعه من الخلفية المتاحة، أو null إن لم يوجد */
export async function mediaMeta(
  name: string
): Promise<{ size: number; contentType: string } | null> {
  if (r2Configured()) {
    try {
      const m = await r2Head(name);
      if (m) return m;
    } catch (e) {
      console.error("R2 meta failed — GridFS fallback:", (e as Error)?.message);
    }
  }
  const bucket = await mediaBucket();
  const files = await bucket
    .find({ filename: name }, { limit: 1 })
    .toArray();
  if (!files.length) return null;
  return { size: files[0].length, contentType: files[0].contentType || "" };
}

/** فتح ملف كتدفّق ويب — يدعم مجالاً اختيارياً (نمط HTTP الشامل start..end) */
export async function openMedia(
  name: string,
  startInclusive?: number,
  endInclusive?: number
): Promise<ReadableStream> {
  if (r2Configured()) {
    try {
      /* نطاق R2/S3 بنمط Range القياسي — حصرية الطرفين كنمط HTTP مباشرة */
      return await r2Open(name, startInclusive, endInclusive);
    } catch (e) {
      const err = e as { name?: string };
      if (err?.name !== "NotFound" && err?.name !== "NoSuchKey")
        console.error("R2 open failed — GridFS fallback:", (e as Error)?.message);
      /* غير موجود في R2 → قراءة GridFS (الملفات القديمة) */
    }
  }
  const bucket = await mediaBucket();
  /* نهاية GridFS حصرية (exclusive) — نحوّلها من نمط HTTP الشامل */
  const opts: { start: number; end?: number } = { start: startInclusive ?? 0 };
  if (typeof endInclusive === "number") opts.end = endInclusive + 1;
  const node = bucket.openDownloadStreamByName(name, opts);
  /* تجاهل انقطاع العميل — يمنع أعطال unhandled error */
  node.on("error", () => node.destroy());
  return Readable.toWeb(node) as unknown as ReadableStream;
}

/* ─────────────── v3.18: إدارة الوسائط المخزنة ─────────────── */

export type MediaFileRow = {
  name: string;
  size: number;
  contentType: string;
  date: string; // ISO
  /** مكان التخزين الفعلي — "r2" سحابي (لا يستهلك قاعدة البيانات) أو "gridfs" داخل MongoDB */
  source: "r2" | "gridfs";
};

/**
 * قائمة كل ملفات الوسائط (R2 + GridFS مدمجتين) مرتبة من الأكبر —
 * تبويب «الوسائط المخزنة». تستبعد قطع الرفع الوسيطة __chunk/،
 * والتكرار بين الخلفيتين يُحسم لصالح R2 (النسخة الحية بعد التهيئة).
 */
export async function listMedia(): Promise<MediaFileRow[]> {
  const rows: MediaFileRow[] = [];
  const seen = new Set<string>();
  if (r2Configured()) {
    try {
      for (const r of await r2List()) {
        if (r.name.startsWith(CHUNK_PREFIX)) continue;
        seen.add(r.name);
        rows.push({ name: r.name, size: r.size, contentType: r.contentType, date: r.date, source: "r2" });
      }
    } catch (e) {
      console.error("R2 list failed — GridFS only:", (e as Error)?.message);
    }
  }
  const bucket = await mediaBucket();
  const files = await bucket.find({}).toArray();
  for (const f of files) {
    if (f.filename.startsWith(CHUNK_PREFIX) || seen.has(f.filename)) continue;
    seen.add(f.filename);
    rows.push({
      name: f.filename,
      size: f.length || 0,
      contentType: f.contentType || "",
      date: f.uploadDate ? new Date(f.uploadDate).toISOString() : "",
      source: "gridfs",
    });
  }
  rows.sort((a, b) => b.size - a.size);
  return rows;
}

/**
 * ★ v3.33.1: ترحيل ملف قديم من GridFS إلى R2 — لتحرير مساحة قاعدة البيانات.
 * ينسخ الملف الأصلي من GridFS إلى R2، يتحقق من تطابق الحجم بالبايت، وفقط بعد
 * نجاح التحقق يحذف نسخة GridFS — الروابط والاستخدام لا تتغير إطلاقاً
 * (openMedia يقرأ R2 أولاً تلقائياً).
 * يعيد البايتات المحررة من القاعدة، أو null إن لم توجد نسخة GridFS أصلاً.
 */
export async function migrateMediaToR2(name: string): Promise<{ freed: number; copied: boolean } | null> {
  if (!r2Configured()) throw new Error("R2 غير مهيأ — أضف متغيرات البيئة أولاً");
  const bucket = await mediaBucket();
  const files = await bucket.find({ filename: name }).toArray();
  if (!files.length) return null;
  /* النسخة الأحدث uploadDate هي المرجع (منطق openDownloadStreamByName نفسه) */
  const latest = files
    .slice()
    .sort((a, b) => new Date(b.uploadDate as Date).getTime() - new Date(a.uploadDate as Date).getTime())[0];
  const size = latest.length || 0;
  const contentType = latest.contentType || "application/octet-stream";
  await r2PutStream(name, bucket.openDownloadStreamByName(name), contentType);
  const meta = await r2Head(name);
  if (!meta || (size > 0 && meta.size !== size))
    throw new Error("تعذر التحقق من النسخة في R2 — لن يُحذف شيء من قاعدة البيانات");
  let freed = 0;
  for (const f of files) {
    freed += f.length || 0;
    try { await bucket.delete(f._id); } catch {}
  }
  return { freed, copied: true };
}

/**
 * حذف ملف من الخلفيتين معاً — v3.18/v3.33.0
 * يعيد البايتات المحررة من wherever وُجد الملف، أو null إن لم يوجد أينما.
 * ⛔ الاستدعاء مسؤولية المسار: يجب فحص scanMediaUsage أولاً ورفض الملفات المستخدمة.
 */
export async function deleteMediaByName(name: string): Promise<number | null> {
  let freed = 0;
  let found = false;
  if (r2Configured()) {
    try {
      const m = await r2Head(name);
      if (m) {
        await r2Delete(name);
        freed += m.size;
        found = true;
      }
    } catch (e) {
      console.error("R2 delete failed:", (e as Error)?.message);
    }
  }
  const bucket = await mediaBucket();
  const files = await bucket.find({ filename: name }).toArray();
  if (files.length) {
    for (const f of files) {
      freed += f.length || 0;
      try { await bucket.delete(f._id); } catch {}
    }
    found = true;
  }
  return found ? freed : null;
}

/* ───────── v3.32.2: الرفع المجزّأ فوق حدود جسم الطلب ─────────
 * العميل يقسّم الملف قطعاً صغيرة آمنة، وكل قطعة طلب مستقل يُخزَّن في
 * الخلفية المفعّلة، ثم تُجمَّع القطع بالترتيب تدفّقياً (بلا تحميل كامل
 * في الذاكرة) وتُنظَّف القطع الوسيطة فوراً. في v3.33.0 تعمل الجلسات على
 * R2 عند تهيئته (القطع كائنات صغيرة والتجميع Upload متعدد الأجزاء)،
 * وتظل تعمل على GridFS حرفياً بغياب التهيئة.
 */

/** بادئة أسماء ملفات القطع الوسيطة (نفس الدلو media) */
export const CHUNK_PREFIX = "__chunk/";

/** اسم ملف قطعة: __chunk/<uploadId>/<فهرس مبطَّن>.bin */
export function chunkName(uploadId: string, index: number): string {
  return `${CHUNK_PREFIX}${uploadId}/${String(index).padStart(6, "0")}.bin`;
}

/** قطع جلسة رفع واحدة مرتبة بالفهرس: [{ index, name, length }] */
export async function listChunkSession(
  uploadId: string
): Promise<{ index: number; name: string; length: number }[]> {
  const prefix = `${CHUNK_PREFIX}${uploadId}/`;
  const rows: { index: number; name: string; length: number }[] = [];
  if (r2Configured()) {
    try {
      for (const r of await r2List(prefix)) {
        const n = Number(r.name.slice(prefix.length).replace(/\.bin$/, ""));
        rows.push({ index: Number.isFinite(n) && n >= 0 ? n : -1, name: r.name, length: r.size });
      }
    } catch (e) {
      console.error("R2 chunk list failed:", (e as Error)?.message);
    }
    /* ⚠️ الفهرس 0 شرعي — لا تستخدم || -1 على القيمة المحوَّلة (الصفر falsy!) */
    return rows.filter((c) => c.index >= 0).sort((a, b) => a.index - b.index);
  }
  const bucket = await mediaBucket();
  const files = await bucket
    .find({ filename: { $regex: `^${prefix}` } })
    .toArray();
  return files
    .map((f) => {
      const n = Number(f.filename.split("/").pop()?.replace(/\.bin$/, ""));
      return {
        index: Number.isFinite(n) && n >= 0 ? n : -1,
        name: f.filename,
        length: f.length || 0,
      };
    })
    .filter((c) => c.index >= 0)
    .sort((a, b) => a.index - b.index);
}

/**
 * تجميع قطع جلسة رفع في ملف نهائي واحد — تدفّقياً وبترتيب الفهرس.
 * تُرفض الجلسة إن نقصت أي قطعة (تعيد قائمة الفهارس الناقصة) بلا أي كتابة.
 * بعد النجاح تُحذف كل القطع الوسيطة من الخلفيتين. يعيد حجم الملف النهائي.
 */
export async function assembleChunked(
  uploadId: string,
  total: number,
  finalName: string,
  contentType: string
): Promise<{ size: number }> {
  const chunks = await listChunkSession(uploadId);
  const have = new Set(chunks.map((c) => c.index));
  const missing: number[] = [];
  for (let i = 0; i < total; i++) if (!have.has(i)) missing.push(i);
  if (missing.length)
    throw new Error(`قطع ناقصة: ${missing.slice(0, 10).join(", ")}${missing.length > 10 ? " …" : ""}`);

  const totalSize = chunks.reduce((s, c) => s + c.length, 0);

  if (r2Configured()) {
    /* تجميع تدفّقي: قطعة تلو الأخرى بالترتيب → Upload متعدد الأجزاء إلى R2
       (بلا تحميل الملف كاملاً في الذاكرة مهما كان حجمه) */
    const names = chunks.map((c) => c.name);
    async function* chunkStream(): AsyncGenerator<Buffer> {
      for (const n of names) {
        const s = await openChunkNode(n);
        for await (const d of s) yield d as Buffer;
      }
    }
    await r2PutStream(finalName, Readable.from(chunkStream()), contentType);
    await deleteChunkSession(uploadId);
    let size = totalSize;
    try {
      const m = await r2Head(finalName);
      if (m) size = m.size;
    } catch {}
    return { size };
  }

  const bucket = await mediaBucket();
  await new Promise<void>((resolve, reject) => {
    let done = false;
    const up = bucket.openUploadStream(finalName, { contentType });
    up.on("finish", () => { done = true; resolve(); });
    up.on("error", (e) => { if (!done) reject(e); });

    /* تمرير القطع واحداً تلو الآخر بالترتيب — كل قطعة تدفّق كامل لا يحمَّل في الذاكرة */
    (async () => {
      try {
        for (const c of chunks) {
          const src = bucket.openDownloadStreamByName(c.name);
          await new Promise<void>((res, rej) => {
            src.on("error", rej);
            up.on("error", (e) => { try { src.destroy(); } catch {} rej(e); });
            src.on("end", () => res());
            src.pipe(up, { end: false });
          });
        }
        up.end();
      } catch (e) {
        if (!done) { try { up.destroy(e as Error); } catch {} reject(e as Error); }
      }
    })();
  });

  await deleteChunkSession(uploadId);
  return { size: (await mediaMeta(finalName))?.size ?? 0 };
}

/** حذف كل قطع جلسة رفع (إحباط/تنظيف) من الخلفيتين — يعيد عدد القطع المحذوفة */
export async function deleteChunkSession(uploadId: string): Promise<number> {
  let deleted = 0;
  const prefix = `${CHUNK_PREFIX}${uploadId}/`;
  if (r2Configured()) {
    try {
      for (const r of await r2List(prefix)) {
        try { await r2Delete(r.name); deleted++; } catch {}
      }
    } catch (e) {
      console.error("R2 chunk delete failed:", (e as Error)?.message);
    }
  }
  const bucket = await mediaBucket();
  const files = await bucket
    .find({ filename: { $regex: `^${prefix}` } })
    .toArray();
  for (const f of files) {
    try { await bucket.delete(f._id); deleted++; } catch {}
  }
  return deleted;
}

/** حذف قطع الرفع المهجورة الأقدم من المدة المحددة (جلسات لم تكتمل) — من الخلفيتين */
export async function purgeStaleChunks(maxAgeMs = 24 * 60 * 60 * 1000): Promise<number> {
  let purged = 0;
  const cutoffMs = Date.now() - maxAgeMs;
  if (r2Configured()) {
    try {
      for (const r of await r2List(CHUNK_PREFIX)) {
        const t = r.date ? Date.parse(r.date) : 0;
        if (t && t < cutoffMs) {
          try { await r2Delete(r.name); purged++; } catch {}
        }
      }
    } catch (e) {
      console.error("R2 chunk purge failed:", (e as Error)?.message);
    }
  }
  const bucket = await mediaBucket();
  const cutoff = new Date(cutoffMs);
  const files = await bucket
    .find({ filename: { $regex: `^${CHUNK_PREFIX}` }, uploadDate: { $lt: cutoff } })
    .limit(200)
    .toArray();
  for (const f of files) {
    try { await bucket.delete(f._id); purged++; } catch {}
  }
  return purged;
}

/* ───────── خطة بديلة: الملفات القديمة على القرص (توافق رجعي فقط) ───────── */

export function diskMediaStat(name: string): fs.Stats | null {
  try {
    return fs.statSync(path.join(process.cwd(), "uploads", name));
  } catch {
    return null;
  }
}

export function openDiskMedia(
  name: string,
  startInclusive?: number,
  endInclusive?: number
): ReadableStream {
  const full = path.join(process.cwd(), "uploads", name);
  const node = fs.createReadStream(full, {
    start: startInclusive ?? 0,
    ...(typeof endInclusive === "number" ? { end: endInclusive } : {}),
  });
  node.on("error", () => node.destroy());
  return Readable.toWeb(node) as unknown as ReadableStream;
}
