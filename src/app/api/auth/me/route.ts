/** GET: بياناتي — PATCH: تعديل الملف الشخصي وتغيير كلمة المرور
 * ★ v3.34: صلاحية كاملة للأخصائي على ملفه المهني (كل ما يخصه كما في نافذة تعديل الإدارة)
 *   بلا أي حقول تسعير (النسبة/نظام الأجر/الراتب حصراً للإدارة ليظل مقيّداً بأسعار المركز)
 *   + معلومات استلام المستحقات RIP/CCP يملؤها بنفسه وتظهر للإدارة فقط */
import { NextRequest } from "next/server";
import { ok, fail, handle } from "@/lib/api-helpers";
import { Service, Specialty, User } from "@/lib/models";
import { hashPassword, issueToken, requireUser, toSafeUser, verifyPassword, type SafeUser } from "@/lib/auth";
import { normalizeBloodType } from "@/lib/blood";
import { normalizeCcp, normalizeRip } from "@/lib/payment";

/* ★ v3.34: بيانات الاستلام الخاصة تُسحب لنفس المستخدم فقط (وللإدارة من مسار الحسابات) */
function withOwnPayment(u: unknown, base: SafeUser) {
  const doc = u as { paymentRip?: string; paymentCcp?: string } | null;
  if (!doc) return base;
  return { ...base, paymentRip: doc.paymentRip || "", paymentCcp: doc.paymentCcp || "" };
}

export async function GET() {
  return handle(async () => {
    const u = await requireUser();
    return ok({ user: withOwnPayment(u, toSafeUser(u)) });
  });
}

