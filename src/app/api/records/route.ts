/**
 * الملفات الطبية والنفسية للمرضى
 * GET  → قائمة المرضى مع ملفهم (حسب الصلاحية: الأخصائي يرى مرضاه فقط)
 * GET ?patientId=xxx → ملف مريض واحد
 * PUT  → إنشاء/تحديث ملف (أخصائي مرتبط بالحالة أو إدارة)
 *
 * 🔒 السرية: الأخصائي/المكوّن يصل فقط لمرضاه (المعيَّنون لهم أو لهم مواعيد)
 * ★ v3.11: المكوّن (trainer) له نفس وصول الأخصائي — مرضاه المعيّنون له فقط
 * ★ v3.32: ملخص الحالة — يظهر ويُعدَّل للأخصائي المعالج والإدارة والمساعد حصراً
 *   (يُقتطع كلياً من استجابات المكوّن وغير المعالج — الحماية على الخادم)
 */
import { NextRequest } from "next/server";
import { ok, fail, handle } from "@/lib/api-helpers";
import { Appointment, MedicalRecord, User } from "@/lib/models";
import { requireUser, toSafeUser } from "@/lib/auth";
import { normalizeBloodType } from "@/lib/blood";

/* ★ v3.11: الأخصائي أو المكوّن — كلاهما يرى مرضاه المعيّنين فقط */
const isCareProvider = (role: string) => role === "specialist" || role === "trainer";

/* ★ v3.32: ملخص الحالة — يظهر للأخصائي المعالج والإدارة والمساعد حصراً (المكوّن مستبعد) */
const CASE_FIELDS = "caseStatus caseSummary caseSummaryFr caseSummaryEn caseSummaryUpdatedAt caseSummaryUpdatedBy";

function canSeeCaseOf(role: string, recordSpecialistId: unknown, assignedSpecialistId: unknown, meId: string): boolean {
  if (role === "admin" || role === "assistant") return true;
  if (role === "specialist")
    return String(recordSpecialistId ?? "") === meId || String(assignedSpecialistId ?? "") === meId;
  return false;
}

/** معرّفات مرضى الأخصائي: المعيَّنون له + من لهم مواعيد معه */
async function patientsOfSpecialist(specialistId: string): Promise<string[]> {
  const [assigned, appts] = await Promise.all([
    User.find({ role: "client", assignedSpecialistId: specialistId }).select("_id").lean<{ _id: unknown }[]>(),
    Appointment.find({ specialistId }).select("clientId").lean<{ clientId: unknown }[]>(),
  ]);
  const ids = new Set<string>();
  assigned.forEach((u) => ids.add(String(u._id)));
  appts.forEach((a) => ids.add(String(a.clientId)));
  return [...ids];
}

