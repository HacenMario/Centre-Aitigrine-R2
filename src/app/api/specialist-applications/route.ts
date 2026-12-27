/**
 * بوابة ترشح الأخصائيين الخارجيين (★ v3.31 — محدثة v3.34)
 * POST (عام): تقديم ترشح من صفحة الأخصائيين — المرشّح يختار كلمة مرور حسابه بنفسه
 *   (تُخزَّن مُعمّاة bcrypt فوراً ولا يظهر النص الصريح في أي مكان) — يصل الإدارة إشعاراً فورياً
 * GET (إدارة): ?mode=external-ids → معرفات الأخصائيين «من خارج المركز» (لشارة الإدارة)
 *              بدون mode → قائمة الطلبات (المعلقة أولاً ثم الأحدث) — بلا أي بيانات كلمة المرور
 * PATCH (إدارة): { id, action: approve | reject, commissionRate?, adminNote? }
 *   approve → إنشاء حساب أخصائي «من خارج المركز» بنسبة الأجر التي تحددها الإدارة
 *             وكلمة المرور التي اختارها المرشّح عند التقديم (بلا كلمات مؤقتة)
 */
import { NextRequest } from "next/server";
import { ok, fail, handle } from "@/lib/api-helpers";
import { SpecialistApplication, User } from "@/lib/models";
import { hashPassword, requireUser, toSafeUser } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { applicationApprovedText, applicationReceivedText } from "@/lib/notify-text";
import { notifyStaff, notifyUser } from "@/lib/push";

/** أرقام هاتف معقولة: 9 إلى 15 رقماً مع فواصل اختيارية */
function normPhone(raw: string): string | null {
  const p = String(raw || "").trim();
  const digits = p.replace(/\D/g, "");
  if (digits.length < 9 || digits.length > 15) return null;
  return p;
}

export async function POST(req: NextRequest) {
  return handle(async () => {
    const b = await req.json().catch(() => ({}));
    const name = String(b.name || "").trim().slice(0, 80);
    const phone = normPhone(String(b.phone || ""));
    const email = String(b.email || "").trim().slice(0, 120);
    const specialty = ["psychological", "art_therapy", "both"].includes(b.specialty)
      ? b.specialty
      : "psychological";
    const title = String(b.title || "").trim().slice(0, 120);
    const bio = String(b.bio || "").trim().slice(0, 600);
    const credentials = String(b.credentials || "").trim().slice(0, 1200);
    const yearsExperience = Math.max(0, Math.min(70, Math.round(Number(b.yearsExperience) || 0)));
    const langs = Array.isArray(b.langs)
      ? [...new Set(b.langs.map(String).filter((l: string) => ["ar", "fr", "en"].includes(l)))]
      : [];
    if (!langs.length) langs.push("ar");

    if (name.length < 2) return fail(400, "الاسم الكامل مطلوب");
    if (!phone) return fail(400, "رقم الهاتف غير صحيح — أدخل 9 أرقام على الأقل");
    if (credentials.length < 10) return fail(400, "اذكر شهاداتك وخبرتك باختصار (10 أحرف على الأقل)");
    /* ★ v3.35: الصورة الشخصية وصورة إثبات الشهادة إلزاميتان — يكتمل ملف الأخصائي فور
       الاعتماد دون أن تُكمل الإدارة شيئاً في حسابه */
    const photoBase64 = typeof b.photoBase64 === "string" && b.photoBase64.startsWith("data:image/") ? b.photoBase64 : "";
    const proofImages = Array.isArray(b.proofImages)
      ? b.proofImages.filter((p: unknown) => typeof p === "string" && p.startsWith("data:image/")).slice(0, 3)
      : [];
    if (!photoBase64) return fail(400, "ارفع صورتك الشخصية — تظهر في ملفك المهني للزوار");
    if (!proofImages.length) return fail(400, "ارفع صورة إثبات واحدة على الأقل لشهادتك أو خبرتك — تراها الإدارة فقط");
    for (const p of [photoBase64, ...proofImages]) {
      if (p.length > 1600000) return fail(413, "إحدى الصور كبيرة جداً — اختر صورة أصغر وأعد المحاولة");
    }
    /* ★ v3.34: كلمة المرور يختارها المرشّح — تُعمّى فوراً ولا تُخزَّن صريحة أبداً */
    const password = String(b.password || "");
    if (password.length < 6) return fail(400, "كلمة المرور 6 أحرف على الأقل — ستدخل بها حسابك بعد الاعتماد مباشرة");
    const passwordHash = hashPassword(password);

    /* لا ترشحين معلقين بنفس الهاتف — يمنع الإغراق ويحفظ ترتيب المراجعة */
    const dup = await SpecialistApplication.findOne({ phone, status: "pending" }).lean();
    if (dup) return fail(409, "لديك طلب ترشح قيد المراجعة بهذا الرقم — انتظر رد الإدارة");

    const app = await SpecialistApplication.create({
      name,
      phone,
      email,
      specialty,
      title,
      bio,
      yearsExperience,
      langs,
      credentials,
      /* ★ v3.35: الصورة الشخصية وصور إثبات الشهادة من نافذة الترشح —
         الاعتماد ينسخ الصورة إلى الحساب فلا تُكمل الإدارة الملف يدوياً */
      photoBase64: typeof b.photoBase64 === "string" ? b.photoBase64.slice(0, 1600000) : "",
      proofImages: proofImages.map((p: string) => p.slice(0, 1600000)),
      passwordHash,
      status: "pending",
    });
    const specialtyLabel =
      specialty === "art_therapy" ? "أرطوفوني" : specialty === "both" ? "نفسي وأرطوفوني" : "نفسي";
    notifyStaff(applicationReceivedText({ name, specialtyLabel }), "general", "applications");
    await logAudit({ _id: null, name, role: "guest" }, "applications.create", `ترشح: ${name}`, phone, String(app._id));
    return ok({ created: true });
  });
}

