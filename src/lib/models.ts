/**
 * مركز أيت تقرين — نماذج MongoDB (mongoose)
 * كل بيانات المركز: حسابات، خدمات، تكوينات، مواعيد، كتب إلكترونية، إعدادات، إشعارات
 */
import mongoose, { Schema, type Model, type InferSchemaType } from "mongoose";

/* ─────────────── الحسابات ─────────────── */
const UserSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, unique: true, trim: true },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: ["admin", "assistant", "specialist", "trainer", "client"],
      required: true,
      index: true,
    },
    /** ★ v3.11: المكوِّن = حساب من فريق الطاقم بنفس ملف الأخصائي المهني
     *  (اللقب/النبذة/التخصصات/الصورة/سنوات الخبرة) لكن:
     *  — لا يظهر في قائمة الأخصائيين العامة ولا في فريق الرئيسية
     *  — لا يمكن حجز مواعيد معه ولا يقبل مواعيد
     *  — ينشر المقالات ويُكلَّف بالتكوينات (trainerId في Course) */
    /** للأخصائي: نفسي / أرطوفوني / كلاهما */
    specialty: {
      type: String,
      enum: ["psychological", "art_therapy", "both"],
      default: undefined,
    },
    /** لغات الأخصائي (عربية دائماً + فرنسية/إنجليزية اختيارياً) */
    langs: { type: [String], default: ["ar"] },
    title: { type: String, default: "" }, // اللقب المهني (عربي)
    titleFr: { type: String, default: "" }, // اللقب المهني بالفرنسية
    titleEn: { type: String, default: "" }, // اللقب المهني بالإنجليزية
    bio: { type: String, default: "" },
    bioFr: { type: String, default: "" },
    bioEn: { type: String, default: "" },
    photoBase64: { type: String, default: "" },
    /** سنوات الخبرة (للأخصائي) */
    yearsExperience: { type: Number, default: 0, min: 0, max: 70 },
    /** ★ v3.23: نسبة الأخصائي من كل جلسة (%) — تضبطها الإدارة لكل أخصائي على حدة (0-100)
     *  المستحقات الشهرية = مجموع (سعر الجلسة الصافي بعد الخصم × النسبة) للجلسات المنتهية */
    commissionRate: { type: Number, default: 0, min: 0, max: 100 },
    /** ★ v3.24: نظام أجر الأخصائي — يختار صاحب المركز لكل أخصائي على حدة:
     *  — commission: نسبة من كل جلسة منتهية (سلوك v3.23)
     *  — salary: راتب شهري ثابت يُدار ويُصرف عبر نظام الموارد البشرية (تُهمل النسبة في المستحقات) */
    payModel: { type: String, enum: ["commission", "salary"], default: "commission" },
    /** ★ v3.24: الراتب الشهري الثابت (دج) لنظام الراتب — يظهر في نظام الموارد البشرية */
    salaryAmount: { type: Number, default: 0, min: 0 },
    /** ★ v3.31: أخصائي من خارج المركز — انضم عبر بوابة الترشح واعتمدته الإدارة؛
     *  شارة «من خارج المركز» تظهر لحساب الإدارة فقط ولا تُنشر للزوار أبداً */
    isExternal: { type: Boolean, default: false },
    /** ★ v3.34: معلومات استلام المستحقات — يملؤها الأخصائي من ملفه الشخصي،
     *  وتظهر للإدارة حصراً (في حساب كل أخصائي) لصرف مستحقات نهاية الشهر
     *  عبر إحدى وسيلتَيه: RIP بريدي موب (20 رقماً) أو رقم CCP (الحساب/المفتاح).
     *  لا تدخل SafeUser إطلاقاً — تُسحب صراحة فقط لنفسه وللإدارة */
    paymentRip: { type: String, default: "", trim: true, maxlength: 24 },
    paymentCcp: { type: String, default: "", trim: true, maxlength: 16 },
    /** ★ v3.31: إدارة ذاتية للتوفر — الأخصائي يعدّل أوقات استقباله من ملفه الشخصي
     *  (كل حفظ يوثَّق في سجل التدقيق ويصل الإدارة إشعاراً)؛ قفل الإدارة يحوّله للعرض فقط
     *  وتعود إدارة الأوقات كاملة لحسابات الإدارة كما كانت */
    allowSelfSchedule: { type: Boolean, default: true },
    /** ★ v3.36: صلاحية تغيير الموعد من طرف الأخصائي — يتحكم بها صاحب المركز لكل أخصائي على حدة
     *  (تفتح/تغلق زر «تغيير موعد» في صفحة مواعيدي). null = تُستنبط من isExternal تلقائياً:
     *  التابعون للمركز نعم، والأخصائي من خارج المركز لا — فلا حاجة لترحيل الحسابات القديمة */
    allowReschedule: { type: Boolean, default: null },
    /** التخصصات المرتبطة بالأخصائي — مراجع مجموعة التخصصات */
    specialties: [{ type: Schema.Types.ObjectId, ref: "Specialty" }],
    /** ★ v3.12: الخدمات التي يجيدها الأخصائي — عند الحجز يختار العميل من بينها فقط
     *  (لا تُعرض عليه كل خدمات العيادة — الربط يتم من إعدادات حساب الأخصائي) */
    serviceIds: [{ type: Schema.Types.ObjectId, ref: "Service" }],
    /** ساعات العمل الأسبوعية — تُحدد بالنقر: { "0": ["09:00","10:00"], ... } */
    weeklyHours: { type: Map, of: [String], default: {} },
    /** الأخصائي المعالج للعميل (يضبطه الأدمين) */
    assignedSpecialistId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    /** ★ v3.19: زمرة الدم — إلزامية عند إنشاء حساب عميل جديد (تسجيل ذاتي / إكمال Google)؛
     *  للمسجَّلين سابقاً تضيفها/تعدّلها: الإدارة أو المساعد أو الأخصائي المعالج (من حساب العميل أو ملفه الطلبي) */
    bloodType: {
      type: String,
      enum: ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"],
      default: null,
    },
    /** ★ v3.24.2: تاريخ الميلاد الكامل (YYYY-MM-DD) — السن يُحسب لحظياً عند كل قراءة
     *  فيتحدَّث تلقائياً كل سنة دون أي إدخال يدوي، والسن المخزّن تبقى للتوافق مع القديمين */
    birthDate: { type: String, default: "" },
    /** ★ v3.24: سن العميل (اختياري) — يُشتق تلقائياً من تاريخ الميلاد عند توفره */
    age: { type: Number, default: null, min: 0, max: 120 },
    /** ★ v3.24: جنس العميل — ذكر أو أنثى (قائمة منسدلة، اختياري) */
    gender: { type: String, enum: ["male", "female"], default: null },
    /** عبارة الاسترجاع (نمط طمأنينة) — تُحفظ مشفّرة bcrypt (والقديم SHA-256 + ملح يُرقّى تلقائياً)، لا تُرسل أبداً للواجهة
     *  العميل يستعيد حسابه فورياً بها دون انتظار الإدارة */
    recoveryHash: { type: String, default: null },
    recoverySalt: { type: String, default: null },
    /** ★ v3.36: إصدار صلاحية الجلسات — يُرفع عند تغيير كلمة المرور أو الاسترجاع
     *  فيُبطل فوراً كل التوكنات الصادرة قبله (التحقق يقارن tv داخل التوكن بهذا الرقم) */
    tokenVersion: { type: Number, default: 0 },
    /* v3.8: دخول Google — مرتبط بالحساب بعد أول دخول ناجح */
    googleId: { type: String, default: "", index: true },
    googleEmail: { type: String, default: "" },
    active: { type: Boolean, default: true },
    /* ★ v3.29.0: مؤشر قراءة الإشعارات الجماعية لكل مستخدم — الجماعي مشترك (بلا userId)
       فلا يصح تخزين قراءته في المستند المشترك؛ قراءتي له = تقدم مؤشري بعد إنشائه */
    broadcastReadAt: { type: Date, default: undefined },
  },
  { timestamps: true }
);
export type UserDoc = InferSchemaType<typeof UserSchema> & { _id: mongoose.Types.ObjectId };
export const User: Model<UserDoc> =
  (mongoose.models.User as Model<UserDoc>) || mongoose.model<UserDoc>("User", UserSchema);

