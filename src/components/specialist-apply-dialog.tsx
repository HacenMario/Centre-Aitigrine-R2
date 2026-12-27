"use client";
/**
 * نافذة الترشح للأخصائيين الخارجيين (★ v3.31 — محدثة v3.34)
 * تُفتح من صفحة الأخصائيين للزوار والعملاء:
 * الاسم والهاتف والبريد الاختياري + نوع الخدمة + سنوات الخبرة + اللقب + اللغات
 * + كلمة المرور التي يختارها المرشّح لحسابه (تُعمّى فوراً — الإدارة لا تراها أبداً)
 * + الشهادات والخبرة (للإدارة حصراً) + نبذة — يصل الطلب للإدارة إشعاراً فورياً
 * الاعتماد ينشئ حساب «أخصائي من خارج المركز» بنسبة الأجر التي تحددها الإدارة
 * وكلمة المرور التي اختارها المرشّح — يدخل بها فور الاعتماد بلا كلمات مؤقتة
 */
import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import ImageInput from "@/components/image-input";
import { useApp } from "@/lib/app-context";
import { UserPlus, ShieldCheck, Send, KeyRound, Plus, X, Image as ImageIcon } from "lucide-react";
import { toast } from "sonner";

const SPECIALTIES = ["psychological", "art_therapy", "both"] as const;

