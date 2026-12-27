"use client";
/**
 * طلبات الأخصائيين (★ v3.31 — محدثة v3.34) — بوابة ترشح الأخصائيين الخارجيين
 * الطلبات تصل من صفحة الأخصائيين العامة — المرشّح يختار كلمة مروره بنفسه (مُعمّاة،
 * لا تراها الإدارة أبداً) — الإدارة تراجع كل طلب:
 *  اعتماد ← إنشاء حساب أخصائي «من خارج المركز» (شارة للإدارة فقط) بنسبة الأجر
 *           التي تحددها الإدارة — يدخل الأخصائي بكلمة المرور التي اختارها
 *  رفض ← بملاحظة داخلية اختيارية
 * عدّادات حية + تصفية بالحالة + سجل مراجع موثق في سجل التدقيق
 */
import { useCallback, useEffect, useState } from "react";
import { useApp } from "@/lib/app-context";
import BackButton from "@/components/back-button";
import { PageSkeleton } from "@/components/brand-skeleton";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  UserPlus, CheckCircle2, XCircle, Percent, Phone, RefreshCw, Hourglass,
  CheckCheck, X, Building2, Briefcase, Clock, KeyRound,
} from "lucide-react";
import { toast } from "sonner";
import { localeOf } from "@/components/tri-input";
import { cn } from "@/lib/utils";
import type { Navigate } from "@/lib/nav";

type AppRow = {
  _id: string;
  name: string;
  phone: string;
  email: string;
  specialty: string;
  title: string;
  bio: string;
  yearsExperience: number;
  langs: string[];
  credentials: string;
  /** ★ v3.35: صورة المرشّح + صور إثبات الشهادات — للإدارة فقط */
  photoBase64?: string;
  proofImages?: string[];
  status: "pending" | "approved" | "rejected";
  reviewedByName: string;
  reviewedAt: string | null;
  adminNote: string;
  createdUserId: string | null;
  createdAt: string;
};

const STATUS_BADGE: Record<string, string> = {
  pending: "bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/25",
  approved: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25",
  rejected: "bg-rose-500/12 text-rose-700 dark:text-rose-400 border-rose-500/25",
};