/* ─────────────── التخصصات (افتراضية دائمة + مخصصة) ───────────────
 * قائمة مرجعية ثابتة تُبذر مرة واحدة عند أول تشغيل (ليست بيانات تجريبية)
 * يمكن للإدارة إضافة تخصصات أخرى بثلاث لغات — الافتراضية لا تُحذف
 */
const SpecialtySchema = new Schema(
  {
    /** رمز ثابت للتخصصات الافتراضية — يمنع إعادة زرع المحذوفة ويحمي الأسماء المعدلة */
    code: { type: String, default: "", index: true },
    name: {
      ar: { type: String, required: true },
      fr: { type: String, default: "" },
      en: { type: String, default: "" },
      tr: { type: String, default: "" },
      es: { type: String, default: "" },
    },
    builtin: { type: Boolean, default: false, index: true },
    order: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);
export type SpecialtyDoc = InferSchemaType<typeof SpecialtySchema> & { _id: mongoose.Types.ObjectId };
export const Specialty: Model<SpecialtyDoc> =
  (mongoose.models.Specialty as Model<SpecialtyDoc>) ||
  mongoose.model<SpecialtyDoc>("Specialty", SpecialtySchema);

/* ─────────────── الجلسات ─────────────── */
const SessionSchema = new Schema(
  {
    token: { type: String, required: true, unique: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);
export const Session =
  (mongoose.models.Session as Model<InferSchemaType<typeof SessionSchema>>) ||
  mongoose.model("Session", SessionSchema);

/* ─────────────── إعدادات المركز (مستند وحيد) ─────────────── */
const SettingsSchema = new Schema(
  {
    key: { type: String, default: "center", unique: true },
    centerName: { type: String, default: "مركز أيت تقرين" },
    centerNameFr: { type: String, default: "" },
    centerNameEn: { type: String, default: "" },
    /** ★ v3.10: تركي/إسباني — كل حقول الواجهة بخمس لغات */
    centerNameTr: { type: String, default: "" },
    centerNameEs: { type: String, default: "" },
    tagline: { type: String, default: "" },
    taglineFr: { type: String, default: "" },
    taglineEn: { type: String, default: "" },
    taglineTr: { type: String, default: "" },
    taglineEs: { type: String, default: "" },
    aboutShort: { type: String, default: "" },
    aboutShortFr: { type: String, default: "" },
    aboutShortEn: { type: String, default: "" },
    aboutShortTr: { type: String, default: "" },
    aboutShortEs: { type: String, default: "" },
    phone: { type: String, default: "" },
    whatsapp: { type: String, default: "" },
    email: { type: String, default: "" },
    address: { type: String, default: "" },
    addressFr: { type: String, default: "" },
    addressEn: { type: String, default: "" },
    addressTr: { type: String, default: "" },
    addressEs: { type: String, default: "" },
    lat: { type: Number, default: 36.7538 }, // الجزائر العاصمة افتراضياً
    lng: { type: Number, default: 3.0588 },
    /** رابط الموقع على خرائط Google — يوجّه الزوار للمركز مباشرة */
    mapsUrl: { type: String, default: "" },
    logoBase64: { type: String, default: "" },
    /** تفعيل اللغات FR/EN/TR/ES (العربية دائماً) */
    langFr: { type: Boolean, default: true },
    langEn: { type: Boolean, default: true },
    langTr: { type: Boolean, default: true },
    langEs: { type: Boolean, default: true },
    /** خيارات الحقول تُدار من الإدارة */
    options: {
      specialties: { type: [String], default: [] },
      /** ★ v3.10: رموز التخصصات الافتراضية التي حذفتها الإدارة — تمنع إعادة زرعها عند الإقلاع */
      deletedBuiltinSpecialties: { type: [String], default: [] },
      /** v3.5: التصنفات ثلاثية اللغة — كل عنصر { ar, fr, en } (القديمة نصوص تُطبَّع تلقائياً) */
      serviceCategories: { type: [Schema.Types.Mixed], default: [] },
      courseCategories: { type: [Schema.Types.Mixed], default: [] },
      slotMinutes: { type: Number, default: 60 },
      dayStart: { type: String, default: "09:00" },
      dayEnd: { type: String, default: "17:00" },
      /** v3.5: أوقات كل يوم من الأسبوع — { "0": { start, end, closed }, … }
       *  0 = الأحد … 6 = السبت — اليوم بلا إدخال يسقط على dayStart/dayEnd العام */
      dayHours: { type: Schema.Types.Mixed, default: {} },
    },
    social: {
      facebook: { type: String, default: "" },
      instagram: { type: String, default: "" },
      tiktok: { type: String, default: "" },
      youtube: { type: String, default: "" },
      telegram: { type: String, default: "" },
    },
    /** سلايدر الوسائط في الرئيسية — صور/فيديو (url = ملف مرفوع على القرص، data = base64 قديم) */
    sliderMedia: [
      {
        type: { type: String, enum: ["image", "video"] },
        url: { type: String, default: "" }, // /api/media/<file> — النظام الجديد v3
        data: { type: String, default: "" }, // dataURL base64 — توافق قديم
        title: { type: String, default: "" },
      },
    ],
    /** ★ v3.23: الراتب الثابت الشهري للمساعدة (دج) — تُعدّله الإدارة في صفحة الأجور والمستحقات،
     *  ويُستخدم قيمةً افتراضية لأي شهر لم تُسجَّل تسوياته بعد (غياب الشهر يُخصم في PayrollAdjustment) */
    assistantSalary: { type: Number, default: 0, min: 0 },
    /** مفاتيح VAPID لإشعارات الويب */
    vapidPublic: { type: String, default: "" },
    vapidPrivate: { type: String, default: "" },
  },
  { timestamps: true }
);
export type SettingsDoc = InferSchemaType<typeof SettingsSchema> & { _id: mongoose.Types.ObjectId };
export const Settings: Model<SettingsDoc> =
  (mongoose.models.Settings as Model<SettingsDoc>) || mongoose.model<SettingsDoc>("Settings", SettingsSchema);

/* ─────────────── الخدمات ─────────────── */
const ServiceSchema = new Schema(
  {
    title: { type: String, required: true, trim: true },
    titleFr: { type: String, default: "" },
    titleEn: { type: String, default: "" },
    description: { type: String, default: "" },
    descriptionFr: { type: String, default: "" },
    descriptionEn: { type: String, default: "" },
    icon: { type: String, default: "✨" }, // أيقونة إيموجي من كيبورد الهاتف
    category: { type: String, default: "" },
    price: { type: Number, default: 0 },
    durationMin: { type: Number, default: 60 },
    coverBase64: { type: String, default: "" },
    active: { type: Boolean, default: true },
    order: { type: Number, default: 0 },
  },
  { timestamps: true }
);
export type ServiceDoc = InferSchemaType<typeof ServiceSchema> & { _id: mongoose.Types.ObjectId };
export const Service: Model<ServiceDoc> =
  (mongoose.models.Service as Model<ServiceDoc>) || mongoose.model<ServiceDoc>("Service", ServiceSchema);

/* ─────────────── التكوينات ─────────────── */
const CourseSchema = new Schema(
  {
    title: { type: String, required: true, trim: true },
    titleFr: { type: String, default: "" },
    titleEn: { type: String, default: "" },
    description: { type: String, default: "" },
    descriptionFr: { type: String, default: "" },
    descriptionEn: { type: String, default: "" },
    category: { type: String, default: "" },
    /** ★ v3.11: المكوِّن المسؤول عن التكوين — مرجع حساب دور «مكون»
     *  trainerName يُزامَن من اسم الحساب خلفياً (وتبقى الكتابة الحرة القديمة تعمل) */
    trainerId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    trainerName: { type: String, default: "" },
    price: { type: Number, default: 0 },
    capacity: { type: Number, default: 0 }, // 0 = بلا حد
    /** المسجّلون في التكوين — لحساب المقاعد المتبقية وشريط التقدم (نمط طمأنينة) */
    enrolledIds: [{ type: Schema.Types.ObjectId, ref: "User" }],
    /** ★ v3.27: طلبات تسجيل بانتظار تأكيد الإدارة — للتكوينات المؤسعرة؛ المجانية تُسجَّل مباشرة،
     *  ومواد PDF تُفتح للمسجّلين المؤكدين حصراً */
    pendingIds: [{ type: Schema.Types.ObjectId, ref: "User" }],
    coverBase64: { type: String, default: "" },
    /** صور التكوين base64 */
    images: { type: [String], default: [] },
    /** ★ v3.26: مواد التكوين — ملفات PDF تُفتح بالقارئ التفاعلي للمسجّلين حصراً */
    materials: [
      {
        name: { type: String, default: "", maxlength: 200 },
        url: { type: String, default: "" },
        _id: false,
      },
    ],
    /** حصص التكوين — منطق أوقات حقيقي */
    sessions: [
      {
        title: { type: String, default: "" },
        date: { type: String, required: true }, // YYYY-MM-DD
        start: { type: String, required: true }, // HH:mm
        end: { type: String, required: true }, // HH:mm
      },
    ],
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);
export type CourseDoc = InferSchemaType<typeof CourseSchema> & { _id: mongoose.Types.ObjectId };
export const Course: Model<CourseDoc> =
  (mongoose.models.Course as Model<CourseDoc>) || mongoose.model<CourseDoc>("Course", CourseSchema);

/* ─────────────── الإعلانات (نمط طمأنينة v1.15) ───────────────
 * الإدارة تنشئ الإعلانات (صور + فيديو)، المنشور منها يظهر في صفحة الإعلانات
 * العمومية والإعلان العائم وشريط الإعلانات. التفاعل: مشاهدة/إعجاب/تعليق
 * للعملاء والأخصائيين — التعليق يقبل رد المركز وحجبه.
 */
const AdSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 140 },
    body: { type: String, required: true, trim: true, maxlength: 1500 },
    /** وسائط الإعلان: حتى 5 صور + فيديو واحد (data URLs) */
    media: {
      type: [String],
      default: [],
      validate: {
        validator: (v: unknown[]) => Array.isArray(v) && v.length <= 6,
        message: "MAX_6_MEDIA",
      },
    },
    /** ★ v3.26: نوع الإعلان — نص إلزامي يظهر في الشريط والبطاقات بدل «إعلان المركز»
     *  (مثال: إعلان تجاري، إعلان تكوين، إعلان كتاب إلكتروني) */
    adType: { type: String, default: "", trim: true, maxlength: 60 },
    /** ★ v3.26: لوغو اختياري يظهر في الشريط الدوّار والإعلان العائم */
    logo: { type: String, default: "" },
    /** ★ v3.26: قنوات التواصل الاختيارية — أيقونات حقيقية قابلة للنقر في الإعلان المنشور */
    contact: {
      phone: { type: String, default: "", trim: true, maxlength: 30 },
      whatsapp: { type: String, default: "", trim: true, maxlength: 30 },
      website: { type: String, default: "", trim: true, maxlength: 300 },
      instagram: { type: String, default: "", trim: true, maxlength: 300 },
      facebook: { type: String, default: "", trim: true, maxlength: 300 },
      tiktok: { type: String, default: "", trim: true, maxlength: 300 },
      youtube: { type: String, default: "", trim: true, maxlength: 300 },
      address: { type: String, default: "", trim: true, maxlength: 300 },
    },
    /** ★ v3.26: زر إجراء اختياري (نص + رابط) في الإعلان العائم والبطاقة */
    ctaText: { type: String, default: "", trim: true, maxlength: 40 },
    ctaUrl: { type: String, default: "", trim: true, maxlength: 300 },
    /** ★ v3.26: الظهور في الشريط الدوّار بالرئيسية + ترتيب الأولوية */
    ticker: { type: Boolean, default: true },
    order: { type: Number, default: 0, min: 0, max: 999 },
    /** ★ v3.26: عدّاد نقرات قنوات التواصل وأزرار الإجراء */
    clicks: { type: Number, default: 0, min: 0 },
    /** الإعلان العائم: يظهر تلقائياً للعملاء والأخصائيين في صفحات الموقع */
    float: { type: Boolean, default: false },
    /** كم مرة يظهر لكل مستخدم (حد يمنع الإزعاج) */
    floatPerUser: { type: Number, default: 3, min: 1, max: 20 },
    /** مدة الصلاحية بالأيام من لحظة النشر — بعدها يختفي تلقائياً */
    floatDays: { type: Number, default: 7, min: 1, max: 365 },
    expiresAt: { type: Date, default: null, index: true },
    /** تفاعلات الجمهور: مشاهدات فريدة + إعجابات + تعليقات (مع حجب ورد) */
    views: { type: Number, default: 0 },
    viewers: { type: [Schema.Types.ObjectId], default: [] },
    likes: { type: [Schema.Types.ObjectId], default: [] },
    comments: [
      {
        userId: { type: Schema.Types.ObjectId, ref: "User" },
        name: { type: String, default: "—", maxlength: 80 },
        text: { type: String, required: true, maxlength: 400 },
        /** حجب التعليق — يختفي من العرض العمومي */
        hidden: { type: Boolean, default: false },
        /** رد المركز على التعليق */
        reply: {
          text: { type: String, default: null, maxlength: 400 },
          at: { type: Date, default: null },
          _id: false,
        },
        createdAt: { type: Date, default: Date.now },
        _id: false,
      },
    ],
    /** عدّاد مرات الظهور لكل مستخدم (حد الإزعاج للإعلان العائم) */
    impressions: [
      {
        userId: { type: Schema.Types.ObjectId },
        count: { type: Number, default: 0 },
        _id: false,
      },
    ],
    /** DRAFT = مسودة | PUBLISHED = منشور | ARCHIVED = مؤرشف */
    status: {
      type: String,
      enum: ["DRAFT", "PUBLISHED", "ARCHIVED"],
      default: "DRAFT",
      index: true,
    },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    reviewedBy: { type: String, default: null },
    reviewedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "center_ads" }
);
AdSchema.index({ status: 1, reviewedAt: -1 });
export type AdDoc = InferSchemaType<typeof AdSchema> & { _id: mongoose.Types.ObjectId };
export const Ad: Model<AdDoc> =
  (mongoose.models.Ad as Model<AdDoc>) || mongoose.model<AdDoc>("Ad", AdSchema);

/* ─────────────── المواعيد ─────────────── */
const AppointmentSchema = new Schema(
  {
    clientId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    specialistId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    serviceId: { type: Schema.Types.ObjectId, ref: "Service", default: null },
    serviceTitle: { type: String, default: "" },
    /** العنوان بثلاث لغات ليظهر الموعد مترجماً عند كل مستخدم */
    serviceTitleFr: { type: String, default: "" },
    serviceTitleEn: { type: String, default: "" },
    kind: { type: String, enum: ["psychological", "art_therapy"], default: "psychological" },
    /** طريقة الجلسة: حضورية أو عن بُعد */
    mode: { type: String, enum: ["onsite", "remote"], default: "onsite" },
    /** سعر الجلسة (يحدده المركز) وحالة الأداء */
    price: { type: Number, default: 0 },
    paymentStatus: { type: String, enum: ["unpaid", "paid"], default: "unpaid" },
    /* v3.8: الكوبون والخصم والفاتورة */
    couponCode: { type: String, default: "", uppercase: true, trim: true },
    discount: { type: Number, default: 0 }, // مبلغ الخصم المطبّق (بدينار)
    invoiceNumber: { type: String, default: "", index: true },
    invoiceFile: { type: String, default: "" }, // اسم ملف PDF في GridFS
    invoiceAt: { type: Date, default: null },
    /** ★ v3.10: إصدار تخطيط الفاتورة — يُجبر إعادة توليد الفواتير القديمة للتخطيط الجديد (صفحة واحدة) */
    invoiceVersion: { type: String, default: "" },
    date: { type: String, required: true, index: true }, // YYYY-MM-DD
    time: { type: String, required: true }, // HH:mm
    status: {
      type: String,
      enum: ["pending", "confirmed", "completed", "cancelled"],
      default: "pending",
      index: true,
    },
    notes: { type: String, default: "" },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    remindedDay: { type: Boolean, default: false },
    remindedHour: { type: Boolean, default: false },
    /** ★ v3.35: حجز فائت (تاريخه مضى وحالته لم تصرف بعد) — يُنبَّه الإدارة والمساعد مرة
     *  واحدة لكل حجز فائت لمعالجته إلى منتهٍ أو ملغى في الوقت المناسب */
    overdueNotified: { type: Boolean, default: false },
  },
  { timestamps: true }
);
/* ★ v3.21.3: الفهرس الفريد يصبح جزئياً — يحمي الفتحات النشطة فقط (pending/confirmed)
 * الجذر: كان الفهرس القديم { date, time, specialistId } فريداً بغضّ النظر عن الحالة،
 * فالموعد المكتمل/الملغى كان يحجب فتحته للأبد — والحجز الجديد يُرفض خادمياً بـ E11000 خام
 * رغم أن فحص التصادم و"الأوقات المحجوزة" يعتبران المكتمل/الملغى متاحاً (تعارض قاتل).
 * المزامنة الفعلية (إسقاط القديم + بناء هذا) تتم عند الإقلاع في src/lib/mongo.ts
 * بأسلوب محصّن يعمل على كل نسخ MongoDB في الإنتاج. */
AppointmentSchema.index(
  { date: 1, time: 1, specialistId: 1 },
  {
    unique: true,
    name: "uniq_active_slot",
    partialFilterExpression: { status: { $in: ["pending", "confirmed"] } },
  }
);
export type AppointmentDoc = InferSchemaType<typeof AppointmentSchema> & { _id: mongoose.Types.ObjectId };
export const Appointment: Model<AppointmentDoc> =
  (mongoose.models.Appointment as Model<AppointmentDoc>) ||
  mongoose.model<AppointmentDoc>("Appointment", AppointmentSchema);

/* ─────────────── الكتب الإلكترونية ─────────────── */
const EbookSchema = new Schema(
  {
    title: { type: String, required: true, trim: true },
    titleFr: { type: String, default: "" },
    titleEn: { type: String, default: "" },
    summary: { type: String, default: "" },
    summaryFr: { type: String, default: "" },
    summaryEn: { type: String, default: "" },
    author: { type: String, default: "" },
    coverBase64: { type: String, default: "" },
    /** محتوى: فقرات نصية + أسطر إجابات تفاعلية */
    blocks: [
      {
        type: { type: String, enum: ["text", "answer"] }, // text = فقرة، answer = سطر إجابة
        text: { type: String, default: "" },
        lines: { type: Number, default: 1 }, // عدد أسطر الإجابة
      },
    ],
    /** ★ v3.20: السعر بالدينار الجزائري — 0 = مجاني يظهر محتواه للجميع، > 0 = مدفوع يظهر عنوانه وغلافه ونبذته فقط */
    price: { type: Number, default: 0, min: 0 },
    /** ★ v3.20: رابط الكتاب على Google Drive (PDF منظّم بالصور والجداول) — يظهر كرابط قابل للضغط للمستحقين فقط */
    driveLink: { type: String, default: "" },
    /** ★ v3.25: ملف PDF مدمج من رفع الإدارة (GridFS عبر /api/media) — قارئ الكتاب داخل الموقع للمستحقين */
    pdfUrl: { type: String, default: "" },
    /** ★ v3.25: اتجاه تقليب صفحات القارئ — rtl للعربية (افتراضي) وltr للفرنسية/الإنجليزية */
    direction: { type: String, enum: ["rtl", "ltr"], default: "rtl" },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);
export type EbookDoc = InferSchemaType<typeof EbookSchema> & { _id: mongoose.Types.ObjectId };
export const Ebook: Model<EbookDoc> =
  (mongoose.models.Ebook as Model<EbookDoc>) || mongoose.model<EbookDoc>("Ebook", EbookSchema);

/* ─────────────── طلبات شراء الكتب الإلكترونية (v3.20) ───────────────
 * العميل يطلب شراء كتاب مدفوع ← الطلب يصل للإدارة (إشعار + نافذة بالصوت)
 * قبول الإدارة ← إشعار للعميل بالتواصل عبر واتساب لتأكيد الدفع
 * تأكيد الدفع (الإدارة بعد التواصل) ← تفعيل الكتاب للعميل + إشعار موجه للكتاب
 */
const EbookOrderSchema = new Schema(
  {
    ebookId: { type: Schema.Types.ObjectId, ref: "Ebook", required: true, index: true },
    clientId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    /** سعر الكتاب لحظة الطلب — توثيق تاريخي حتى لو تغير سعر الكتاب لاحقاً */
    price: { type: Number, default: 0, min: 0 },
    /** pending = بانتظار مراجعة الإدارة → accepted = قبِلت الإدارة (تواصل واتساب) → paid = مؤكد ومفعّل */
    status: {
      type: String,
      enum: ["pending", "accepted", "paid"],
      default: "pending",
      index: true,
    },
    acceptedAt: { type: Date, default: null },
    paidAt: { type: Date, default: null },
  },
  { timestamps: true }
);
EbookOrderSchema.index({ ebookId: 1, clientId: 1 });
export type EbookOrderDoc = InferSchemaType<typeof EbookOrderSchema> & { _id: mongoose.Types.ObjectId };
export const EbookOrder: Model<EbookOrderDoc> =
  (mongoose.models.EbookOrder as Model<EbookOrderDoc>) ||
  mongoose.model<EbookOrderDoc>("EbookOrder", EbookOrderSchema);

/* ─────────────── تقدم قراءة الكتب الإلكترونية (★ v3.25) ───────────────
 * لكل مستخدم/كتاب: الصفحة الأخيرة (استكمال القراءة) + صفحة العلامة الحمراء
 * (علامة الحفظ التي يضعها القارئ على الصفحة التي يريد العودة إليها).
 * الزوار غير المسجلين يحفظون محلياً في المتصفح — هذا الجدول للمستخدمين المسجلين.
 */
const EbookProgressSchema = new Schema(
  {
    ebookId: { type: Schema.Types.ObjectId, ref: "Ebook", required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    /** آخر صفحة وصل إليها القارئ — تفتح عليها القراءة في المرة القادمة */
    lastPage: { type: Number, default: 1, min: 1 },
    /** صفحة العلامة الحمراء — 0 = لا علامة */
    bookmark: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);
EbookProgressSchema.index({ ebookId: 1, userId: 1 }, { unique: true });
export type EbookProgressDoc = InferSchemaType<typeof EbookProgressSchema> & { _id: mongoose.Types.ObjectId };
export const EbookProgress: Model<EbookProgressDoc> =
  (mongoose.models.EbookProgress as Model<EbookProgressDoc>) ||
  mongoose.model<EbookProgressDoc>("EbookProgress", EbookProgressSchema);

/* ─────────────── سجل الأنشطة العامة للإثبات الاجتماعي (v3.20) ───────────────
 * نبضات حقيقية تظهر في نافذة التحفيز: حجز موعد / مقعد تكوين / شراء كتاب
 * تحفظ لقطة اسم العميل (الكلمة الأولى فقط — خصوصية) وتفاصيل النشاط بخمس لغات
 * تُحتفظ بآخر 300 نبضة فقط (تنظيف مع كل كتابة)
 */
const ActivityLogSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", index: true },
    /** appointment = حجز موعد | course = مقعد تكوين | ebook = شراء كتاب */
    kind: { type: String, enum: ["appointment", "course", "ebook"], required: true },
    name: { type: String, default: "" }, // لقطة الاسم المعروض (الكلمة الأولى)
    /** تفاصيل النشاط بخمس لغات عند توفرها */
    labels: {
      ar: { type: String, default: "" },
      fr: { type: String, default: "" },
      en: { type: String, default: "" },
      tr: { type: String, default: "" },
      es: { type: String, default: "" },
    },
    /** ★ v3.24: تفاصيل إضافية آمنة للنافذة الاجتماعية (بلا أي معطيات هوية):
     *  mode: طريقة الجلسة (onsite/remote) — when: موعد الجلسة القادم أو انطلاق التكوين (YYYY-MM-DD HH:mm) */
    meta: {
      mode: { type: String, default: "" },
      when: { type: String, default: "" },
    },
  },
  { timestamps: true }
);
export type ActivityLogDoc = InferSchemaType<typeof ActivityLogSchema> & { _id: mongoose.Types.ObjectId };
export const ActivityLog: Model<ActivityLogDoc> =
  (mongoose.models.ActivityLog as Model<ActivityLogDoc>) ||
  mongoose.model<ActivityLogDoc>("ActivityLog", ActivityLogSchema);

/* إجابات العميل على أسطر الكتاب — تظهر للإدارة وللأخصائي المعالج فقط */
const EbookAnswerSchema = new Schema(
  {
    ebookId: { type: Schema.Types.ObjectId, ref: "Ebook", required: true, index: true },
    clientId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    /** { "3": "نص الإجابة على السطر رقم 3" } */
    answers: { type: Map, of: String, default: {} },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);
EbookAnswerSchema.index({ ebookId: 1, clientId: 1 }, { unique: true });
export const EbookAnswer =
  (mongoose.models.EbookAnswer as Model<InferSchemaType<typeof EbookAnswerSchema>>) ||
  mongoose.model("EbookAnswer", EbookAnswerSchema);

/* ─────────────── المقالات (v3.6.0) ───────────────
 * مقالات علمية في علم النفس والأرطفونية ينشرها الأخصائيون وإدارة المركز فقط.
 * القراءة عامة للجميع (زوار ومستخدمون) — النشر/التعديل بصلاحيات.
 * العنوان والنبذة والمتن ثلاثية اللغة: يقرأ كل زائر المقال بلغته
 * (إن فارغت الترجمة سقطت تلقائياً إلى العربية في الواجهة).
 */
const ArticleSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    titleFr: { type: String, default: "", trim: true, maxlength: 200 },
    titleEn: { type: String, default: "", trim: true, maxlength: 200 },
    summary: { type: String, default: "", trim: true, maxlength: 600 },
    summaryFr: { type: String, default: "", trim: true, maxlength: 600 },
    summaryEn: { type: String, default: "", trim: true, maxlength: 600 },
    /** متن المقال — فقرات نصية تفصل بينها أسطر فارغة */
    content: { type: String, required: true, maxlength: 30000 },
    contentFr: { type: String, default: "", maxlength: 30000 },
    contentEn: { type: String, default: "", maxlength: 30000 },
    /** مجال المقال */
    category: {
      type: String,
      enum: ["psychology", "orthophony", "general"],
      default: "general",
      index: true,
    },
    coverBase64: { type: String, default: "" },
    /** ★ v3.26: ملف PDF اختياري يُفتح بالقارئ التفاعلي داخل الموقع — بجانب النص المكتوب */
    pdfUrl: { type: String, default: "" },
    /** بطاقة الكاتب — لقطة محفوظة لحظة النشر (لا تتأثر بتغيّر الحساب لاحقاً) */
    authorId: { type: Schema.Types.ObjectId, ref: "User", index: true },
    authorName: { type: String, default: "", maxlength: 120 },
    authorRole: { type: String, default: "", enum: ["", "admin", "assistant", "specialist", "trainer"] },
    authorTitle: { type: String, default: "", maxlength: 120 },
    authorTitleFr: { type: String, default: "", maxlength: 120 },
    authorTitleEn: { type: String, default: "", maxlength: 120 },
    /** المعطّل يختفي من العرض العمومي — يبقى مرئياً للإدارة */
    active: { type: Boolean, default: true, index: true },
  },
  { timestamps: true, collection: "articles" }
);
ArticleSchema.index({ active: 1, createdAt: -1 });
export type ArticleDoc = InferSchemaType<typeof ArticleSchema> & { _id: mongoose.Types.ObjectId };
export const Article: Model<ArticleDoc> =
  (mongoose.models.Article as Model<ArticleDoc>) || mongoose.model<ArticleDoc>("Article", ArticleSchema);

/* ─────────────── صفحات المحتوى (FAQ / عن المركز / خصوصية / شروط) ─────────────── */
const PageContentSchema = new Schema(
  {
    key: { type: String, enum: ["faq", "about", "privacy", "terms"], unique: true },
    /** faq: [{q,a}] — البقية: [{title, text}] */
    items: { type: [], default: [] },
    /** النسخ المترجمة — بنفس بنية items، وإن فارغتُ استُخدمت العربية */
    itemsFr: { type: [], default: [] },
    itemsEn: { type: [], default: [] },
    itemsTr: { type: [], default: [] },
    itemsEs: { type: [], default: [] },
    updatedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);
export const PageContent =
  (mongoose.models.PageContent as Model<InferSchemaType<typeof PageContentSchema>>) ||
  mongoose.model("PageContent", PageContentSchema);

/* ─────────────── طلبات استعادة كلمة المرور ─────────────── */
const ResetRequestSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    phone: { type: String, required: true },
    status: { type: String, enum: ["pending", "done"], default: "pending", index: true },
  },
  { timestamps: true }
);
export const ResetRequest =
  (mongoose.models.ResetRequest as Model<InferSchemaType<typeof ResetRequestSchema>>) ||
  mongoose.model("ResetRequest", ResetRequestSchema);