export async function GET(req: NextRequest) {
  return handle(async () => {
    const me = await requireUser(["admin", "assistant", "specialist", "trainer"]);
    const { searchParams } = new URL(req.url);
    const patientId = searchParams.get("patientId");

    /* ملف واحد */
    if (patientId) {
      const patient = await User.findById(patientId).lean();
      if (!patient || patient.role !== "client") return fail(404, "المريض غير موجود");
      if (isCareProvider(me.role)) {
        const mine = await patientsOfSpecialist(String(me._id));
        if (!mine.includes(String(patientId))) return fail(403, "هذا المريض ليس ضمن ملفاتك — وصول مرفوض");
      }
      const record = await MedicalRecord.findOne({ patientId }).lean();
      /* ★ v3.32: ملخص الحالة — يُرسل للأخصائي المعالج والإدارة والمساعد فقط،
         ويُقتطع كلياً من الاستجابة لغيرهم (المكوّن وغير المعالج) — الحماية على الخادم */
      const visible = canSeeCaseOf(me.role, (record as { specialistId?: unknown } | null)?.specialistId, (patient as { assignedSpecialistId?: unknown }).assignedSpecialistId, String(me._id));
      let caseSummary: {
        status: string; ar: string; fr: string; en: string;
        updatedAt: string | null; updatedByName: string;
      } | null = null;
      if (visible && record) {
        const rec = record as unknown as {
          caseStatus?: string; caseSummary?: string; caseSummaryFr?: string; caseSummaryEn?: string;
          caseSummaryUpdatedAt?: Date | null; caseSummaryUpdatedBy?: { _id?: unknown; name?: string } | null;
        };
        let updatedByName = "";
        const updId = rec.caseSummaryUpdatedBy;
        if (updId) {
          const u = typeof updId === "object" && updId !== null && "name" in updId
            ? (updId as { name?: string })
            : await User.findById(updId as unknown as string).select("name").lean<{ name?: string } | null>();
          if (u?.name) updatedByName = u.name;
        }
        caseSummary = {
          status: rec.caseStatus || "",
          ar: rec.caseSummary || "",
          fr: rec.caseSummaryFr || "",
          en: rec.caseSummaryEn || "",
          updatedAt: rec.caseSummaryUpdatedAt ? new Date(rec.caseSummaryUpdatedAt).toISOString() : null,
          updatedByName,
        };
      } else if (record) {
        /* اقتطاع تام لحقول الملخص من المستند المرجَع قبل إرساله */
        const r = record as Record<string, unknown>;
        CASE_FIELDS.split(" ").forEach((k) => delete r[k]);
      }
      /* v3.5: تفاصيل الأخصائي المعالج — تظهر في الوثائق المطبوعة (تقرير نفسي، شهادة متابعة…) */
      let specialist: {
        _id: string; name: string; title: string; titleFr: string; titleEn: string;
        bio: string; bioFr: string; bioEn: string; phone: string; photoBase64: string;
      } | null = null;
      const specId = (record as { specialistId?: unknown } | null)?.specialistId;
      if (specId) {
        const sp = await User.findById(specId)
          .select("name title titleFr titleEn bio bioFr bioEn phone photoBase64 role")
          .lean<{ name: string; title?: string; titleFr?: string; titleEn?: string; bio?: string; bioFr?: string; bioEn?: string; phone?: string; photoBase64?: string } | null>();
        if (sp && (sp.title || sp.name)) {
          specialist = {
            _id: String((sp as unknown as { _id: unknown })._id),
            name: sp.name,
            title: sp.title || "",
            titleFr: sp.titleFr || "",
            titleEn: sp.titleEn || "",
            bio: sp.bio || "",
            bioFr: sp.bioFr || "",
            bioEn: sp.bioEn || "",
            phone: sp.phone || "",
            photoBase64: sp.photoBase64 || "",
          };
        }
      }
      return ok({ patient: toSafeUser(patient), record: record || null, specialist, caseSummaryVisible: visible, caseSummary });
    }

    /* قائمة المرضى */
    let patientIds: string[];
    if (isCareProvider(me.role)) {
      patientIds = await patientsOfSpecialist(String(me._id));
    } else {
      const clients = await User.find({ role: "client" }).select("_id").lean<{ _id: unknown }[]>();
      patientIds = clients.map((c) => String(c._id));
    }
    if (patientIds.length === 0) return ok({ patients: [] });

    const users = await User.find({ _id: { $in: patientIds } }).lean();
    const records = await MedicalRecord.find({ patientId: { $in: patientIds } }).lean();
    const recMap = new Map(records.map((r) => [String(r.patientId), r]));

    const patients = users
      .map((u) => {
        const safe = toSafeUser(u);
        const rec = recMap.get(String(u._id));
        return {
          user: safe,
          hasRecord: !!rec,
          recordId: rec ? String((rec as { _id: unknown })._id) : null,
          diagnosis: rec?.diagnosis || "",
          birthDate: rec?.birthDate || "",
          specialistId: rec?.specialistId ? String(rec.specialistId) : "",
          updatedAt: rec?.updatedAt || null,
        };
      })
      .sort((a, b) => a.user.name.localeCompare(b.user.name, "ar"));

    return ok({ patients });
  });
}