export async function GET(req: NextRequest) {
  return handle(async () => {
    await requireUser(["admin"]);
    const { searchParams } = new URL(req.url);

    const status = searchParams.get("status");
    const q: Record<string, unknown> = {};
    if (status && ["pending", "approved", "rejected"].includes(status)) q.status = status;
    /* المعلقة أولاً (أقدمها أولاً — عدالة المراجعة) ثم الأحدث */
    const rows = await SpecialistApplication.find(q)
      .sort({ status: 1, createdAt: -1 })
      .limit(200)
      .lean<Record<string, unknown>[]>();
    const [pendingCount, approvedCount, rejectedCount] = await Promise.all([
      SpecialistApplication.countDocuments({ status: "pending" }),
      SpecialistApplication.countDocuments({ status: "approved" }),
      SpecialistApplication.countDocuments({ status: "rejected" }),
    ]);
    return ok({
      applications: rows.map((r) => ({
        _id: String(r._id),
        name: r.name,
        phone: r.phone,
        email: r.email || "",
        specialty: r.specialty || "psychological",
        title: r.title || "",
        bio: r.bio || "",
        yearsExperience: r.yearsExperience ?? 0,
        langs: r.langs || ["ar"],
        credentials: r.credentials || "",
        /* ★ v3.35: الصورة الشخصية وصور إثبات الشهادة — للإدارة فقط عند المراجعة */
        photoBase64: r.photoBase64 || "",
        proofImages: Array.isArray(r.proofImages) ? r.proofImages : [],
        status: r.status || "pending",
        reviewedByName: r.reviewedByName || "",
        reviewedAt: r.reviewedAt || null,
        adminNote: r.adminNote || "",
        createdUserId: r.createdUserId ? String(r.createdUserId) : null,
        createdAt: r.createdAt,
      })),
      counts: { pending: pendingCount, approved: approvedCount, rejected: rejectedCount },
    });
  });
}