/* ─────────────── الاقتراحات والبلاغات ─────────────── */
const FeedbackSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    name: { type: String, default: "زائر" },
    type: { type: String, enum: ["suggestion", "report"], default: "suggestion" },
    message: { type: String, required: true },
    contact: { type: String, default: "" },
    status: { type: String, enum: ["new", "read", "resolved"], default: "new", index: true },
    reply: { type: String, default: "" },
  },
  { timestamps: true }
);
export type FeedbackDoc = InferSchemaType<typeof FeedbackSchema> & { _id: mongoose.Types.ObjectId };
export const Feedback: Model<FeedbackDoc> =
  (mongoose.models.Feedback as Model<FeedbackDoc>) || mongoose.model<FeedbackDoc>("Feedback", FeedbackSchema);

/* ─────────────── الإشعارات الداخلية (ثلاثية اللغة) ───────────────
 * titles/bodies = { ar, fr, en } — الواجهة تعرض حسب لغة المستخدم
 * title/body = النص العربي (توافق قديم + احتياط)
 */
const NotificationSchema = new Schema(
  {
    /* ★ v3.29.0: userId اختياري — undefined حصراً للإشعار الجماعي المشترك (broadcast: true)
       الذي يصل لكل من يسجل عند إنشائه أو بعده؛ إشعارات الأفراد سلوكها كما هو تماماً */
    userId: { type: Schema.Types.ObjectId, ref: "User", index: true },
    /* ★ v3.29.0: إشعار جماعي مشترك يُنشئه مركز الإدارة من إعدادات المركز */
    broadcast: { type: Boolean, default: false, index: true },
    title: { type: String, required: true },
    body: { type: String, default: "" },
    titles: {
      ar: { type: String, default: "" },
      fr: { type: String, default: "" },
      en: { type: String, default: "" },
      tr: { type: String, default: "" },
      es: { type: String, default: "" },
    },
    bodies: {
      ar: { type: String, default: "" },
      fr: { type: String, default: "" },
      en: { type: String, default: "" },
      tr: { type: String, default: "" },
      es: { type: String, default: "" },
    },
    kind: { type: String, default: "general" }, // reminder_day | reminder_hour | booking | status | general
    /* ★ وجهة الإشعار: الضغط عليه ينقل المستخدم للموضع المناسب (نمط طمأنينة)
       صيغة: "view" أو "view:id" — مثال: appointments / accounts / login:client */
    link: { type: String, default: "" },
    read: { type: Boolean, default: false, index: true },
  },
  { timestamps: true }
);
export type NotificationDoc = InferSchemaType<typeof NotificationSchema> & { _id: mongoose.Types.ObjectId };
export const Notification: Model<NotificationDoc> =
  (mongoose.models.Notification as Model<NotificationDoc>) ||
  mongoose.model<NotificationDoc>("Notification", NotificationSchema);

