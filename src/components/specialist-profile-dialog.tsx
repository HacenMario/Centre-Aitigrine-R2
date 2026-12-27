"use client";
/**
 * نافذة الملف الكامل للأخصائي (★ v3.31 — صفحة الأخصائي العامة المعززة)
 * كل ما يحتاجه الزائر لاتخاذ قرار الحجز من بطاقة واحدة:
 * اللقب والنبذة واللغات والتخصصات + الخدمات بأسعارها ومدتها
 * + أوقات الاستقبال الأسبوعية + آخر التقييمات مع ردود المركز
 * وأزرار: حجز مباشر من الملف + فتح كل التقييمات
 * البيانات كلها عامة أصلاً من /api/specialists و /api/ratings — لا حقل حساس هنا
 */
import { useCallback, useEffect, useState } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { FullAvatar } from "@/components/full-image";
import { StarsRow } from "@/components/ratings-dialog";
import { useApp } from "@/lib/app-context";
import {
  Star, Award, Languages, HandHeart, CalendarClock, MessageSquareQuote,
  Clock, Building2, MapPin,
} from "lucide-react";

export type ProfileService = {
  _id: string;
  title: string;
  titleFr: string;
  titleEn: string;
  icon: string;
  price: number;
  durationMin: number;
};

export type ProfileSpec = {
  _id: string;
  name: string;
  title: string;
  titleFr?: string;
  titleEn?: string;
  specialty: string;
  langs: string[];
  bio: string;
  bioFr?: string;
  bioEn?: string;
  yearsExperience: number;
  specialties: { _id: string; ar: string; fr: string; en: string }[];
  services: ProfileService[];
  photoBase64: string;
  weeklyHours: Record<string, string[]>;
  rating?: { avg: number; count: number };
};

type RatingItem = {
  _id: string;
  stars: number;
  comment: string;
  reply: string;
  replyAt: string | null;
  clientName: string;
  createdAt: string;
};

/* أسماء الأيام حسب اللغة — نفس ترتيب محرر ساعات العمل */
const DAYS_MAP: Record<string, string[]> = {
  ar: ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"],
  fr: ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"],
  en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
  tr: ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"],
  es: ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"],
};

const LANG_LABEL: Record<string, string> = {
  ar: "العربية",
  fr: "Français",
  en: "English",
};