export async function PATCH(req: NextRequest) {
  return handle(async () => {
    const me = await requireUser(["admin"]);
    const b = await req.json().catch(() => ({}));
    const id = String(b.id || "");
    const action = String(b.action || "");
    if (!id || !["approve", "reject"].includes(action)) return fail(400, "طلب غير صحيح");
    const app = await SpecialistApplication.findById(id);
    if (!app) return fail(404, "الطلب غير موجود");
    if (app.status !== "pending") return fail(409, "تمت مراجعة هذا الطلب مسبقاً");
    const adminNote = String(b.adminNote || "").trim().slice(0, 400);

    if (action === "reject") {
      app.status = "rejected";
      app.reviewedBy = me._id;
      app.reviewedByName = me.name;
      app.reviewedAt = new Date();
      app.adminNote = adminNote;
      await app.save();
      await logAudit(
        { _id: me._id, name: me.name, role: me.role },
        "applications.reject",
        `ترشح: ${app.name}`,
        adminNote || "رفض",
        id
      );
      return ok({ rejected: true });
    }

    /* الاعتماد: إنشاء حساب أخصائي من خارج المركز — التحقق من الهاتف أولاً */
    const phoneTaken = await User.findOne({ phone: app.phone }).lean();
    if (phoneTaken) return fail(409, "رقم الهاتف مستخدم مسبقاً في الحسابات — راجع رقم المرشّح ثم أعتمد الطلب");
    /* ★ v3.34: كلمة المرور التي اختارها المرشّح عند التقديم (مخزنة معمأة) —
       الطلبات القديمة السابقة للتحديث بلا كلمة مرور تُرفض برسالة واضحة */
    if (!app.passwordHash)
      return fail(400, "هذا الطلب قُدّم قبل تحديث بوابة الترشح (بلا كلمة مرور) — اطلب من المرشّح إعادة التقديم");
    const commissionRate = Math.max(0, Math.min(100, Math.round(Number(b.commissionRate) || 0)));
    const u = await User.create({
      name: app.name,
      phone: app.phone,
      passwordHash: app.passwordHash,
      role: "specialist",
      specialty: app.specialty || "psychological",
      langs: app.langs?.length ? app.langs : ["ar"],
      title: app.title || "",
      titleFr: "",
      titleEn: "",
      bio: app.bio || "",
      bioFr: "",
      bioEn: "",
      yearsExperience: app.yearsExperience ?? 0,
      /* ★ v3.35: الصورة الشخصية من الترشح — الحساب يولد مكتمل الأطقم بلا تدخل إداري */
      photoBase64: app.photoBase64 || "",
      commissionRate,
      payModel: "commission",
      serviceIds: [],
      specialties: [],
      weeklyHours: {},
      isExternal: true,
      allowSelfSchedule: true,
      /* ★ v3.36: الأخصائي من خارج المركز بلا صلاحية تغيير الموعد افتراضياً —
         يمنحها صاحب المركز متى شاء من نافذة تعديل الأخصائي في صفحة الحسابات */
      allowReschedule: false,
      active: true,
    });
    app.status = "approved";
    app.reviewedBy = me._id;
    app.reviewedByName = me.name;
    app.reviewedAt = new Date();
    app.adminNote = adminNote;
    app.createdUserId = u._id;
    await app.save();
    await logAudit(
      { _id: me._id, name: me.name, role: me.role },
      "applications.approve",
      `ترشح: ${app.name}`,
      `اعتماد + إنشاء حساب أخصائي (نسبة ${commissionRate}%)`,
      id
    );
    /* إشعار ترحيبي يصل داخل الحساب عند أول دخول — يرشده لإكمال ملفه المهني ومعلومات الاستلام والأوقات */
    notifyUser(String(u._id), applicationApprovedText({ centerName: "مركز آيت تقرين" }), "general", "login:specialist");
    return ok({ approved: true, user: toSafeUser(u) });
  });
}