/* ─────────────── تقييمات الأخصائيين ───────────────
 * العميل يقيّم الأخصائي بعد جلسة مكتملة (تقييم واحد لكل جلسة)
 * التقييم عام: يظهر متوسطه على بطاقات الأخصائيين
 */
const RatingSchema = new Schema(
  {
    specialistId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    clientId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    appointmentId: { type: Schema.Types.ObjectId, ref: "Appointment", default: null },
    stars: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, default: "", maxlength: 600 },
    /* ★ v3.31: رد المركز على التقييم (إدارة السمعة) — صياغة مهنية باسم المركز
     * تظهر للجميع تحت التعليق؛ تُكتب وتُحرَّر من حساب الإدارة */
    reply: { type: String, default: "", maxlength: 600 },
    replyAt: { type: Date, default: null },
    replyBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);
RatingSchema.index({ specialistId: 1, clientId: 1, appointmentId: 1 }, { unique: true });
export type RatingDoc = InferSchemaType<typeof RatingSchema> & { _id: mongoose.Types.ObjectId };
export const Rating: Model<RatingDoc> =
  (mongoose.models.Rating as Model<RatingDoc>) || mongoose.model<RatingDoc>("Rating", RatingSchema);

/* ─────────────── الملفات الطبية والنفسية للمرضى ─────────────── */
const MedicalRecordSchema = new Schema(
  {
    patientId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true, index: true },
    specialistId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    birthDate: { type: String, default: "" },
    gender: { type: String, enum: ["male", "female", ""], default: "" },
    address: { type: String, default: "" },
    guardianName: { type: String, default: "" },
    guardianPhone: { type: String, default: "" },
    medicalInfo: { type: String, default: "" },
    psychologicalInfo: { type: String, default: "" },
    symptoms: { type: String, default: "" },
    symptomsFr: { type: String, default: "" },
    symptomsEn: { type: String, default: "" },
    motive: { type: String, default: "" },
    motiveFr: { type: String, default: "" },
    motiveEn: { type: String, default: "" },
    diagnosis: { type: String, default: "" },
    diagnosisFr: { type: String, default: "" },
    diagnosisEn: { type: String, default: "" },
    diagnosisSystem: { type: String, enum: ["", "dsm5", "icd10"], default: "" },
    diagnosisCode: { type: String, default: "" },
    treatmentPlan: { type: String, default: "" },
    treatmentPlanFr: { type: String, default: "" },
    treatmentPlanEn: { type: String, default: "" },
    sessionNotes: [{ date: { type: String, default: "" }, text: { type: String, default: "" } }],
    /* ★ v3.32: ملخص الحالة — سرّي يظهر للأخصائي المعالج والإدارة والمساعد فقط
       (يُستبعد من الاستجابات للمكوّن ولغير الأخصائي المعالج على الخادم نفسه) */
    caseStatus: { type: String, enum: ["", "following", "improved", "stable", "closed"], default: "" },
    caseSummary: { type: String, default: "", maxlength: 5000 },
    caseSummaryFr: { type: String, default: "", maxlength: 5000 },
    caseSummaryEn: { type: String, default: "", maxlength: 5000 },
    caseSummaryUpdatedAt: { type: Date, default: null },
    caseSummaryUpdatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);