export default function SpecialistProfileDialog({
  spec,
  open,
  onOpenChange,
  onBook,
  onAllRatings,
}: {
  spec: ProfileSpec | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onBook: (spec: ProfileSpec) => void;
  onAllRatings: (spec: ProfileSpec) => void;
}) {
  const { t, lang } = useApp();
  const [items, setItems] = useState<RatingItem[] | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!spec?._id) return;
    setLoading(true);
    try {
      const r = await fetch(`/api/ratings?specialistId=${spec._id}`, { cache: "no-store" });
      if (r.ok) {
        const j = await r.json();
        setItems(j.items || []);
      } else setItems([]);
    } catch {
      setItems([]);
    }
    setLoading(false);
  }, [spec?._id]);

  useEffect(() => {
    if (open && spec) load();
    if (!open) setItems(null);
  }, [open, load, spec]);

  if (!spec) return null;

  const DAYS = DAYS_MAP[lang] || DAYS_MAP.ar;
  const specTitle = lang === "fr" ? spec.titleFr || spec.title : lang === "en" ? spec.titleEn || spec.title : spec.title;
  const specBio = lang === "fr" ? spec.bioFr || spec.bio : lang === "en" ? spec.bioEn || spec.bio : spec.bio;
  const svcTitle = (s: ProfileService) =>
    lang === "fr" ? s.titleFr || s.title : lang === "en" ? s.titleEn || s.title : s.title;
  const specName = (s: { ar: string; fr: string; en: string }) =>
    lang === "fr" ? s.fr || s.ar : lang === "en" ? s.en || s.ar : s.ar;
  const scheduledDays = [0, 1, 2, 3, 4, 5, 6].filter((d) => (spec.weeklyHours?.[String(d)] || []).length > 0);
  const avg = spec.rating?.avg ?? 0;
  const count = spec.rating?.count || 0;
  const locale = lang === "ar" ? "ar-DZ" : lang === "fr" ? "fr-FR" : lang === "tr" ? "tr-TR" : lang === "es" ? "es-ES" : "en-GB";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-3xl sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-start">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Building2 className="h-5 w-5" />
            </span>
            {t("spf.title")}
          </DialogTitle>
          <DialogDescription className="text-start">{t("spf.sub")}</DialogDescription>
        </DialogHeader>

        {/* الترويسة — الصورة والاسم واللقب والشارات */}
        <div className="flex flex-col items-center gap-4 rounded-2xl border bg-card p-4 text-center sm:flex-row sm:text-start">
          <span className="relative h-20 w-20 shrink-0 overflow-hidden rounded-3xl bg-muted shadow-md ring-2 ring-primary/20">
            {spec.photoBase64 ? (
              <FullAvatar src={spec.photoBase64} alt={spec.name} className="h-20 w-20" rounded="rounded-3xl" imgClassName="p-1.5" />
            ) : (
              <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-primary/15 to-accent/20 text-primary text-2xl font-black">
                {spec.name.charAt(0)}
              </span>
            )}
          </span>
          <div className="min-w-0 flex-1 space-y-1.5">
            <p className="text-lg font-black leading-snug break-words">{spec.name}</p>
            {specTitle && <p className="text-[13px] font-semibold text-primary break-words">{specTitle}</p>}
            <div className="flex flex-wrap items-center justify-center gap-1.5 sm:justify-start">
              {count > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/12 px-2 py-0.5 text-[11px] font-black text-amber-700 dark:text-amber-400">
                  <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                  <span dir="ltr">{avg.toFixed(1)}</span>
                  <span className="font-normal opacity-70">({count})</span>
                </span>
              )}
              {(spec.yearsExperience || 0) > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-bold text-primary">
                  <Award className="h-3 w-3" />
                  {spec.yearsExperience}+ {t("spec.years")}
                </span>
              )}
              <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold text-muted-foreground">
                <Languages className="h-3 w-3" />
                {(spec.langs || []).map((l) => LANG_LABEL[l] || l).join(" · ")}
              </span>
            </div>
          </div>
        </div>

        {/* التخصصات المرتبطة */}
        {(spec.specialties?.length || 0) > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {spec.specialties.map((s) => (
              <Badge key={s._id} variant="outline" className="border-primary/25 bg-primary/8 font-semibold text-primary">
                <Star className="h-3 w-3" />
                {specName(s)}
              </Badge>
            ))}
          </div>
        )}

        {/* النبذة */}
        {specBio && (
          <div className="space-y-1.5">
            <p className="text-sm font-black flex items-center gap-1.5">
              <MapPin className="h-4 w-4 text-primary" />
              {t("spf.about")}
            </p>
            <p className="text-[13px] leading-relaxed text-muted-foreground whitespace-pre-line break-words">{specBio}</p>
          </div>
        )}

        {/* الخدمات والأسعار */}
        <div className="space-y-2">
          <p className="text-sm font-black flex items-center gap-1.5">
            <HandHeart className="h-4 w-4 text-primary" />
            {t("spf.services")}
          </p>
          {(spec.services || []).length > 0 ? (
            <div className="space-y-1.5">
              {spec.services.map((s) => (
                <div key={s._id} className="flex items-center gap-2.5 rounded-xl border bg-card p-2.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/8 text-lg" aria-hidden="true">
                    {s.icon || "✨"}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-bold leading-snug break-words">{svcTitle(s)}</p>
                    <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                      <Clock className="h-3 w-3" />
                      <span className="tabular-nums">{s.durationMin}</span> {t("spf.min")}
                    </p>
                  </div>
                  <Badge variant="outline" className="shrink-0 border-primary/25 bg-primary/8 font-black tabular-nums text-primary" dir="ltr">
                    {s.price} {t("common.dz")}
                  </Badge>
                </div>
              ))}
            </div>
          ) : (
            <p className="rounded-xl bg-muted/50 p-3 text-center text-xs text-muted-foreground">{t("spf.noServices")}</p>
          )}
        </div>

        {/* أوقات الاستقبال الأسبوعية */}
        <div className="space-y-2">
          <p className="text-sm font-black flex items-center gap-1.5">
            <CalendarClock className="h-4 w-4 text-primary" />
            {t("spf.availability")}
          </p>
          {scheduledDays.length > 0 ? (
            <div className="space-y-1.5">
              {scheduledDays.map((d) => (
                <div key={d} className="flex items-start gap-2 rounded-xl border bg-card p-2.5">
                  <span className="w-20 shrink-0 pt-0.5 text-[12px] font-black text-primary">{DAYS[d]}</span>
                  <span className="flex min-w-0 flex-1 flex-wrap gap-1">
                    {(spec.weeklyHours[String(d)] || []).map((tm) => (
                      <span key={tm} className="rounded-lg bg-muted px-2 py-0.5 text-[11px] font-bold tabular-nums text-foreground/80" dir="ltr">
                        {tm}
                      </span>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="rounded-xl bg-muted/50 p-3 text-center text-xs text-muted-foreground">{t("spf.noAvailability")}</p>
          )}
        </div>

        {/* آخر التقييمات مع ردود المركز */}
        <div className="space-y-2">
          <p className="text-sm font-black flex items-center gap-1.5">
            <MessageSquareQuote className="h-4 w-4 text-primary" />
            {t("spf.ratingsPreview")}
          </p>
          {loading ? (
            <div className="space-y-2">
              <Skeleton className="h-16 rounded-xl" />
              <Skeleton className="h-16 rounded-xl" />
            </div>
          ) : (items || []).length > 0 ? (
            <div className="space-y-2">
              {(items || []).slice(0, 3).map((it) => (
                <div key={it._id} className="rounded-xl border bg-card p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[13px] font-bold break-words">{it.clientName}</p>
                    <StarsRow value={it.stars} size="h-3.5 w-3.5" />
                  </div>
                  {it.comment && (
                    <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground break-words">{it.comment}</p>
                  )}
                  {/* ★ v3.31: رد المركز يظهر للجميع تحت التعليق */}
                  {it.reply && (
                    <div className="mt-2 rounded-lg border border-primary/20 bg-primary/[0.05] p-2.5">
                      <p className="text-[11px] font-black text-primary">{t("spf.replyByCenter")}</p>
                      <p className="mt-0.5 text-[12px] leading-relaxed text-foreground/85 break-words">{it.reply}</p>
                    </div>
                  )}
                  <p className="mt-1 text-[10px] text-muted-foreground/70">
                    {new Date(it.createdAt).toLocaleDateString(locale)}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <p className="rounded-xl bg-muted/50 p-3 text-center text-xs text-muted-foreground">{t("spf.noRatings")}</p>
          )}
        </div>

        {/* الإجراءات */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Button variant="outline" className="rounded-xl font-bold" onClick={() => onAllRatings(spec)}>
            <MessageSquareQuote className="h-4 w-4" />
            {t("spf.allRatings")}
          </Button>
          <Button className="rounded-xl font-bold shadow-md shadow-primary/20" onClick={() => onBook(spec)}>
            <CalendarClock className="h-4 w-4" />
            {t("spf.book")}
          </Button>
        </div>
        <p className="text-center text-[10px] text-muted-foreground/70">{t("spf.note")}</p>
      </DialogContent>
    </Dialog>
  );
}
