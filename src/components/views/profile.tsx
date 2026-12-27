"use client";
/** ملفي الشخصي — بياناتي + تغيير كلمة المرور + مفاتيح المرور + الإخفاء السريع (رمز كل مستخدم)
 * ★ v3.24.1: العميل يرى ويعدّل سن وجنسه من ملفه الشخصي مباشرة (اختياريان)
 * ★ v3.34: ملفي المهني الكامل للأخصائي — كل ما يخصه كما في نافذة تعديل الإدارة
 *   (الصورة/الهاتف/نوع الخدمة/سنوات الخبرة/اللقب والنبذة بثلاث لغات/اللغات/التخصصات/
 *    الخدمات التي يجيدها) بلا أي حقول تسعير (تظل بيد الإدارة) + معلومات استلام
 *    المستحقات RIP بريدي موب و CCP يملؤها بنفسه وتظهر للإدارة حصراً عند الصرف */
import { useEffect, useState } from "react";
import { useApp } from "@/lib/app-context";
import BackButton from "@/components/back-button";
import WeekHoursEditor from "@/components/week-hours-editor";
import ImageInput from "@/components/image-input";
import { TriInput, TriTextarea, triFrom, flattenTri, TRI3 } from "@/components/tri-input";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { UserRound, KeyRound, Phone, BadgeCheck, EyeOff, ShieldCheck, Trash2, Droplet, Cake, CalendarClock, Lock, Stethoscope, Wallet, Languages } from "lucide-react";
import { toast } from "sonner";
import { getQuickHideConfig, saveQuickHideConfig } from "@/lib/quick-hide";
import { ageFromBirth } from "@/lib/age";
import { setStoredUser, setToken } from "@/lib/client-api";
import { cn } from "@/lib/utils";
import type { Navigate } from "@/lib/nav";