export type MedicalRecordDoc = InferSchemaType<typeof MedicalRecordSchema> & { _id: mongoose.Types.ObjectId };
export const MedicalRecord: Model<MedicalRecordDoc> =
  (mongoose.models.MedicalRecord as Model<MedicalRecordDoc>) ||
  mongoose.model<MedicalRecordDoc>("MedicalRecord", MedicalRecordSchema);

/* ─────────────── العبارات الترحيبية (لحظة اطمئنان — نمط طمأنينة) ───────────────
 * الإدارة تدير مكتبة العبارات بثلاث لغات من إعدادات المركز،
 * والزوار/المستخدمون ترى كل واحد منها بلغته عند ولوج الرئيسية.
 * تُبذر مرة واحدة من المكتبة المدمجة عندما يكون الجدول فارغاً.
 */
const WelcomeQuoteSchema = new Schema(
  {
    textAr: { type: String, required: true, trim: true, maxlength: 500 },
    textFr: { type: String, default: "", trim: true, maxlength: 500 },
    textEn: { type: String, default: "", trim: true, maxlength: 500 },
    /** ★ v3.10: تركي/إسباني — كل حقول الإعدادات بخمس لغات */
    textTr: { type: String, default: "", trim: true, maxlength: 500 },
    textEs: { type: String, default: "", trim: true, maxlength: 500 },
    author: { type: String, default: "", trim: true, maxlength: 120 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);
export type WelcomeQuoteDoc = InferSchemaType<typeof WelcomeQuoteSchema> & { _id: mongoose.Types.ObjectId };
export const WelcomeQuote: Model<WelcomeQuoteDoc> =
  (mongoose.models.WelcomeQuote as Model<WelcomeQuoteDoc>) ||
  mongoose.model<WelcomeQuoteDoc>("WelcomeQuote", WelcomeQuoteSchema);

/* ─────────────── سجل التدقيق (v3.8) ───────────────
 * توثيق كل عملية حساسة: من فعل ماذا ومتى ومن أي جهاز
 * يُكتب من logAudit() — ★ v3.10: يُحذف تلقائياً بعد 3 أيام (TTL index بطلب صاحب المركز)،
 * مع زر تفريغ فوري في واجهة سجل التدقيق — العرض للإدارة فقط
 */
const AuditLogSchema = new Schema(
  {
    actorId: { type: Schema.Types.ObjectId, ref: "User", default: null, index: true },
    actorName: { type: String, default: "" },
    actorRole: { type: String, default: "" },
    action: { type: String, required: true, index: true }, // auth.login | appointment.status | ...
    target: { type: String, default: "" }, // وصف الهدف: "مستخدم: اسم" / "موعد: 2025-01-01 10:00"
    targetId: { type: String, default: "" },
    meta: { type: String, default: "" }, // تفاصيل إضافية نصية
    ip: { type: String, default: "" },
    userAgent: { type: String, default: "" },
  },
  { timestamps: true, collection: "auditlogs" }
);
AuditLogSchema.index({ createdAt: -1 });
/* ★ v3.10 حذف تلقائي بعد 3 أيام — TTL index (MongoDB يفحص كل دقيقة) */
AuditLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 3 * 24 * 60 * 60 });
export const AuditLog =
  (mongoose.models.AuditLog as Model<InferSchemaType<typeof AuditLogSchema>>) ||
  mongoose.model("AuditLog", AuditLogSchema);

