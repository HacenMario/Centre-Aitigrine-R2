/**
 * مركز أيت تقرين — المصادقة (نمط طمأنينة الموثوق)
 * توكن HMAC-SHA256 في الهيدر x-auth-token — بلا كوكيز إطلاقاً
 * (الكوكيز تُحجب داخل iframe/المعاينة على الأجهزة → مصدر أخطاء 401 المتكررة سابقاً)
 *
 * - التسجيل: POST login → { ok, user, token } → يحفظ الواجهة التوكن في localStorage
 * - كل طلب API يُرفق الهيدر x-auth-token → requireUser يتحقق منه مركزياً
 * - التحقق: توقيع HMAC + صلاحية + تحميل المستخدم من DB + فحص active والدور
 */
import { headers } from "next/headers";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { connectDB } from "./mongo";
import { User, type UserDoc } from "./models";
import { mapToObj } from "./map";

export const TOKEN_HEADER = "x-auth-token";
const TOKEN_TTL_MS = 30 * 86400_000; // 30 يوماً

export type SafeUser = {
  _id: string;
  name: string;
  phone: string;
  role: "admin" | "assistant" | "specialist" | "trainer" | "client";
  specialty?: "psychological" | "art_therapy" | "both";
  langs: string[];
  title: string;
  titleFr?: string;
  titleEn?: string;
  bio: string;
  bioFr?: string;
  bioEn?: string;
  yearsExperience: number;
  /** ★ v3.23: نسبة الأخصائي من كل جلسة (%) — تضبطها الإدارة؛ تُظهر للأخصائي في أرباحه */
  commissionRate: number;
  specialties: string[];
  /** ★ v3.12: الخدمات التي يجيدها الأخصائي (معرفات) */
  serviceIds: string[];
  photoBase64: string;
  weeklyHours: Record<string, string[]>;
  assignedSpecialistId: string | null;
  /** ★ v3.19: زمرة الدم — رمز عالمي (A+/A-/…) أو null للمسجّلين سابقاً قبل الإضافة */
  bloodType: string | null;
  /** ★ v3.24.2: تاريخ الميلاد الكامل (YYYY-MM-DD) — والسن تُحسب لحظياً فيتحديث العرض ذاتياً كل سنة */
  birthDate: string;
  /** ★ v3.24: سن العميل وجنسه — تُشتق السن من تاريخ الميلاد عند توفره */
  age: number | null;
  gender: "male" | "female" | null;
  /** ★ v3.24: نظام أجر الأخصائي + الراتب الشهري الثابت (نظام الموارد البشرية) */
  payModel: "commission" | "salary";
  salaryAmount: number;
  /** ★ v3.31: أخصائي من خارج المركز — شارة تظهر للإدارة فقط */
  isExternal: boolean;
  /** ★ v3.31: إدارة ذاتية للتوفر — false = الأوقات تديرها الإدارة من الحسابات */
  allowSelfSchedule: boolean;
  /** ★ v3.36: صلاحية تغيير الموعد من طرف الأخصائي — تحكمها الإدارة لكل أخصائي
   *  (زر «تغيير موعد» في صفحة مواعيدي). القيمة المصوغة نهائياً عبر rescheduleAllowed() */
  allowReschedule: boolean;
  active: boolean;
};

/**
 * ★ v3.24.2: حساب السن من تاريخ الميلاد — الوحدة المشتركة في lib/age.ts (عميل/خادم)
 */
import { ageFromBirth } from "./age";
export { ageFromBirth };