export default function Profile({ navigate }: { navigate: Navigate }) {
  const { t, lang, me, setMe, setHidden } = useApp();
  const [name, setName] = useState(me?.name || "");
  const [oldPass, setOldPass] = useState("");
  const [newPass, setNewPass] = useState("");
  const [busy, setBusy] = useState(false);

  /* ★ v3.24.2: تاريخ ميلاد العميل وجنسه — عرض وتعديل ذاتي، والسن تُحسب لحظياً وتُحدَّث ذاتياً كل سنة */
  const [clBirth, setClBirth] = useState(me?.role === "client" ? me.birthDate || "" : "");
  const [clGender, setClGender] = useState(me?.role === "client" && me.gender ? me.gender : "none");
  const [clBusy, setClBusy] = useState(false);

  useEffect(() => {
    if (me?.role === "client") {
      setClBirth(me.birthDate || "");
      setClGender(me.gender ? me.gender : "none");
    }
  }, [me]);

  /* الإخفاء السريع — كل مستخدم يضع رمزه الخاص من إعداداته (نمط طمأنينة) */
  const [qhEnabled, setQhEnabled] = useState(false);
  const [qhPin, setQhPin] = useState("");
  const [qhPin2, setQhPin2] = useState("");
  const [qhBusy, setQhBusy] = useState(false);

  useEffect(() => {
    setQhEnabled(getQuickHideConfig().enabled);
  }, [me]);

  if (!me) {
    return (
      <div className="max-w-md mx-auto py-16 text-center space-y-4">
        <UserRound className="mx-auto h-14 w-14 text-muted-foreground/40" />
        <p className="text-muted-foreground">{t("prof.loginHint")}</p>
        <Button onClick={() => navigate("login")}>{t("common.login")}</Button>
      </div>
    );
  }

  const saveInfo = async () => {
    setBusy(true);
    const r = await fetch("/api/auth/me", {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    const j = await r.json();
    setBusy(false);
    if (r.ok) { setMe(j.user); toast.success(t("toast.profileSaved")); }
    else toast.error(t("common.error"));
  };

  const changePass = async () => {
    if (!oldPass || !newPass) { toast.error(t("err.required")); return; }
    setBusy(true);
    const r = await fetch("/api/auth/me", {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ oldPass, newPass }),
    });
    const j = await r.json();
    setBusy(false);
    if (r.ok) {
      /* ★ v3.36: الخادم يرفع tokenVersion عند تغيير كلمة المرور (إبطال كل الجلسات القديمة)
         ويعيد توكن جلسة جديد لهذا الجهاز — يُحفظ فلا يخرج المستخدم من حسابه */
      if (j.token) setToken(j.token);
      if (j.user) setStoredUser(j.user);
      toast.success(t("prof.passChanged"));
      setOldPass("");
      setNewPass("");
    } else toast.error(j.error || t("common.error"));
  };

  /* ★ v3.24.2: حفظ تاريخ الميلاد وجنس العميل من ملفه — الحقلان اختياريان والسن تُحسب تلقائياً */
  const saveClientInfo = async () => {
    setClBusy(true);
    const r = await fetch("/api/auth/me", {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ birthDate: clBirth, gender: clGender === "none" ? null : clGender }),
    });
    const j = await r.json().catch(() => ({}));
    setClBusy(false);
    if (r.ok) { setMe(j.user); toast.success(t("toast.profileSaved")); }
    else toast.error(j.error || t("common.error"));
  };

  /* ★ v3.31: إدارة ذاتية للتوفر — الأخصائي يحدّث أوقات استقباله من ملفه مباشرة
     (نفس محرر الإدارة بالنقر — الحفظ يوثَّق ويصل الإدارة إشعاراً، والحجز يتبعه فوراً) */
  const [wh, setWh] = useState<Record<string, string[]>>(me?.weeklyHours || {});
  const [whBusy, setWhBusy] = useState(false);

  useEffect(() => {
    if (me?.role === "specialist") setWh(me.weeklyHours || {});
  }, [me]);

  /* ── ★ v3.34: ملفي المهني الكامل (أخصائي) — بلا أي حقول تسعير ── */
  type ProState = {
    phone: string;
    photoBase64: string;
    specialty: string;
    yearsExperience: number;
    title: { ar: string; fr: string; en: string };
    bio: { ar: string; fr: string; en: string };
    langs: string[];
    specialties: string[];
    serviceIds: string[];
    paymentRip: string;
    paymentCcp: string;
  };
  const isSpec = me?.role === "specialist";
  /* ★ v3.35: بناء الحالة من الجلسة — مُستدعاة من التهيئة ومن كل تحديث لـ me حتى تبقى
     معلومات الاستلام (RIP/CCP) وكل بيانات الملف ظاهرة محفوظة بعد إعادة الدخول أو المزامنة */
  const proFromMe = (m: typeof me): ProState => ({
    phone: m?.role === "specialist" ? m.phone || "" : "",
    photoBase64: m?.role === "specialist" ? m.photoBase64 || "" : "",
    specialty: m?.role === "specialist" ? String(m.specialty || "psychological") : "psychological",
    yearsExperience: m?.role === "specialist" ? m.yearsExperience ?? 0 : 0,
    title: triFrom(m as unknown as Record<string, unknown>, "title"),
    bio: triFrom(m as unknown as Record<string, unknown>, "bio"),
    langs: m?.role === "specialist" ? m?.langs || ["ar"] : ["ar"],
    specialties: m?.role === "specialist" ? (m?.specialties || []).map(String) : [],
    serviceIds: m?.role === "specialist" ? (m?.serviceIds || []).map(String) : [],
    paymentRip: m?.role === "specialist" ? String((m as unknown as { paymentRip?: string })?.paymentRip || "") : "",
    paymentCcp: m?.role === "specialist" ? String((m as unknown as { paymentCcp?: string })?.paymentCcp || "") : "",
  });
  const [pro, setPro] = useState<ProState>(() => proFromMe(me));
  /* ★ v3.35: مزامنة فورية مع الجلسة — /api/auth/me يصل محدثاً بعد الإقلاع (بها RIP/CCP
     المخزنة) فتظهر القيم المحفوظة؛ ما كتبه الأخصائي قبل الحفظ لا يُفقد (proDirty) */
  const [proDirty, setProDirty] = useState(false);
  useEffect(() => {
    if (me?.role === "specialist" && !proDirty) setPro(proFromMe(me));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);
  const [proBusy, setProBusy] = useState(false);
  /* التخصصات المرجعية + خدمات المركز (للاختيار — الأسعار معروضة للقراءة فقط) */
  type SpecChip = { _id: string; name: string; builtin?: boolean };
  type SvcChip = { _id: string; name: string; icon: string; price: number };
  const [specChips, setSpecChips] = useState<SpecChip[]>([]);
  const [svcChips, setSvcChips] = useState<SvcChip[]>([]);

  useEffect(() => {
    if (!isSpec) return;
    (async () => {
      try {
        const [sr, vr] = await Promise.all([
          fetch("/api/specialties", { cache: "no-store" }),
          fetch("/api/services", { cache: "no-store" }),
        ]);
        const sj = await sr.json().catch(() => ({}));
        const vj = await vr.json().catch(() => ({}));
        /* ★ v3.35: إصلاح الأسماء غير المفهومة — واجهة API تعيد حقول مسطحة ar/fr/en/tr/es
           (لا كائن name) — كانت الشارات تعرض معرفات Mongo الخام بدل اسم التخصص */
        setSpecChips(
          (sj.specialties || []).map((s: { _id: string; ar?: string; fr?: string; en?: string; builtin?: boolean }) => ({
            _id: s._id,
            name: (lang === "fr" ? s.fr : lang === "en" ? s.en : "") || s.ar || s._id,
            builtin: s.builtin,
          }))
        );
        setSvcChips(
          (vj.services || []).map((s: { _id: string; title: string; icon?: string; price?: number }) => ({
            _id: s._id,
            name: s.title,
            icon: s.icon || "✨",
            price: Number(s.price) || 0,
          }))
        );
      } catch {}
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSpec, lang]);

  const updPro = (patch: Partial<ProState>) => { setProDirty(true); setPro((p) => ({ ...p, ...patch })); };
  const toggleProLang = (k: string) => {
    const next = pro.langs.includes(k) ? pro.langs.filter((x) => x !== k) : [...pro.langs, k];
    updPro({ langs: next.length ? next : ["ar"] });
  };
  const toggleChip = (field: "specialties" | "serviceIds", id: string) => {
    const arr = pro[field];
    updPro({ [field]: arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id] } as Partial<ProState>);
  };

  const savePro = async () => {
    setProBusy(true);
    try {
      const r = await fetch("/api/auth/me", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: pro.phone,
          photoBase64: pro.photoBase64,
          specialty: pro.specialty,
          yearsExperience: Number(pro.yearsExperience) || 0,
          ...flattenTri("title", pro.title),
          ...flattenTri("bio", pro.bio),
          langs: pro.langs,
          specialties: pro.specialties,
          serviceIds: pro.serviceIds,
          paymentRip: pro.paymentRip,
          paymentCcp: pro.paymentCcp,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok) { setMe(j.user); setProDirty(false); setPro(proFromMe(j.user)); toast.success(t("toast.profileSaved")); }
      else toast.error(j.error || t("common.error"), { duration: 9000 });
    } catch {
      toast.error(t("err.conn"));
    }
    setProBusy(false);
  };

  const saveSchedule = async () => {
    setWhBusy(true);
    try {
      const r = await fetch("/api/availability", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ weeklyHours: wh }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok) {
        setMe(j.user);
        toast.success(t("prof.scheduleSaved"));
      } else toast.error(j.error || t("common.error"));
    } catch {
      toast.error(t("err.conn"));
    }
    setWhBusy(false);
  };

  /* حفظ رمز الإخفاء السريع لهذا المستخدم على هذا الجهاز */
  const saveQhPin = async () => {
    if (!/^\d{4,8}$/.test(qhPin)) { toast.error(t("qh.pinInvalid")); return; }
    if (qhPin !== qhPin2) { toast.error(t("qh.pinMismatch")); return; }
    setQhBusy(true);
    try {
      await saveQuickHideConfig(true, qhPin);
      setQhEnabled(true);
      setQhPin("");
      setQhPin2("");
      toast.success(t("qh.setupDone"));
    } catch {
      toast.error(t("qh.pinInvalid"));
    }
    setQhBusy(false);
  };

  const disableQh = async () => {
    setQhBusy(true);
    await saveQuickHideConfig(false);
    setQhEnabled(false);
    setQhBusy(false);
    toast.success(t("qh.disabledDone"));
  };

  /* اختبار الرمز فوراً */
  const testQh = async () => {
    const cfg = getQuickHideConfig();
    if (!cfg.enabled) return;
    setHidden(true);
  };

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="flex items-center gap-2">
        <BackButton onBack={() => navigate("home")} />
        <h1 className="text-xl sm:text-2xl font-black">{t("prof.title")}</h1>
      </div>

      <Card className="rounded-3xl">
        <CardContent className="p-6 space-y-5">
          <div className="flex items-center gap-4">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-primary text-primary-foreground text-2xl font-black overflow-hidden">
              {me.photoBase64 ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img src={me.photoBase64} alt={me.name} className="h-full w-full object-cover" />
              ) : me.name.charAt(0)}
            </span>
            <div className="min-w-0 space-y-1">
              <p className="font-black text-lg break-words">{me.name}</p>
              <div className="flex items-center gap-2 flex-wrap">
                <Badge variant="outline" className="border-primary/30 text-primary">{t(`roles.${me.role}`)}</Badge>
                {/* ★ v3.19: زمرة الدم — عرض فقط في ملفي (التعديل من الإدارة/المساعد/الأخصائي المعالج) */}
                {me.role === "client" && me.bloodType && (
                  <Badge variant="outline" className="border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-400 gap-1">
                    <Droplet className="h-3 w-3" aria-hidden="true" />
                    <span dir="ltr" className="font-bold tabular-nums">{me.bloodType}</span>
                  </Badge>
                )}
                {/* ★ v3.24.1: سن وجنس العميل — شارتا عرض في رأس الملف */}
                {me.role === "client" && me.age != null && (
                  <Badge variant="outline" className="border-primary/30 bg-primary/5 text-primary gap-1">
                    <Cake className="h-3 w-3" aria-hidden="true" />
                    <span className="font-bold tabular-nums">{me.age}</span>
                  </Badge>
                )}
                {me.role === "client" && (me.gender === "male" || me.gender === "female") && (
                  <Badge variant="outline" className="border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-400 gap-1">
                    <UserRound className="h-3 w-3" aria-hidden="true" />
                    <span className="font-bold">{t(me.gender === "male" ? "client.male" : "client.female")}</span>
                  </Badge>
                )}
                <span className="text-sm text-muted-foreground flex items-center gap-1" dir="ltr">
                  <Phone className="h-3.5 w-3.5" /> {me.phone}
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-2 border-t pt-4">
            <Label className="flex items-center gap-2"><BadgeCheck className="h-4 w-4 text-primary" /> {t("prof.myInfo")}</Label>
            <div className="flex flex-col sm:flex-row gap-2">
              <Input value={name} onChange={(e) => setName(e.target.value)} className="h-11" />
              <Button onClick={saveInfo} disabled={busy} className="h-11 sm:w-32">{t("common.save")}</Button>
            </div>
          </div>

          {/* ★ v3.31: أوقات استقبالي — إدارة ذاتية للتوفر للأخصائي (تُقفل من الإدارة عند الحاجة) */}
          {me.role === "specialist" && (
            <div className="space-y-3 border-t pt-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <Label className="flex items-center gap-2">
                  <CalendarClock className="h-4 w-4 text-primary" />
                  {t("prof.scheduleTitle")}
                </Label>
                <Badge variant={me.allowSelfSchedule !== false ? "default" : "secondary"} className="gap-1 text-[10px]">
                  {me.allowSelfSchedule !== false ? (
                    <>
                      <BadgeCheck className="h-3 w-3" />
                      {t("prof.selfManaged")}
                    </>
                  ) : (
                    <>
                      <Lock className="h-3 w-3" />
                      {t("prof.adminManaged")}
                    </>
                  )}
                </Badge>
              </div>
              <p className="text-[12.5px] leading-relaxed text-muted-foreground">{t("prof.scheduleHint")}</p>
              {me.allowSelfSchedule === false ? (
                <p className="rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-3 text-center text-xs leading-relaxed text-amber-800 dark:text-amber-300">
                  {t("prof.scheduleLocked")}
                </p>
              ) : (
                <>
                  <WeekHoursEditor value={wh} onChange={setWh} />
                  <Button onClick={saveSchedule} disabled={whBusy} className="h-11 sm:w-40">
                    {whBusy ? t("common.saving") : t("prof.scheduleSave")}
                  </Button>
                </>
              )}
            </div>
          )}

          {/* ── ★ v3.34: ملفي المهني الكامل — كل ما يخص الأخصائي بلا أي تسعير ── */}
          {me.role === "specialist" && (
            <div className="space-y-4 border-t pt-4">
              <div className="flex items-center gap-2 flex-wrap">
                <Label className="flex items-center gap-2">
                  <Stethoscope className="h-4 w-4 text-primary" />
                  {t("prof.proSection")}
                </Label>
                <Badge variant="outline" className="gap-1 border-emerald-500/25 bg-emerald-500/10 text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                  <BadgeCheck className="h-3 w-3" />
                  {t("prof.proFullAccess")}
                </Badge>
              </div>
              <p className="text-[12.5px] leading-relaxed text-muted-foreground">{t("prof.proNote")}</p>

              {/* الصورة الشخصية */}
              <div className="space-y-2">
                <Label className="text-xs">{t("common.uploadImage")}</Label>
                <ImageInput
                  value={pro.photoBase64}
                  onChange={(v) => updPro({ photoBase64: v })}
                  label={t("common.uploadImage")}
                  maxWidth={400}
                />
              </div>

              {/* الهاتف + نوع الخدمة + سنوات الخبرة */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className="text-xs">{t("common.phone")}</Label>
                  <Input
                    type="tel" dir="ltr" inputMode="tel" maxLength={20}
                    value={pro.phone}
                    onChange={(e) => updPro({ phone: e.target.value })}
                    className="h-11 text-start"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">{t("acc.specialty")}</Label>
                  <Select value={pro.specialty} onValueChange={(v) => updPro({ specialty: v })}>
                    <SelectTrigger className="h-11" aria-label={t("acc.specialty")}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="psychological">{t("acc.psycho")}</SelectItem>
                      <SelectItem value="art_therapy">{t("acc.art")}</SelectItem>
                      <SelectItem value="both">{t("acc.both")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">{t("acc.years")}</Label>
                  <Input
                    type="number" min={0} max={70}
                    value={pro.yearsExperience}
                    onChange={(e) => updPro({ yearsExperience: Math.max(0, Math.min(70, Number(e.target.value) || 0)) })}
                    className="h-11 tabular-nums"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs flex items-center gap-1.5"><Languages className="h-3.5 w-3.5" /> {t("acc.langs")}</Label>
                  <div className="flex flex-wrap gap-x-4 gap-y-2 pt-1.5">
                    {[
                      { k: "ar", label: "العربية" },
                      { k: "fr", label: "Français" },
                      { k: "en", label: "English" },
                    ].map((l) => (
                      <label key={l.k} className="flex cursor-pointer items-center gap-2 text-sm">
                        <Checkbox checked={pro.langs.includes(l.k)} onCheckedChange={() => toggleProLang(l.k)} />
                        {l.label}
                      </label>
                    ))}
                  </div>
                </div>
              </div>

              {/* اللقب المهني والنبذة — ثلاثي اللغة كما في نافذة الإدارة */}
              <TriInput langs={TRI3} label={t("acc.title")} value={pro.title} onChange={(v) => updPro({ title: v })} />
              <TriTextarea langs={TRI3} label={t("acc.bio")} value={pro.bio} onChange={(v) => updPro({ bio: v })} rows={3} />

              {/* التخصصات المرتبطة */}
              {specChips.length > 0 && (
                <div className="space-y-2">
                  <Label className="text-xs">{t("acc.linkSpecialties")}</Label>
                  <div className="flex flex-wrap gap-2 rounded-xl border bg-card/40 p-3">
                    {specChips.map((sp) => {
                      const checked = pro.specialties.includes(sp._id);
                      return (
                        <label
                          key={sp._id}
                          className={cn(
                            "flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition-all",
                            checked
                              ? "border-primary/40 bg-primary/10 text-primary shadow-sm"
                              : "bg-background text-muted-foreground hover:border-primary/25 hover:text-foreground"
                          )}
                        >
                          <Checkbox checked={checked} onCheckedChange={() => toggleChip("specialties", sp._id)} />
                          <span className="break-words">{sp.name}</span>
                          {sp.builtin && <span className="text-[9px] opacity-60" title={t("acc.builtinStar")}>★</span>}
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* الخدمات التي يجيدها — الأسعار معروضة للقراءة فقط وتظل بيد الإدارة */}
              {svcChips.length > 0 && (
                <div className="space-y-2">
                  <Label className="text-xs">{t("acc.linkServices")}</Label>
                  <div className="flex flex-wrap gap-2 rounded-xl border bg-card/40 p-3">
                    {svcChips.map((sv) => {
                      const checked = pro.serviceIds.includes(sv._id);
                      return (
                        <label
                          key={sv._id}
                          className={cn(
                            "flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition-all",
                            checked
                              ? "border-primary/40 bg-primary/10 text-primary shadow-sm"
                              : "bg-background text-muted-foreground hover:border-primary/25 hover:text-foreground"
                          )}
                        >
                          <Checkbox checked={checked} onCheckedChange={() => toggleChip("serviceIds", sv._id)} />
                          <span aria-hidden="true">{sv.icon}</span>
                          <span className="break-words">{sv.name}</span>
                          <span dir="ltr" className="tabular-nums text-[10px] font-semibold opacity-70">{sv.price} DZD</span>
                        </label>
                      );
                    })}
                  </div>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">{t("prof.proPricesFixed")}</p>
                </div>
              )}

              {/* معلومات استلام المستحقات — تظهر للإدارة حصراً عند الصرف الشهري */}
              <div className="space-y-3 rounded-xl border border-primary/15 bg-primary/[0.04] p-3.5">
                <Label className="flex items-center gap-1.5">
                  <Wallet className="h-4 w-4 text-primary" />
                  {t("prof.paymentTitle")}
                </Label>
                <p className="text-[11.5px] leading-relaxed text-muted-foreground">{t("prof.paymentNote")}</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label className="text-xs">{t("acc.paymentRip")}</Label>
                    <Input
                      dir="ltr" inputMode="numeric" maxLength={24}
                      value={pro.paymentRip}
                      onChange={(e) => updPro({ paymentRip: e.target.value })}
                      placeholder="00234567890123456789"
                      className="h-11 text-start tabular-nums"
                    />
                    <p className="text-[10.5px] leading-relaxed text-muted-foreground">{t("prof.paymentRipHint")}</p>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">{t("acc.paymentCcp")}</Label>
                    <Input
                      dir="ltr" maxLength={16}
                      value={pro.paymentCcp}
                      onChange={(e) => updPro({ paymentCcp: e.target.value })}
                      placeholder="0012345678/34"
                      className="h-11 text-start tabular-nums"
                    />
                    <p className="text-[10.5px] leading-relaxed text-muted-foreground">{t("prof.paymentCcpHint")}</p>
                  </div>
                </div>
              </div>

              <Button onClick={savePro} disabled={proBusy} className="h-11 sm:w-44">
                {proBusy ? t("common.saving") : t("prof.proSave")}
              </Button>
            </div>
          )}

          {/* ★ v3.24.2: تاريخ ميلاد العميل وجنسه — ربط الملف الشخصي ببيانات المريض (اختياريان)، والسن تُحسب وتُحدَّث ذاتياً كل سنة */}
          {me.role === "client" && (
            <div className="space-y-3 border-t pt-4">
              <Label className="flex items-center gap-2"><Cake className="h-4 w-4 text-primary" /> {t("prof.clientInfo")}</Label>
              <p className="text-[12.5px] leading-relaxed text-muted-foreground">{t("client.ageGenderNote")}</p>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className="text-xs">{t("client.birthDate")}</Label>
                  <Input type="date" value={clBirth}
                    min={`${new Date().getFullYear() - 120}-01-01`}
                    max={new Date().toISOString().slice(0, 10)}
                    onChange={(e) => setClBirth(e.target.value)} className="h-11 tabular-nums" autoComplete="bday" />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">{t("client.gender")}</Label>
                  <Select value={clGender} onValueChange={setClGender}>
                    <SelectTrigger className="h-11" aria-label={t("client.gender")}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">{t("client.genderSelect")}</SelectItem>
                      <SelectItem value="male">{t("client.male")}</SelectItem>
                      <SelectItem value="female">{t("client.female")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {ageFromBirth(clBirth) !== null && (
                <Badge variant="outline" className="border-primary/30 bg-primary/5 text-primary gap-1.5">
                  <Cake className="h-3 w-3" aria-hidden="true" />
                  <span className="font-bold">{t("client.ageComputed")}: {ageFromBirth(clBirth)} {t("client.yearsUnit")}</span>
                  <span className="text-muted-foreground"> — {t("client.ageAuto")}</span>
                </Badge>
              )}
              <Button onClick={saveClientInfo} disabled={clBusy} variant="outline" className="h-11">{t("common.save")}</Button>
            </div>
          )}

          <div className="space-y-3 border-t pt-4">
            <Label className="flex items-center gap-2"><KeyRound className="h-4 w-4 text-primary" /> {t("prof.changePass")}</Label>
            <div className="grid sm:grid-cols-2 gap-2">
              <Input type="password" value={oldPass} onChange={(e) => setOldPass(e.target.value)} placeholder={t("prof.oldPass")} className="h-11" />
              <Input type="password" value={newPass} onChange={(e) => setNewPass(e.target.value)} placeholder={t("prof.newPass")} className="h-11" />
            </div>
            <Button onClick={changePass} disabled={busy} variant="outline" className="h-11">{t("common.confirm")}</Button>
          </div>

          {/* الإخفاء السريع — كل مستخدم يدخل ويحفظ رمزه الخاص من هنا */}
          <div className="space-y-3 border-t pt-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <Label className="flex items-center gap-2"><EyeOff className="h-4 w-4 text-primary" /> {t("qh.settingsTitle")}</Label>
              <Badge variant={qhEnabled ? "default" : "secondary"} className="gap-1 text-[10px]">
                <ShieldCheck className="h-3 w-3" />
                {qhEnabled ? t("qh.on") : t("qh.off")}
              </Badge>
            </div>
            <p className="text-[13px] leading-relaxed text-muted-foreground">{t("qh.settingsNote")}</p>
            {qhEnabled ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" onClick={() => void testQh()} className="h-10 gap-1.5">
                  <EyeOff className="h-4 w-4" /> {t("qh.testNow")}
                </Button>
                <Button type="button" variant="outline" onClick={() => void disableQh()} disabled={qhBusy}
                  className="h-10 gap-1.5 text-destructive hover:text-destructive">
                  <Trash2 className="h-4 w-4" /> {t("qh.disable")}
                </Button>
              </div>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                <Input
                  type="password" inputMode="numeric" autoComplete="off" dir="ltr" maxLength={8}
                  value={qhPin} onChange={(e) => setQhPin(e.target.value.replace(/\D/g, ""))}
                  placeholder={t("qh.pin")} className="h-11 text-center tracking-[0.3em] font-bold"
                />
                <Input
                  type="password" inputMode="numeric" autoComplete="off" dir="ltr" maxLength={8}
                  value={qhPin2} onChange={(e) => setQhPin2(e.target.value.replace(/\D/g, ""))}
                  placeholder={t("qh.pinConfirm")} className="h-11 text-center tracking-[0.3em] font-bold"
                />
                <Button onClick={saveQhPin} disabled={qhBusy} className="h-11 sm:col-span-2">{t("common.save")}</Button>
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