export async function PUT(req: NextRequest) {
  return handle(async () => {
    const me = await requireUser(["admin", "assistant", "specialist", "trainer"]);
    const b = await req.json().catch(() => ({}));
    const patientId = String(b.patientId || "");
    if (!patientId) return fail(400, "حدد المريض");

    const patient = await User.findById(patientId).lean();
    if (!patient || patient.role !== "client") return fail(404, "المريض غير موجود");

    /* 🔒 الأخصائي/المكوّن: مرضاه فقط */
    if (isCareProvider(me.role)) {
      const mine = await patientsOfSpecialist(String(me._id));
      if (!mine.includes(patientId)) return fail(403, "هذا المريض ليس ضمن ملفاتك — وصول مرفوض");
    }

    /* ★ v3.32: ملخص الحالة — تعديله للإدارة والمساعد والأخصائي المعالج حصراً؛
       طلبات المكوّن تُتجاهل بأمان دون إفساد ما كتبه الفريق المعالج */
    const canEditCase = me.role === "admin" || me.role === "assistant" || me.role === "specialist";
    const caseVals = canEditCase
      ? {
          status: ["", "following", "improved", "stable", "closed"].includes(b.caseStatus)
            ? (b.caseStatus as string)
            : undefined,
          ar: b.caseSummary !== undefined ? String(b.caseSummary).slice(0, 5000) : undefined,
          fr: b.caseSummaryFr !== undefined ? String(b.caseSummaryFr).slice(0, 5000) : undefined,
          en: b.caseSummaryEn !== undefined ? String(b.caseSummaryEn).slice(0, 5000) : undefined,
        }
      : { status: undefined, ar: undefined, fr: undefined, en: undefined };

    /* ★ v3.19: زمرة الدم تُحفظ في حساب العميل (مصدر الحقيقة) — تُعدّل هنا من الملف الطلبي
       بالصلاحيات نفسها المفروضة أعلاه: الإدارة/المساعد أو الأخصائي المعالج لمرضاه فقط */
    if (b.bloodType !== undefined) {
      let bt: string | null;
      try {
        bt = normalizeBloodType(b.bloodType);
      } catch {
        return fail(400, "زمرة الدم غير صحيحة — اختر إحدى الفصائل الثماني");
      }
      await User.findByIdAndUpdate(patientId, { $set: { bloodType: bt } });
    }

    const existing = await MedicalRecord.findOne({ patientId });
    const fields = {
      specialistId:
        isCareProvider(me.role)
          ? me._id
          : b.specialistId
            ? b.specialistId
            : existing?.specialistId ?? null,
      birthDate: String(b.birthDate ?? existing?.birthDate ?? ""),
      gender: ["male", "female", ""].includes(b.gender) ? b.gender : existing?.gender ?? "",
      address: String(b.address ?? existing?.address ?? ""),
      guardianName: String(b.guardianName ?? existing?.guardianName ?? ""),
      guardianPhone: String(b.guardianPhone ?? existing?.guardianPhone ?? ""),
      medicalInfo: String(b.medicalInfo ?? existing?.medicalInfo ?? ""),
      psychologicalInfo: String(b.psychologicalInfo ?? existing?.psychologicalInfo ?? ""),
      symptoms: String(b.symptoms ?? existing?.symptoms ?? ""),
      symptomsFr: String(b.symptomsFr ?? existing?.symptomsFr ?? ""),
      symptomsEn: String(b.symptomsEn ?? existing?.symptomsEn ?? ""),
      motive: String(b.motive ?? existing?.motive ?? ""),
      motiveFr: String(b.motiveFr ?? existing?.motiveFr ?? ""),
      motiveEn: String(b.motiveEn ?? existing?.motiveEn ?? ""),
      diagnosis: String(b.diagnosis ?? existing?.diagnosis ?? ""),
      diagnosisFr: String(b.diagnosisFr ?? existing?.diagnosisFr ?? ""),
      diagnosisEn: String(b.diagnosisEn ?? existing?.diagnosisEn ?? ""),
      diagnosisSystem: ["", "dsm5", "icd10"].includes(b.diagnosisSystem)
        ? b.diagnosisSystem
        : existing?.diagnosisSystem ?? "",
      diagnosisCode: String(b.diagnosisCode ?? existing?.diagnosisCode ?? ""),
      treatmentPlan: String(b.treatmentPlan ?? existing?.treatmentPlan ?? ""),
      treatmentPlanFr: String(b.treatmentPlanFr ?? existing?.treatmentPlanFr ?? ""),
      treatmentPlanEn: String(b.treatmentPlanEn ?? existing?.treatmentPlanEn ?? ""),
      sessionNotes: Array.isArray(b.sessionNotes)
        ? b.sessionNotes
            .filter((n: { text?: string }) => n && String(n.text || "").trim())
            .map((n: { date?: string; text?: string }) => ({
              date: String(n.date || ""),
              text: String(n.text || ""),
            }))
        : existing?.sessionNotes ?? [],
      /* ★ v3.32: حقول ملخص الحالة — تُحدَّث فقط من صاحب الصلاحية وعندما تغيّر قيمتها فعلاً */
      caseStatus: caseVals.status !== undefined ? caseVals.status : existing?.caseStatus ?? "",
      caseSummary: caseVals.ar !== undefined ? caseVals.ar : existing?.caseSummary ?? "",
      caseSummaryFr: caseVals.fr !== undefined ? caseVals.fr : existing?.caseSummaryFr ?? "",
      caseSummaryEn: caseVals.en !== undefined ? caseVals.en : existing?.caseSummaryEn ?? "",
      caseSummaryUpdatedAt:
        (caseVals.status !== undefined && caseVals.status !== (existing?.caseStatus || "")) ||
        (caseVals.ar !== undefined && caseVals.ar !== (existing?.caseSummary || "")) ||
        (caseVals.fr !== undefined && caseVals.fr !== (existing?.caseSummaryFr || "")) ||
        (caseVals.en !== undefined && caseVals.en !== (existing?.caseSummaryEn || ""))
          ? new Date()
          : existing?.caseSummaryUpdatedAt ?? null,
      caseSummaryUpdatedBy:
        (caseVals.status !== undefined && caseVals.status !== (existing?.caseStatus || "")) ||
        (caseVals.ar !== undefined && caseVals.ar !== (existing?.caseSummary || "")) ||
        (caseVals.fr !== undefined && caseVals.fr !== (existing?.caseSummaryFr || "")) ||
        (caseVals.en !== undefined && caseVals.en !== (existing?.caseSummaryEn || ""))
          ? me._id
          : existing?.caseSummaryUpdatedBy ?? null,
      updatedBy: me._id,
    };

    const doc = existing
      ? await MedicalRecord.findOneAndUpdate({ patientId }, fields, { new: true })
      : await MedicalRecord.create({ patientId, ...fields, createdBy: me._id });

    return ok({ record: doc });
  });
}