export function toSafeUser(u: UserDoc): SafeUser {
  /* weeklyHours قد تعود Map (mongoose) أو كائناً عادياً (lean) — نتعامل مع الحالتين */
  const rawWH: unknown = u.weeklyHours;
  let weeklyHours: Record<string, string[]> = {};
  weeklyHours = mapToObj(rawWH) as Record<string, string[]>;
  /* التخصصات: مراجع أوبجكت آيدية → نصوص */
  let specIds: string[] = [];
  const rawSpecs: unknown = (u as { specialties?: unknown }).specialties;
  if (Array.isArray(rawSpecs)) {
    specIds = rawSpecs.map((s) => (s && typeof s === "object" && "_id" in (s as object) ? String((s as { _id: unknown })._id) : String(s)));
  }
  /* ★ v3.12: الخدمات المرتبطة بالأخصائي — مراجع أوبجكت آيدية → نصوص */
  let svcIds: string[] = [];
  const rawSvcs: unknown = (u as { serviceIds?: unknown }).serviceIds;
  if (Array.isArray(rawSvcs)) {
    svcIds = rawSvcs.map((s) => (s && typeof s === "object" && "_id" in (s as object) ? String((s as { _id: unknown })._id) : String(s)));
  }
  return {
    _id: String(u._id),
    name: u.name,
    phone: u.phone,
    role: u.role,
    specialty: u.specialty ?? undefined,
    langs: u.langs ?? ["ar"],
    title: u.title ?? "",
    titleFr: (u as { titleFr?: string }).titleFr ?? "",
    titleEn: (u as { titleEn?: string }).titleEn ?? "",
    bio: u.bio ?? "",
    bioFr: (u as { bioFr?: string }).bioFr ?? "",
    bioEn: (u as { bioEn?: string }).bioEn ?? "",
    yearsExperience: (u as { yearsExperience?: number }).yearsExperience ?? 0,
    commissionRate: Math.max(0, Math.min(100, Number((u as { commissionRate?: number }).commissionRate) || 0)),
    specialties: specIds,
    serviceIds: svcIds,
    photoBase64: u.photoBase64 ?? "",
    weeklyHours,
    assignedSpecialistId: u.assignedSpecialistId ? String(u.assignedSpecialistId) : null,
    bloodType: (u as { bloodType?: string | null }).bloodType ?? null,
    birthDate: String((u as { birthDate?: string }).birthDate || ""),
    /* ★ v3.24.2: السن تُحسب لحظياً من تاريخ الميلاد — تحديث ذاتي كل سنة، والقديم الرقمي احتياط */
    age: ageFromBirth((u as { birthDate?: string }).birthDate) ?? ((u as { age?: number | null }).age ?? null),
    gender: ((u as { gender?: string | null }).gender ?? null) as "male" | "female" | null,
    payModel: ((u as { payModel?: string }).payModel === "salary" ? "salary" : "commission") as "commission" | "salary",
    salaryAmount: Math.max(0, Math.round(Number((u as { salaryAmount?: number }).salaryAmount) || 0)),
    /* ★ v3.31: شارة «من خارج المركز» + صلاحية التعديل الذاتي لأوقات الاستقبال */
    isExternal: (u as { isExternal?: boolean }).isExternal === true,
    allowSelfSchedule: (u as { allowSelfSchedule?: boolean }).allowSelfSchedule !== false,
    /* ★ v3.36: صلاحية تغيير الموعد — المصوغة النهائية (null تُستنبط من isExternal) */
    allowReschedule: rescheduleAllowed(u),
    active: u.active ?? true,
  };
}

export function hashPassword(plain: string): string {
  return bcrypt.hashSync(plain, 10);
}

export function verifyPassword(plain: string, hash: string): boolean {
  try {
    return bcrypt.compareSync(plain, hash);
  } catch {
    return false;
  }
}

/* ─────────── عبارة الاسترجاع (نمط طمأنينة) ───────────
 * ★ v3.36: تُخزَّن bcrypt (كلفة 10 مثل كلمات المرور) — العبارات القديمة المخزنة
 * SHA-256 + ملح تبقى صالحة وتُرقّى تلقائياً إلى bcrypt عند أول استرجاع ناجح.
 * لا تُرسل العبارة أبداً للواجهة؛ العميل يسجّلها عند إنشاء الحساب ويستعيد حسابه بها فورياً. */

export function hashSecret(secret: string): { hash: string; salt: string } {
  const salt = crypto.randomBytes(16).toString("hex");
  /* الملح المخصص يدخل النص قبل التجزئة (و bcrypt يضيف ملحه الداخلي) —
     فلا يتشابه مخزنان لعبارة واحدة عبر مستخدمين مختلفين */
  const hash = `bcrypt$${bcrypt.hashSync(`${salt}::${secret.trim()}`, 10)}`;
  return { hash, salt };
}