/* ─────────────── كوبونات الخصم (v3.8) ───────────────
 * الإدارة تنشئ كوبونات نسبة مئوية أو مبلغ ثابت مع سقف وتاريخ انتهاء
 * ويُطبّقها العميل عند الحجز فيخصم من سعر الجلسة
 */
const CouponSchema = new Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true, maxlength: 24 },
    kind: { type: String, enum: ["percent", "fixed"], default: "percent" },
    value: { type: Number, required: true, min: 1 }, // نسبة % أو مبلغ بالدينار
    description: { type: String, default: "", maxlength: 300 },
    descriptionFr: { type: String, default: "", maxlength: 300 },
    descriptionEn: { type: String, default: "", maxlength: 300 },
    maxUses: { type: Number, default: 0, min: 0 }, // 0 = بلا حد
    usedCount: { type: Number, default: 0, min: 0 },
    expiresAt: { type: Date, default: null },
    minPrice: { type: Number, default: 0, min: 0 }, // أدنى سعر جلسة لتطبيق الكوبون
    /** ★ v3.35: قصر الكوبون على جلسات أخصائي محدد — ليقدم عرضاً خاصاً لزبائنه فقط؛
     *  لا يعمل إلا إن كان هو الأخصائي المختار عند الحجز — null = عام لكل الأخصائيين */
    specialistId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    active: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
);
export type CouponDoc = InferSchemaType<typeof CouponSchema> & { _id: mongoose.Types.ObjectId };
export const Coupon: Model<CouponDoc> =
  (mongoose.models.Coupon as Model<CouponDoc>) || mongoose.model<CouponDoc>("Coupon", CouponSchema);