export default function SpecialistApplyDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const { t } = useApp();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [specialty, setSpecialty] = useState<string>("psychological");
  const [years, setYears] = useState("0");
  const [title, setTitle] = useState("");
  const [langs, setLangs] = useState<string[]>(["ar"]);
  /* ★ v3.35: ملف ترشح مكتمل — صورة شخصية (تنسخ لحسابه فور الاعتماد) وصور إثبات
     الشهادة/الخبرة (حتى 3 — تراها الإدارة فقط) فلا تُكمل الإدارة شيئاً في الحساب */
  const [photo, setPhoto] = useState("");
  const [proofs, setProofs] = useState<string[]>([]);
  const [pass, setPass] = useState("");
  const [pass2, setPass2] = useState("");
  const [credentials, setCredentials] = useState("");
  const [bio, setBio] = useState("");
  const [busy, setBusy] = useState(false);

  const toggleLang = (l: string) => {
    const next = langs.includes(l) ? langs.filter((x) => x !== l) : [...langs, l];
    setLangs(next.length ? next : ["ar"]);
  };
  const addProof = (img: string) => {
    if (!img) return;
    setProofs((p) => (p.length >= 3 ? p : [...p, img]));
  };
  const removeProof = (i: number) => setProofs((p) => p.filter((_, idx) => idx !== i));

  const submit = async () => {
    if (name.trim().length < 2 || phone.trim().length < 9 || credentials.trim().length < 10) {
      toast.error(t("apl.errRequired"));
      return;
    }
    if (!photo) {
      toast.error(t("apl.errPhoto"));
      return;
    }
    if (!proofs.length) {
      toast.error(t("apl.errProof"));
      return;
    }
    if (pass.length < 6) {
      toast.error(t("apl.errPassword"));
      return;
    }
    if (pass !== pass2) {
      toast.error(t("apl.errPasswordMismatch"));
      return;
    }
    setBusy(true);
    try {
      const r = await fetch("/api/specialist-applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name, phone, email, specialty,
          yearsExperience: Number(years) || 0,
          title, langs, credentials, bio,
          photoBase64: photo,
          proofImages: proofs,
          password: pass,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok) {
        toast.success(t("apl.success"), { duration: 9000 });
        /* تصفير النموذج بعد الإرسال */
        setName(""); setPhone(""); setEmail(""); setSpecialty("psychological");
        setYears("0"); setTitle(""); setLangs(["ar"]); setCredentials(""); setBio("");
        setPhoto(""); setProofs([]);
        setPass(""); setPass2("");
        onOpenChange(false);
      } else {
        toast.error(j.error || t("common.error"), { duration: 9000 });
      }
    } catch {
      toast.error(t("err.conn"));
    }
    setBusy(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-3xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-start">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <UserPlus className="h-5 w-5" />
            </span>
            {t("apl.title")}
          </DialogTitle>
          <DialogDescription className="text-start">{t("apl.sub")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>{t("common.name")} *</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} className="h-11" />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>{t("common.phone")} *</Label>
              <Input type="tel" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={20} className="h-11 text-start" />
            </div>
            <div className="space-y-1.5">
              <Label>{t("apl.email")}</Label>
              <Input type="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={120} className="h-11 text-start" />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>{t("acc.specialty")}</Label>
              <Select value={specialty} onValueChange={setSpecialty}>
                <SelectTrigger className="h-11" aria-label={t("acc.specialty")}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {SPECIALTIES.map((s) => (
                    <SelectItem key={s} value={s}>{t(`specialty.${s}`)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>{t("acc.years")}</Label>
              <Input type="number" min={0} max={70} value={years} onChange={(e) => setYears(e.target.value)} className="h-11 tabular-nums" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>{t("acc.title")}</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} className="h-11" />
          </div>
          <div className="space-y-1.5">
            <Label>{t("acc.langs")}</Label>
            <div className="flex flex-wrap gap-4 pt-1">
              {[
                { k: "ar", label: "العربية" },
                { k: "fr", label: "Français" },
                { k: "en", label: "English" },
              ].map((l) => (
                <label key={l.k} className="flex items-center gap-2 text-sm cursor-pointer">
                  <Checkbox checked={langs.includes(l.k)} onCheckedChange={() => toggleLang(l.k)} />
                  {l.label}
                </label>
              ))}
            </div>
          </div>
          {/* ★ v3.35: الصورة الشخصية — إلزامية وتنسخ إلى حسابه فور الاعتماد */}
          <div className="space-y-1.5">
            <Label>{t("apl.photo")} *</Label>
            <ImageInput
              value={photo}
              onChange={setPhoto}
              label={t("apl.photo")}
              maxWidth={500}
            />
            <p className="text-[11px] leading-relaxed text-muted-foreground">{t("apl.photoHint")}</p>
          </div>
          {/* ★ v3.35: صور إثبات الشهادة/الخبرة — صورة واحدة على الأقل (حتى 3) للإدارة فقط */}
          <div className="space-y-2">
            <Label className="flex items-center gap-1.5">
              <ImageIcon className="h-3.5 w-3.5 text-primary" />
              {t("apl.proofTitle")} *
            </Label>
            {proofs.map((img, i) => (
              <div key={i} className="flex items-center gap-2 rounded-xl border bg-card/50 p-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={img} alt={`${t("apl.proofTitle")} ${i + 1}`} className="h-14 w-14 shrink-0 rounded-lg border object-cover" />
                <p className="min-w-0 flex-1 text-xs text-muted-foreground break-words">
                  {t("apl.proofItem")} {i + 1}
                </p>
                <Button
                  type="button" size="icon" variant="ghost"
                  className="h-8 w-8 shrink-0 text-destructive hover:text-destructive"
                  onClick={() => removeProof(i)}
                  aria-label={t("common.delete")}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ))}
            {proofs.length < 3 && (
              <ImageInput value="" onChange={addProof} label={proofs.length ? t("apl.proofAdd") : t("apl.proofUpload")} maxWidth={900} />
            )}
            <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 mt-0.5 text-primary" />
              {t("apl.proofHint")}
            </p>
          </div>
          {/* ★ v3.34: كلمة المرور يختارها المرشّح — تُعمّى فوراً ولا تراها الإدارة أبداً */}
          <div className="space-y-1.5 rounded-xl border border-primary/20 bg-primary/[0.04] p-3">
            <Label className="flex items-center gap-1.5">
              <KeyRound className="h-3.5 w-3.5 text-primary" />
              {t("apl.passwordTitle")} *
            </Label>
            <div className="grid gap-2 sm:grid-cols-2">
              <Input
                type="password" autoComplete="new-password" maxLength={64}
                value={pass} onChange={(e) => setPass(e.target.value)}
                placeholder={t("apl.password")}
                className="h-11"
              />
              <Input
                type="password" autoComplete="new-password" maxLength={64}
                value={pass2} onChange={(e) => setPass2(e.target.value)}
                placeholder={t("apl.passwordConfirm")}
                className="h-11"
              />
            </div>
            <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 mt-0.5 text-primary" />
              {t("apl.passwordNote")}
            </p>
          </div>
          <div className="space-y-1.5">
            <Label>{t("apl.credentials")} *</Label>
            <Textarea value={credentials} onChange={(e) => setCredentials(e.target.value)} rows={3} maxLength={1200} placeholder={t("apl.credentialsPh")} />
            <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 mt-0.5 text-primary" />
              {t("apl.credentialsNote")}
            </p>
          </div>
          <div className="space-y-1.5">
            <Label>{t("acc.bio")}</Label>
            <Textarea value={bio} onChange={(e) => setBio(e.target.value)} rows={2} maxLength={600} />
          </div>
          <Button onClick={submit} disabled={busy} className="h-12 w-full rounded-xl text-base gap-2">
            <Send className="h-4.5 w-4.5" />
            {busy ? t("common.saving") : t("apl.submit")}
          </Button>
          <p className="text-center text-[11px] leading-relaxed text-muted-foreground">{t("apl.note")}</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