export async function PATCH(req: NextRequest) {
  return handle(async () => {
    const me = await requireUser();
    const body = await req.json().catch(() => ({}));
    const { oldPass, newPass, name, bio, bioFr, bioEn, title, titleFr, titleEn, langs, photoBase64, phone, bloodType, birthDate, age, gender } = body;
    const {
      specialty, yearsExperience, specialties, serviceIds,
      paymentRip, paymentCcp,
      commissionRate, payModel, salaryAmount, /* أسماء محجوزة — تُرفض صراحة أدناه */
    } = body as Record<string, unknown>;

    const $set: Record<string, unknown> = {};
    const $unset: Record<string, string> = {};

    /* ★ v3.34: حاجز التسعير الصريح — أي محاولة ذاتية لتعديل النسبة/نظام الأجر/الراتب تُرفض
       مهما كانت القيمة (النموذج الذاتي لا يرسلها أصلاً) — التسعير حصراً للإدارة من حساباته */
    if (commissionRate !== undefined || payModel !== undefined || salaryAmount !== undefined)
      return fail(403, "التسعير (النسبة/نظام الأجر/الراتب) من صلاحيات إدارة المركز فقط");

    if (oldPass !== undefined || newPass !== undefined) {
      if (!oldPass || !newPass) return fail(400, "أدخل كلمة المرور الحالية والجديدة");
      if (String(newPass).length < 6) return fail(400, "كلمة المرور الجديدة قصيرة (6 أحرف على الأقل)");
      if (!verifyPassword(String(oldPass), me.passwordHash)) return fail(400, "كلمة المرور الحالية غير صحيحة");
      $set.passwordHash = hashPassword(String(newPass));
      /* ★ v3.36 (F-04): رفع tokenVersion يُبطل فوراً كل التوكنات الصادرة قبل التغيير —
         بما فيها أي جلسة مسروقة على جهاز آخر؛ وتُعاد لهذه الجلسة توكن جديد في الرد */
      $set.tokenVersion = (Number(me.tokenVersion) || 0) + 1;
    }
    if (name) $set.name = String(name).trim();
    if (bio !== undefined) $set.bio = String(bio);
    if (title !== undefined) $set.title = String(title);
    if (Array.isArray(langs)) $set.langs = langs.map(String);
    if (typeof photoBase64 === "string" && photoBase64) $set.photoBase64 = photoBase64;
    else if (photoBase64 === "") $unset.photoBase64 = "";

    /* ★ v3.34: الملف المهني الكامل ذاتياً — للأخصائي (والمكوّن في اللقب والنبذة المترجمتين
       كما في نافذة الإدارة) — بلا أي حقول تسعير أو صلاحيات إدارية */
    if (me.role === "specialist" || me.role === "trainer") {
      if (titleFr !== undefined) $set.titleFr = String(titleFr);
      if (titleEn !== undefined) $set.titleEn = String(titleEn);
      if (bioFr !== undefined) $set.bioFr = String(bioFr);
      if (bioEn !== undefined) $set.bioEn = String(bioEn);
      if (yearsExperience !== undefined)
        $set.yearsExperience = Math.max(0, Math.min(70, Math.round(Number(yearsExperience) || 0)));
    }
    if (me.role === "specialist") {
      /* نوع الخدمة الإكلينيكي */
      if (specialty !== undefined) {
        if (!["psychological", "art_therapy", "both"].includes(String(specialty)))
          return fail(400, "نوع الخدمة غير صحيح");
        $set.specialty = String(specialty);
      }
      /* التخصصات المرتبطة — تحقق من وجودها ثم نجمع (منطق نافذة الإدارة نفسه) */
      if (specialties !== undefined) {
        const ids = Array.isArray(specialties) ? (specialties as unknown[]).map(String).filter(Boolean) : [];
        const valid = ids.length
          ? await Specialty.find({ _id: { $in: ids } }).select("_id").lean<{ _id: unknown }[]>()
          : [];
        $set.specialties = valid.map((s) => String(s._id));
      }
      /* الخدمات التي يجيدها — تحقق من وجودها ثم نجمع (الأسعار تبقى بيد الإدارة) */
      if (serviceIds !== undefined) {
        const ids = Array.isArray(serviceIds) ? (serviceIds as unknown[]).map(String).filter(Boolean) : [];
        const valid = ids.length
          ? await Service.find({ _id: { $in: ids } }).select("_id").lean<{ _id: unknown }[]>()
          : [];
        $set.serviceIds = valid.map((s) => String(s._id));
      }
      /* معلومات استلام المستحقات — يملؤها بنفسه وتظهر للإدارة فقط عند صرف المستحقات */
      if (paymentRip !== undefined) {
        const rip = normalizeRip(paymentRip);
        if (rip === null) return fail(400, "رقم RIP غير صحيح — أدخل الأرقام العشرين كاملة (بريدي موب)");
        $set.paymentRip = rip;
      }
      if (paymentCcp !== undefined) {
        const ccp = normalizeCcp(paymentCcp);
        if (ccp === null) return fail(400, "رقم CCP غير صحيح — أدخل رقم الحساب والمفتاح (مثال: 0012345678/34)");
        $set.paymentCcp = ccp;
      }
    }

    /* ★ v3.10: حفظ رقم الهاتف الحقيقي — يلزم حسابات Google (بدل الصيغة الداخلية g-<sub>)
       تحقق شامل: أرقام فقط 9-15 مع تطبيع المسافات + فحص التفرد (الهاتف فريد في القاعدة) */
    if (phone !== undefined) {
      const cleaned = String(phone).replace(/[\s.\-()]/g, "").trim();
      if (!/^\+?\d{9,15}$/.test(cleaned))
        return fail(400, "رقم الهاتف غير صحيح — أدخل 9 إلى 15 رقماً (مثال: 0555000111)");
      /* تطبيع جزائري شائع: 00213… → 0… / +213… → 0… */
      let normalized = cleaned;
      if (normalized.startsWith("+213")) normalized = "0" + normalized.slice(4);
      else if (normalized.startsWith("00213")) normalized = "0" + normalized.slice(5);
      if (normalized.startsWith("213") && normalized.length === 12) normalized = "0" + normalized.slice(3);
      const dup = await User.findOne({ phone: normalized, _id: { $ne: me._id } }).lean().catch(() => null);
      if (dup) return fail(409, "رقم الهاتف مستعمل مسبقاً بحساب آخر");
      $set.phone = normalized;
    }

    /* ★ v3.19: زمرة الدم — تُقبل ذاتياً فقط في نافذة إكمال حساب Google (الهاتف لا يزال g-<sub>)
       أي «إنشاء حساب عميل»؛ بعد اكتمال الملف يصبح التعديل من الإدارة/المساعد/الأخصائي المعالج حصراً */
    if (bloodType !== undefined) {
      const isGoogleCompletion = /^g-[A-Za-z0-9_-]{6,}$/.test(String(me.phone || ""));
      if (!isGoogleCompletion || me.role !== "client")
        return fail(403, "تعديل زمرة الدم يتم من الإدارة أو المساعد أو الأخصائي المعالج");
      try {
        $set.bloodType = normalizeBloodType(bloodType);
      } catch {
        return fail(400, "زمرة الدم غير صحيحة — اختر إحدى الفصائل الثماني");
      }
      if (!$set.bloodType) return fail(400, "زمرة الدم إلزامية عند إنشاء الحساب");
    }

    /* ★ v3.24.2: تاريخ الميلاد بدل السن اليدوي — يعدّله العميل من ملفه في أي وقت،
       والسن تُحسب لحظياً عند كل قراءة فيتحدّث عرضها ذاتياً كل سنة (ولا حاجة لأي تحديث يدوي) */
    if (birthDate !== undefined || age !== undefined || gender !== undefined) {
      if (me.role !== "client")
        return fail(403, "بيانات العميل (تاريخ الميلاد والجنس) تُضبط في حسابات العملاء فقط");
      if (birthDate !== undefined) {
        const bd = String(birthDate || "").trim();
        if (bd === "") {
          $set.birthDate = "";
        } else if (/^\d{4}-\d{2}-\d{2}$/.test(bd)) {
          $set.birthDate = bd;
        } else {
          return fail(400, "تاريخ الميلاد غير صحيح — الصيغة يوم/شهر/سنة كاملة");
        }
      }
      if (age !== undefined) {
        const n = Number(age);
        $set.age = age === null || age === "" || !Number.isFinite(n) ? null : Math.max(0, Math.min(120, Math.round(n)));
      }
      if (gender !== undefined) {
        $set.gender = gender === "male" || gender === "female" ? gender : null;
      }
    }

    if (!Object.keys($set).length && !Object.keys($unset).length)
      return ok({ user: toSafeUser(me) });

    const u = await User.findOneAndUpdate(
      { _id: me._id },
      Object.keys($unset).length ? { $set, $unset } : { $set },
      { new: true }
    ).lean();
    const safe = u ? withOwnPayment(u, toSafeUser(u)) : withOwnPayment(me, toSafeUser(me));
    /* ★ v3.36 (F-04): عند تغيير كلمة المرور يُعاد توكن جديد لهذه الجلسة (برقم الإصدار الجديد)
       فلا يخرج المستخدم من حسابه بينما تُبطل كل الجلسات الأخرى */
    const freshToken = $set.tokenVersion !== undefined && u ? issueToken(String(u._id), Number($set.tokenVersion)) : undefined;
    return ok(freshToken ? { user: safe, token: freshToken } : { user: safe });
  });
}