/* ─────────────── شهادات وقصص نجاح (v3.8) ───────────────
 * الإدارة تكتب/توافق على الشهادات — تُنشر بدون أسماء كاملة (الاسم الأول + الحرف الأول)
 * العرض عام في صفحة الشهادات، والكتابة والتحرير للإدارة فقط
 */
const TestimonialSchema = new Schema(
  {
    /** الاسم الحقيقي يبقى سرياً في الإدارة — المنشور يُحتسب تلقائياً بلا أسماء كاملة */
    authorReal: { type: String, default: "", maxlength: 120 },
    authorPublic: { type: String, default: "", maxlength: 40 }, // إن أرادت الإدارة صيغة خاصة مثل "أم ي.", وإلا يُحتسب
    text: { type: String, required: true, maxlength: 2000 },
    textFr: { type: String, default: "", maxlength: 2000 },
    textEn: { type: String, default: "", maxlength: 2000 },
    rating: { type: Number, default: 5, min: 1, max: 5 },
    /** نوع القصة: شهادة قصيرة أو قصة نجاح مفصلة */
    kind: { type: String, enum: ["testimonial", "story"], default: "testimonial" },
    approved: { type: Boolean, default: false, index: true },
    submittedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);
export type TestimonialDoc = InferSchemaType<typeof TestimonialSchema> & { _id: mongoose.Types.ObjectId };
export const Testimonial: Model<TestimonialDoc> =
  (mongoose.models.Testimonial as Model<TestimonialDoc>) ||
  mongoose.model<TestimonialDoc>("Testimonial", TestimonialSchema);

/* ─────────────── اشتراكات Web Push ─────────────── */
const PushSubSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    endpoint: { type: String, required: true, unique: true },
    p256dh: { type: String, required: true },
    auth: { type: String, required: true },
  },
  { timestamps: true }
);
export const PushSub =
  (mongoose.models.PushSub as Model<InferSchemaType<typeof PushSubSchema>>) ||
  mongoose.model("PushSub", PushSubSchema);

/* ─────────────── تسويات الأجور الشهرية (★ v3.23) ───────────────
 * مستند لكل شهر (YYYY-MM) — تسويات راتب المساعدة الثابت التي تسجلها الإدارة:
 * الراتب الأساسي للشهر + أيام الغياب + قسط الخصم اليومي.
 * مستحقات الأخصائيين تُحسب تلقائياً من الجلسات المنتهية × نسبة كل أخصائي
 * (لا تحتاج مستنداً — تُشتق حية من المواعيد في src/lib/payroll.ts)
 * الشهر بلا مستند = القيم الافتراضية (assistantSalary من الإعدادات + بلا غياب).
 */
const PayrollAdjustmentSchema = new Schema(
  {
    /** الشهر بصيغة YYYY-MM */
    month: { type: String, required: true, unique: true, index: true },
    /** الراتب الأساسي للمساعدة لهذا الشهر (دج) */
    assistantBase: { type: Number, default: 0, min: 0 },
    /** أيام غياب المساعدة عن المركز */
    absenceDays: { type: Number, default: 0, min: 0, max: 31 },
    /** قسط الخصم اليومي (دج/يوم) — الخصم = أيام الغياب × القسط */
    deductionPerDay: { type: Number, default: 0, min: 0 },
    /** ملاحظة إدارية اختيارية */
    note: { type: String, default: "", maxlength: 300 },
  },
  { timestamps: true }
);
export type PayrollAdjustmentDoc = InferSchemaType<typeof PayrollAdjustmentSchema> & { _id: mongoose.Types.ObjectId };
export const PayrollAdjustment: Model<PayrollAdjustmentDoc> =
  (mongoose.models.PayrollAdjustment as Model<PayrollAdjustmentDoc>) ||
  mongoose.model<PayrollAdjustmentDoc>("PayrollAdjustment", PayrollAdjustmentSchema);

/* ─────────────── نظام الموارد البشرية (★ v3.24) ───────────────
 * إدارة كاملة لعمال المركز: الأخصائيون، المساعد(ة)، عاملة التنظيف، الحارس وغيرهم
 * — موظفون برواتب أساسية (حتى من لا يملك حساباً في الموقع)
 * — الحضور والغياب اليومي + الإجازات
 * — الدفعات: acompte (دفعة مقدمة) / صرف الراتب / مكافأة / خصم
 * — وثائق الرواتب (ورقة راتب قابلة للطباعة لكل موظف/شهر)
 */
const HrEmployeeSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    /** الوظيفة: أخصائي | مساعد(ة) | عاملة تنظيف | حارس | أخرى */
    role: {
      type: String,
      enum: ["specialist", "assistant", "cleaner", "guard", "other"],
      default: "other",
      index: true,
    },
    /** ربط اختياري بحساب في الموقع (أخصائي بنظام الراتب أو المساعد) — يستورد الاسم والراتب تلقائياً */
    userId: { type: Schema.Types.ObjectId, ref: "User", default: null, index: true },
    /** الراتب الأساسي الشهري (دج) */
    baseSalary: { type: Number, default: 0, min: 0 },
    phone: { type: String, default: "" },
    notes: { type: String, default: "", maxlength: 500 },
    /** ★ v3.26: صورة الموظف — تُرفع اختيارياً من نموذج تعديل الموارد البشرية؛
     *  للحساب المرتبط تُحفظ مكان صورة الحساب الأصلية (photoBase64 في User) */
    photoBase64: { type: String, default: "" },
    active: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
);
HrEmployeeSchema.index({ name: 1, userId: 1 });
export type HrEmployeeDoc = InferSchemaType<typeof HrEmployeeSchema> & { _id: mongoose.Types.ObjectId };
export const HrEmployee: Model<HrEmployeeDoc> =
  (mongoose.models.HrEmployee as Model<HrEmployeeDoc>) ||
  mongoose.model<HrEmployeeDoc>("HrEmployee", HrEmployeeSchema);

