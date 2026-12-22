"use client";
/** ملفي الشخصي — بياناتي + تغيير كلمة المرور + مفاتيح المرور + الإخفاء السريع (رمز كل مستخدم)
 * ★ v3.24.1: العميل يرى ويعدّل سن وجنسه من ملفه الشخصي مباشرة (اختياريان) */
import { useEffect, useState } from "react";
import { useApp } from "@/lib/app-context";
import BackButton from "@/components/back-button";
import WeekHoursEditor from "@/components/week-hours-editor";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { UserRound, KeyRound, Phone, BadgeCheck, EyeOff, ShieldCheck, Trash2, Droplet, Cake, CalendarClock, Lock } from "lucide-react";
import { toast } from "sonner";
import { getQuickHideConfig, saveQuickHideConfig } from "@/lib/quick-hide";
import { ageFromBirth } from "@/lib/age";
import type { Navigate } from "@/lib/nav";

export default function Profile({ navigate }: { navigate: Navigate }) {
  const { t, me, setMe, setHidden } = useApp();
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
    if (r.ok) { toast.success(t("prof.passChanged")); setOldPass(""); setNewPass(""); }
    else toast.error(j.error || t("common.error"));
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