export default function Applications({ navigate }: { navigate: Navigate }) {
  const { t, lang } = useApp();
  const [rows, setRows] = useState<AppRow[]>([]);
  const [counts, setCounts] = useState({ pending: 0, approved: 0, rejected: 0 });
  const [filter, setFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  /* المراجعة: الاعتماد (نسبة + ملاحظة) أو الرفض (ملاحظة) */
  const [approveFor, setApproveFor] = useState<AppRow | null>(null);
  const [commission, setCommission] = useState("30");
  const [approveNote, setApproveNote] = useState("");
  const [rejectFor, setRejectFor] = useState<AppRow | null>(null);
  const [rejectNote, setRejectNote] = useState("");
  const [busy, setBusy] = useState(false);
  /* ★ v3.34: نجاح الاعتماد — بلا كلمات مرور مؤقتة؛ الأخصائي يدخل بكلمة مروره هو */
  const [created, setCreated] = useState<{ name: string; phone: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch("/api/specialist-applications", { cache: "no-store" });
      if (r.ok) {
        const j = await r.json();
        setRows(j.applications || []);
        setCounts(j.counts || { pending: 0, approved: 0, rejected: 0 });
      }
    } catch {}
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const shown = rows.filter((r) => filter === "all" || r.status === filter);

  const approve = async () => {
    if (!approveFor) return;
    setBusy(true);
    try {
      const r = await fetch("/api/specialist-applications", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: approveFor._id, action: "approve", commissionRate: Number(commission) || 0, adminNote: approveNote }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok) {
        setCreated({ name: approveFor.name, phone: j.user?.phone || approveFor.phone });
        setApproveFor(null);
        setApproveNote("");
        setCommission("30");
        load();
      } else toast.error(j.error || t("common.error"), { duration: 9000 });
    } catch {
      toast.error(t("err.conn"));
    }
    setBusy(false);
  };

  const reject = async () => {
    if (!rejectFor) return;
    setBusy(true);
    try {
      const r = await fetch("/api/specialist-applications", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: rejectFor._id, action: "reject", adminNote: rejectNote }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok) {
        toast.success(t("apps.rejected"));
        setRejectFor(null);
        setRejectNote("");
        load();
      } else toast.error(j.error || t("common.error"));
    } catch {
      toast.error(t("err.conn"));
    }
    setBusy(false);
  };

  const specialtyLabel = (s: string) =>
    s === "art_therapy" ? t("acc.art") : s === "both" ? t("acc.both") : t("acc.psycho");
  const statusLabel = (s: string) =>
    s === "pending" ? t("apps.pending") : s === "approved" ? t("apps.approved") : t("apps.rejected");

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2">
        <BackButton onBack={() => navigate("home")} />
        <h1 className="break-words text-xl font-black sm:text-2xl">{t("apps.title")}</h1>
        <Button variant="outline" size="sm" onClick={load} disabled={loading}
          className="ms-auto gap-1.5 rounded-full text-xs">
          <RefreshCw className={"h-3.5 w-3.5 " + (loading ? "animate-spin" : "")} />
          {t("dash.refresh")}
        </Button>
      </div>
      <p className="leading-relaxed text-muted-foreground">{t("apps.sub")}</p>

      {/* عدّادات الحالات */}
      <div className="grid grid-cols-3 gap-2.5">
        {[
          { icon: Hourglass, label: t("apps.pending"), value: counts.pending, cls: "text-amber-600 dark:text-amber-400" },
          { icon: CheckCheck, label: t("apps.approved"), value: counts.approved, cls: "text-emerald-600 dark:text-emerald-400" },
          { icon: X, label: t("apps.rejected"), value: counts.rejected, cls: "text-rose-600 dark:text-rose-400" },
        ].map((c) => (
          <Card key={c.label} className="ait-card rounded-2xl shadow-sm">
            <CardContent className="flex items-center gap-2.5 p-3.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/8 text-primary">
                <c.icon className="h-4.5 w-4.5" />
              </span>
              <div className="min-w-0">
                <p className={cn("text-lg font-black tabular-nums leading-tight", c.cls)}>{c.value}</p>
                <p className="truncate text-[11px] font-semibold text-muted-foreground">{c.label}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* تصفية بالحالة */}
      <Tabs value={filter} onValueChange={setFilter}>
        <TabsList className="h-auto flex-wrap">
          <TabsTrigger value="all">{t("common.all")}</TabsTrigger>
          <TabsTrigger value="pending">{t("apps.pending")}</TabsTrigger>
          <TabsTrigger value="approved">{t("apps.approved")}</TabsTrigger>
          <TabsTrigger value="rejected">{t("apps.rejected")}</TabsTrigger>
        </TabsList>
      </Tabs>

      {loading ? (
        <PageSkeleton kind="rows" count={3} label={t("common.loading")} className="pt-2" />
      ) : shown.length === 0 ? (
        <Card className="rounded-3xl border-dashed">
          <CardContent className="space-y-3 py-14 text-center text-muted-foreground">
            <UserPlus className="mx-auto h-12 w-12 text-muted-foreground/40" />
            <p>{t("apps.empty")}</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-2.5">
          {shown.map((r) => (
            <Card key={r._id} className="rounded-2xl shadow-sm">
              <CardContent className="space-y-3 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <UserPlus className="h-4.5 w-4.5" />
                  </span>
                  <div className="min-w-0 flex-auto">
                    <p className="font-bold text-sm break-words">{r.name}</p>
                    <p className="flex items-center gap-1.5 text-xs text-muted-foreground" dir="ltr">
                      <Phone className="h-3 w-3" /> {r.phone}
                    </p>
                  </div>
                  <Badge variant="outline" className={STATUS_BADGE[r.status]}>{statusLabel(r.status)}</Badge>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <Badge variant="outline" className="border-primary/25 bg-primary/8 font-semibold text-primary">
                    {specialtyLabel(r.specialty)}
                  </Badge>
                  {(r.yearsExperience || 0) > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 font-bold text-muted-foreground">
                      <Briefcase className="h-3 w-3" />
                      {r.yearsExperience}+ {t("spec.years")}
                    </span>
                  )}
                  {r.title && <span className="rounded-full bg-muted px-2.5 py-1 font-bold text-muted-foreground">{r.title}</span>}
                  {(r.langs || []).length > 0 && (
                    <span className="rounded-full bg-muted px-2.5 py-1 font-bold text-muted-foreground" dir="ltr">
                      {(r.langs || []).join(" · ").toUpperCase()}
                    </span>
                  )}
                </div>
                {r.credentials && (
                  <div className="rounded-xl border bg-card/60 p-3">
                    <p className="text-[11px] font-black text-primary">{t("apl.credentials")}</p>
                    <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground whitespace-pre-line break-words">{r.credentials}</p>
                  </div>
                )}
                {/* ★ v3.35: صورة المرشّح وصور إثبات الشهادات — تراها الإدارة فقط هنا */}
                {(r.photoBase64 || (r.proofImages || []).length > 0) && (
                  <div className="flex flex-wrap items-start gap-3 rounded-xl border bg-card/60 p-3">
                    {r.photoBase64 && (
                      <div className="space-y-1 text-center">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={r.photoBase64} alt={r.name} className="h-20 w-20 rounded-full border object-cover" />
                        <p className="text-[10px] font-bold text-muted-foreground">{t("apl.photo")}</p>
                      </div>
                    )}
                    {(r.proofImages || []).length > 0 && (
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="text-[11px] font-black text-primary">{t("apl.proofTitle")}</p>
                        <div className="flex flex-wrap gap-2">
                          {r.proofImages.map((img: string, i: number) => (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img key={i} src={img} alt={`${t("apl.proofTitle")} ${i + 1}`} className="h-20 w-20 rounded-lg border object-cover" />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
                {r.bio && <p className="text-[12.5px] leading-relaxed text-muted-foreground break-words">{r.bio}</p>}
                {r.status !== "pending" && (
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                    <Clock className="h-3 w-3" />
                    {r.reviewedAt && <span>{new Date(r.reviewedAt).toLocaleDateString(localeOf(lang))}</span>}
                    {r.reviewedByName && <span>— {r.reviewedByName}</span>}
                    {r.adminNote && <span className="break-words">({r.adminNote})</span>}
                    {r.status === "approved" && (
                      <Badge variant="outline" className="gap-1 border-violet-500/30 bg-violet-500/10 text-[10px] font-bold text-violet-700 dark:text-violet-400">
                        <Building2 className="h-3 w-3" />
                        {t("apps.accountCreated")}
                      </Badge>
                    )}
                  </p>
                )}
                {r.status === "pending" && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" onClick={() => { setApproveFor(r); setCommission("30"); setApproveNote(""); }}
                      className="gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" /> {t("apps.approve")}
                    </Button>
                    <Button size="sm" variant="outline"
                      className="gap-1.5 rounded-lg text-rose-600 border-rose-200 hover:bg-rose-50 dark:text-rose-400"
                      onClick={() => { setRejectFor(r); setRejectNote(""); }}>
                      <XCircle className="h-3.5 w-3.5" /> {t("apps.reject")}
                    </Button>
                    <span className="text-[11px] text-muted-foreground">
                      {r.createdAt && new Date(r.createdAt).toLocaleDateString(localeOf(lang))}
                    </span>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* نافذة الاعتماد — نسبة الأجر + ملاحظة داخلية */}
      <Dialog open={!!approveFor} onOpenChange={(v) => !v && setApproveFor(null)}>
        <DialogContent className="max-w-sm rounded-3xl">
          <DialogHeader>
            <DialogTitle className="text-start">{t("apps.approveTitle")}</DialogTitle>
            <DialogDescription className="text-start">{t("apps.approveDesc")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">
                <Percent className="h-3.5 w-3.5 text-primary" />
                {t("acc.commissionRate")}
              </Label>
              <div className="flex items-center gap-2">
                <Input type="number" min={0} max={100} value={commission}
                  onChange={(e) => setCommission(e.target.value)} className="h-11 tabular-nums" />
                <span className="text-sm font-black text-muted-foreground">%</span>
              </div>
              <p className="text-[11px] leading-relaxed text-muted-foreground">{t("acc.commissionHint")}</p>
            </div>
            <div className="space-y-2">
              <Label>{t("apps.internalNote")}</Label>
              <Textarea value={approveNote} onChange={(e) => setApproveNote(e.target.value)} rows={2} maxLength={400} />
            </div>
            <Button onClick={approve} disabled={busy} className="h-11 w-full rounded-xl gap-2 bg-emerald-600 hover:bg-emerald-700">
              <CheckCircle2 className="h-4 w-4" />
              {busy ? t("common.saving") : t("apps.approveConfirm")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* نافذة الرفض — ملاحظة داخلية اختيارية */}
      <Dialog open={!!rejectFor} onOpenChange={(v) => !v && setRejectFor(null)}>
        <DialogContent className="max-w-sm rounded-3xl">
          <DialogHeader>
            <DialogTitle className="text-start">{t("apps.rejectTitle")}</DialogTitle>
            <DialogDescription className="text-start">{t("apps.rejectDesc")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>{t("apps.internalNote")}</Label>
              <Textarea value={rejectNote} onChange={(e) => setRejectNote(e.target.value)} rows={2} maxLength={400} />
            </div>
            <Button onClick={reject} disabled={busy} variant="destructive" className="h-11 w-full rounded-xl gap-2">
              <XCircle className="h-4 w-4" />
              {busy ? t("common.saving") : t("apps.rejectConfirm")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* نافذة نجاح الاعتماد — ★ v3.34: بلا كلمة مرور مؤقتة، الأخصائي يدخل بكلمة مروره */}
      <Dialog open={!!created} onOpenChange={(v) => !v && setCreated(null)}>
        <DialogContent className="max-w-sm rounded-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-start">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              {t("apps.createdTitle")}
            </DialogTitle>
            <DialogDescription className="text-start">{t("apps.createdDesc")}</DialogDescription>
          </DialogHeader>
          {created && (
            <div className="space-y-3">
              <div className="rounded-2xl border bg-card p-4 space-y-2">
                <p className="text-sm font-black break-words">{created.name}</p>
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground" dir="ltr">
                  <Phone className="h-3 w-3" /> {created.phone}
                </p>
                <div className="flex items-start gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-2.5">
                  <KeyRound className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
                  <p className="text-xs leading-relaxed text-emerald-800 dark:text-emerald-300 break-words">
                    {t("apps.passOnce")}
                  </p>
                </div>
              </div>
              <p className="rounded-xl border border-sky-500/25 bg-sky-500/[0.06] p-3 text-xs leading-relaxed text-sky-800 dark:text-sky-300">
                {t("apps.createdSelfHint")}
              </p>
              <Button onClick={() => setCreated(null)} className="h-11 w-full rounded-xl">
                {t("common.confirm")}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