/** الحضور اليومي: سجل لكل موظف/يوم — ما لا يُسجَّل يُعد حاضراً (نمط العيادات الصغيرة) */
const HrAttendanceSchema = new Schema(
  {
    employeeId: { type: Schema.Types.ObjectId, ref: "HrEmployee", required: true, index: true },
    /** التاريخ YYYY-MM-DD */
    date: { type: String, required: true },
    /** present حاضر | absent غياب | leave إجازة | holiday عطلة رسمية */
    status: { type: String, enum: ["present", "absent", "leave", "holiday"], default: "present" },
    note: { type: String, default: "", maxlength: 200 },
  },
  { timestamps: true }
);
HrAttendanceSchema.index({ employeeId: 1, date: 1 }, { unique: true, name: "uniq_emp_day" });
export type HrAttendanceDoc = InferSchemaType<typeof HrAttendanceSchema> & { _id: mongoose.Types.ObjectId };
export const HrAttendance: Model<HrAttendanceDoc> =
  (mongoose.models.HrAttendance as Model<HrAttendanceDoc>) ||
  mongoose.model<HrAttendanceDoc>("HrAttendance", HrAttendanceSchema);

/** الإجازات: فترة من/إلى بنوعها (مدفوعة/بدون أجر) */
const HrLeaveSchema = new Schema(
  {
    employeeId: { type: Schema.Types.ObjectId, ref: "HrEmployee", required: true, index: true },
    start: { type: String, required: true }, // YYYY-MM-DD
    end: { type: String, required: true }, // YYYY-MM-DD (شامل)
    /** paid مدفوعة | unpaid بدون أجر */
    type: { type: String, enum: ["paid", "unpaid"], default: "paid" },
    note: { type: String, default: "", maxlength: 200 },
  },
  { timestamps: true }
);
export type HrLeaveDoc = InferSchemaType<typeof HrLeaveSchema> & { _id: mongoose.Types.ObjectId };
export const HrLeave: Model<HrLeaveDoc> =
  (mongoose.models.HrLeave as Model<HrLeaveDoc>) ||
  mongoose.model<HrLeaveDoc>("HrLeave", HrLeaveSchema);

/** الدفعات المالية لكل موظف/شهر: دفعة مقدمة (acompte) أو صرف الراتب أو مكافأة أو خصم */
const HrPaymentSchema = new Schema(
  {
    employeeId: { type: Schema.Types.ObjectId, ref: "HrEmployee", required: true, index: true },
    /** الشهر بصيغة YYYY-MM */
    month: { type: String, required: true, index: true },
    /** acompte دفعة مقدمة | salary صرف الراتب | bonus مكافأة | deduction خصم إداري */
    type: { type: String, enum: ["acompte", "salary", "bonus", "deduction"], required: true },
    amount: { type: Number, required: true, min: 0 },
    /** تاريخ الدفع الفعلي YYYY-MM-DD */
    date: { type: String, required: true },
    note: { type: String, default: "", maxlength: 200 },
    /** من صرف الدفعة (لقطة اسم الأدمين) */
    byName: { type: String, default: "" },
  },
  { timestamps: true }
);
export type HrPaymentDoc = InferSchemaType<typeof HrPaymentSchema> & { _id: mongoose.Types.ObjectId };
export const HrPayment: Model<HrPaymentDoc> =
  (mongoose.models.HrPayment as Model<HrPaymentDoc>) ||
  mongoose.model<HrPaymentDoc>("HrPayment", HrPaymentSchema);

/* ─────────────── بوابة ترشح الأخصائيين الخارجيين (★ v3.31) ───────────────
 * الزائر/العميل يقدّم ترشحه من صفحة الأخصائيين ← يصل الإدارة إشعاراً فورياً
 * مراجعة الإدارة: اعتماد ← إنشاء حساب أخصائي «من خارج المركز» بكلمة مرور مؤقتة
 * تُعرض مرة واحدة لنسخها ومشاركتها خارج المنصة (لا بريد في النظام) — أو رفض بملاحظة داخلية
 */
const SpecialistApplicationSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    phone: { type: String, required: true, trim: true, maxlength: 20 },
    email: { type: String, default: "", trim: true, maxlength: 120 },
    /** نوع الخدمة الإكلينيكي — نفس تعداد الأخصائيين (نفسي / أرطوفوني / كلاهما) */
    specialty: {
      type: String,
      enum: ["psychological", "art_therapy", "both"],
      default: "psychological",
    },
    /** اللقب المهني المقترح (عربي) */
    title: { type: String, default: "", trim: true, maxlength: 120 },
    bio: { type: String, default: "", trim: true, maxlength: 600 },
    yearsExperience: { type: Number, default: 0, min: 0, max: 70 },
    /** لغات العمل المقترحة — العربية دائماً ضمنها */
    langs: { type: [String], default: ["ar"] },
    /** الشهادات والخبرة — نص حر يعرض على الإدارة فقط ولا يُنشر */
    credentials: { type: String, default: "", trim: true, maxlength: 1200 },
    /** ★ v3.35: الصورة الشخصية للمرشّح — تُنسخ إلى حسابه فور الاعتماد فلا تُكمل الإدارة ملفه */
    photoBase64: { type: String, default: "", maxlength: 1600000 },
    /** ★ v3.35: صور إثبات الشهادات/الخبرة (حتى 3) — تراها الإدارة فقط عند المراجعة */
    proofImages: { type: [String], default: [] },
    /** ★ v3.34: كلمة المرور يختارها المرشّح بنفسه عند التقديم — تُخزَّن مُعمّاة (bcrypt)
     *  فوراً ولا يظهر النص الصريح في أي مكان؛ عند الاعتماد يُنشأ الحساب بنفس الهاش
     *  فيدخل الأخصائي بكلمة المرور التي اختارها دون كلمات مؤقتة من الإدارة */
    passwordHash: { type: String, default: "", maxlength: 100 },
    /** pending = بانتظار المراجعة | approved = معتمد وحُدِث حسابه | rejected = مرفوض */
    status: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
      index: true,
    },
    reviewedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    reviewedByName: { type: String, default: "" },
    reviewedAt: { type: Date, default: null },
    /** ملاحظة الإدارة الداخلية (سبب الرفض مثلاً) — لا تُنشر للمرشّح */
    adminNote: { type: String, default: "", trim: true, maxlength: 400 },
    /** الحساب المُنشأ عند الاعتماد — يصلح شارة «من خارج المركز» تلقائياً */
    createdUserId: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true, collection: "specialist_applications" }
);
SpecialistApplicationSchema.index({ phone: 1, status: 1 });
export type SpecialistApplicationDoc =
  InferSchemaType<typeof SpecialistApplicationSchema> & { _id: mongoose.Types.ObjectId };
export const SpecialistApplication: Model<SpecialistApplicationDoc> =
  (mongoose.models.SpecialistApplication as Model<SpecialistApplicationDoc>) ||
  mongoose.model<SpecialistApplicationDoc>("SpecialistApplication", SpecialistApplicationSchema);

