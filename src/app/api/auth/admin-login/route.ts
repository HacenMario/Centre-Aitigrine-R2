/**
 * بوابة الإدارة — الدخول ببيانات الحساب المحددة مسبقاً في بيئة النشر
 * POST { phone, password }
 * .env: ADMIN_PHONE / ADMIN_PASSWORD / ADMIN_NAME (اختياري)
 * عند أول دخول ناجح يُنشأ حساب الإدارة في قاعدة البيانات تلقائياً (كلمة المرور تُخزَّن مشفّرة)
 * ★ v3.36 (F-03): حجب المحاولات المتكررة (نمط /api/auth/login: 5 إخفاقات/هاتف و20/عنوان → 15 دقيقة)
 * ★ v3.36 (F-06): رسائل الرفض عامة — لا تلمس بنية الإعداد ولا ملفات البيئة
 */
import crypto from "crypto";
import { NextRequest } from "next/server";
import { ok, fail, handle } from "@/lib/api-helpers";
import { User } from "@/lib/models";
import { createSession, destroySession, hashPassword, toSafeUser } from "@/lib/auth";
import { clientIp, clearLoginFails, loginBlockRemaining, recordLoginFail } from "@/lib/security";
import { ensureVapidKeys } from "@/lib/push";
import { logAudit } from "@/lib/audit";

function safeEqual(a: string, b: string): boolean {
  const ba = crypto.createHash("sha256").update(String(a)).digest();
  const bb = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(ba, bb);
}

export async function POST(req: NextRequest) {
  return handle(async () => {
    const body = await req.json().catch(() => ({}));
    const phone = String(body.phone || "").trim();
    const password = String(body.password || "");
    if (!phone || !password) return fail(400, "يرجى إدخال رقم الهاتف وكلمة المرور");

    /* ★ v3.36 (F-03): حجب المحاولات المتكررة — نفس آلية دخول المستخدمين (security.ts) */
    const ip = clientIp(req);
    const blockedFor = loginBlockRemaining(phone, ip);
    if (blockedFor > 0) {
      await logAudit(null, "auth.blocked", `هاتف: ${phone}`, `حجب البوابة ${blockedFor}s`, ip);
      return fail(
        429,
        `محاولات كثيرة خاطئة — حُجب الدخول مؤقتاً، أعد المحاولة بعد ${Math.ceil(blockedFor / 60)} دقيقة`
      );
    }

    const envPhone = String(process.env.ADMIN_PHONE || "").trim();
    const envPass = String(process.env.ADMIN_PASSWORD || "");
    if (!envPhone || !envPass) {
      return fail(500, "بوابة الإدارة غير مضبوطة على الخادم — تواصل مع مسؤول الموقع التقني");
    }

    if (!safeEqual(phone, envPhone) || !safeEqual(password, envPass)) {
      const launched = recordLoginFail(phone, ip);
      await logAudit(null, "auth.adminLoginFail", `هاتف: ${phone}`, launched ? "أُطلق الحجب (5 فشلات)" : "بوابة الإدارة — بيانات خاطئة", ip);
      return fail(401, launched ? "محاولات كثيرة خاطئة — حُجب الدخول 15 دقيقة" : "بيانات الدخول غير صحيحة");
    }

    /* البحث عن حساب الإدارة أو إنشاؤه تلقائياً من بيانات .env */
    let user = await User.findOne({ phone: envPhone });
    if (!user) {
      user = await User.create({
        name: String(process.env.ADMIN_NAME || "إدارة المركز").trim() || "إدارة المركز",
        phone: envPhone,
        passwordHash: hashPassword(envPass),
        role: "admin",
        langs: ["ar"],
      });
      ensureVapidKeys().catch(() => {});
    } else {
      if (user.role !== "admin" && user.role !== "assistant") {
        return fail(409, "هذا الرقم مستعمل بحساب آخر — غيّر ADMIN_PHONE في .env");
      }
      /* مزامنة كلمة المرور مع .env عند تغيّرها */
      const bcrypt = (await import("bcryptjs")).default;
      if (!bcrypt.compareSync(envPass, user.passwordHash)) {
        user.passwordHash = hashPassword(envPass);
        await user.save();
      }
      if (user.active === false) return fail(403, "حساب الإدارة معطّل — فعّله من قاعدة البيانات");
    }

    await destroySession().catch(() => {});
    clearLoginFails(phone, ip);
    /* ★ v3.36: توكن الجلسة يحمل tokenVersion الحالي — تغيير كلمة المرور لاحقاً يبطل القديم */
    const token = await createSession(String(user._id), user.tokenVersion || 0);
    await logAudit({ _id: user._id, name: user.name, role: user.role }, "auth.login", `هاتف: ${envPhone}`, "دخول بوابة الإدارة", String(user._id));
    return ok({ user: toSafeUser(user), token });
  });
}