export function verifySecret(secret: string, hash?: string | null, salt?: string | null): boolean {
  if (!hash) return false;
  try {
    const h = String(hash);
    const s = String(salt || "");
    const candidate = `${s}::${String(secret || "").trim()}`;
    /* الصيغة الجديدة: bcrypt$<hash> */
    if (h.startsWith("bcrypt$")) {
      try {
        return bcrypt.compareSync(candidate, h.slice("bcrypt$".length));
      } catch {
        return false;
      }
    }
    /* الصيغة القديمة: SHA-256 + ملح — تتطلب الملح المحفوظ */
    if (!s) return false;
    const legacy = crypto.createHash("sha256").update(candidate).digest("hex");
    const a = Buffer.from(legacy);
    const b = Buffer.from(h);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/* ─────────── توكن HMAC (نمط طمأنينة) ─────────── */

/**
 * ★ v3.36: مفتاح التوقيع من AUTH_SECRET حصراً — fail-closed في الإنتاج:
 * غياب المفتاح أو ضعفه (< 32 حرفاً) يوقف المصادقة برسالة صريحة بدل التراجع
 * صامتةً إلى قيم بديلة قابلة للتخمين (كانت سلسلة الاحتياط تنتهي بثابت في الشيفرة).
 * بيئة التطوير المحلية بلا AUTH_SECRET تعمل بمفتاح تطوير مؤقت لا يُقبل على Vercel إطلاقاً.
 * (مُصدَّرة أيضاً ل google-config — توقيع state الخاصة بـ Google بنفس المصدر المركزي)
 */
export function tokenSecret(): string {
  const secret = process.env.AUTH_SECRET;
  if (secret && secret.length >= 32) return secret;
  if (process.env.NODE_ENV === "production" || process.env.VERCEL) {
    throw new Error(
      "AUTH_SECRET مفقود أو قصير (< 32 حرفاً) — أضفه في متغيرات البيئة (Vercel → Settings → Environment Variables) ثم أعد النشر"
    );
  }
  return "ait-tegrine-dev-only-secret-do-not-use-in-production";
}

function hmac(payload: string): string {
  return crypto.createHmac("sha256", tokenSecret()).update(payload).digest("base64url");
}

/** إصدار توكن موقّع للمستخدم — tv = رقم إصدار صلاحية الجلسات (tokenVersion) ★ v3.36 */
export function issueToken(userId: string, tv = 0): string {
  const payload = Buffer.from(
    JSON.stringify({
      uid: String(userId),
      tv: Math.max(0, Math.round(Number(tv) || 0)),
      exp: Date.now() + TOKEN_TTL_MS,
    })
  ).toString("base64url");
  return `${payload}.${hmac(payload)}`;
}

/** التحقق من التوكن — يرجع { uid, tv } أو null (مطابقة tv مع المستخدم تجري في currentUser) */
export function verifyToken(token: string): { uid: string; tv: number } | null {
  try {
    if (!token || !token.includes(".")) return null;
    const [payload, sig] = token.split(".");
    if (!payload || !sig) return null;
    const expected = hmac(payload);
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      uid?: string;
      tv?: number;
      exp?: number;
    };
    if (!parsed.uid || !parsed.exp || parsed.exp < Date.now()) return null;
    return { uid: String(parsed.uid), tv: Math.max(0, Math.round(Number(parsed.tv) || 0)) };
  } catch {
    return null;
  }
}

/** قراءة التوكن من الهيدرات (x-auth-token أو Authorization Bearer) */
async function tokenFromHeaders(): Promise<string> {
  const h = await headers();
  const direct = h.get(TOKEN_HEADER);
  if (direct) return direct.trim();
  const auth = h.get("authorization");
  if (auth?.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  return "";
}

/** المستخدم الحالي (أو null) — من توكن الهيدر */
export async function currentUser(): Promise<UserDoc | null> {
  try {
    const token = await tokenFromHeaders();
    if (!token) return null;
    const t = verifyToken(token);
    if (!t) return null;
    await connectDB();
    const u = await User.findById(t.uid).lean<UserDoc | null>();
    if (!u || u.active === false) return null;
    /* ★ v3.36: إبطال فوري للجلسات القديمة عند تغيير كلمة المرور أو الاسترجاع —
       التوكن الأقدم من رفع tokenVersion يُرفض هنا قبل أي صلاحية */
    if ((Number((u as { tokenVersion?: number }).tokenVersion) || 0) !== t.tv) return null;
    return u;
  } catch {
    return null;
  }
}

export type Role = "admin" | "assistant" | "specialist" | "trainer" | "client";

/** ★ v3.11: أدوار الطاقم الإكلينيكي (يستقبلون مواعيد): الأخصائي فقط — المكوّن لا يستقبل مواعيد */
export function isClinical(role: string): boolean {
  return role === "specialist";
}

/** ★ v3.11: أدوار الطاقم الكاملة (أدمين/مساعد/أخصائي/مكوّن) */
export function isCrew(role: string): boolean {
  return role === "admin" || role === "assistant" || role === "specialist" || role === "trainer";
}

/** حارس صلاحيات: يرمي Response جاهزاً عند عدم التخويل */
export async function requireUser(roles?: Role[]): Promise<UserDoc> {
  const u = await currentUser();
  if (!u) throw new HttpError(401, "انتهت الجلسة — سجّل الدخول من جديد");
  if (roles && !roles.includes(u.role)) throw new HttpError(403, "لا تملك صلاحية لهذا الإجراء");
  return u;
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** هل المستخدم من فريق الإدارة (أدمين/مساعد) */
export function isStaff(role: string): boolean {
  return role === "admin" || role === "assistant";
}

/**
 * ★ v3.36: صلاحية تغيير الموعد من طرف الأخصائي — يتحكم بها صاحب المركز لكل أخصائي على حدة
 * (حقل allowReschedule في نافذة تعديل الأخصائي بصفحة الحسابات).
 * القيمة غير المعرفة (حسابات قديمة) تُفهم حسب الأصل: التابعون للمركز نعم، ومن خارجه لا —
 * فلا يتغير سلوك أي حساب قائم قبل v3.36.
 */
export function rescheduleAllowed(u: { allowReschedule?: boolean | null; isExternal?: boolean }): boolean {
  return typeof u?.allowReschedule === "boolean" ? u.allowReschedule : u?.isExternal !== true;
}

/* ─── توافق مع بوابة الإدارة (admin-login): جلسة = توكن HMAC ─── */
export async function createSession(userId: string, tv = 0): Promise<string> {
  return issueToken(userId, tv);
}

export async function destroySession(_token?: string): Promise<void> {
  /* التوكن موقّع ذاتياً بلا حالة — الخروج يمسحه من العميل فقط */
}
