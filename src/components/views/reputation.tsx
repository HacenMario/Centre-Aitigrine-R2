"use client";
/**
 * إدارة السمعة (★ v3.31) — رد المركز على التقييمات ومتابعة المتدني
 * قائمة كل تقييمات أخصائيي المركز مع:
 *  — تصفية: الكل / المتدني (≤2 نجمة) / بانتظار الرد / المُجاب عليها
 *  — رد المركز: صياغة مهنية تظهر للجميع تحت التعليق (إضافة وتعديل وإزالة)
 *  — تخفيف المحتوى المسيء: حذف التقييم (نفس صلاحية الإدارة القائمة)
 * كل عملية توثَّق في سجل التدقيق — والردود تظهر عمومياً في نافذة التقييمات
 */
import { useCallback, useEffect, useState } from "react";
import { useApp } from "@/lib/app-context";
import BackButton from "@/components/back-button";
import { PageSkeleton } from "@/components/brand-skeleton";
import { StarsRow } from "@/components/ratings-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  HeartHandshake, MessageSquareQuote, Trash2, RefreshCw, PenLine, X, Stethoscope, UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { localeOf } from "@/components/tri-input";
import { cn } from "@/lib/utils";
import type { Navigate } from "@/lib/nav";

type RepRow = {
  _id: string;
  specialistId: string;
  specialistName: string;
  clientName: string;
  stars: number;
  comment: string;
  reply: string;
  replyAt: string | null;
  createdAt: string;
};

type Filter = "all" | "low" | "waiting" | "replied";

export default function Reputation({ navigate }: { navigate: Navigate }) {
  const { t, lang } = useApp();
  const [rows, setRows] = useState<RepRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>("all");
  /* محرر الرد الجاري — تقييم واحد في كل مرة */
  const [editId, setEditId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [busy, setBusy] = useState(false);
  const [delId, setDelId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch("/api/ratings", { cache: "no-store" });
      if (r.ok) {
        const j = await r.json();
        setRows(j.items || []);
      }
    } catch {}
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const shown = rows.filter((r) => {
    if (filter === "low") return r.stars <= 2;
    if (filter === "waiting") return !r.reply;
    if (filter === "replied") return !!r.reply;
    return true;
  });
  const lowCount = rows.filter((r) => r.stars <= 2).length;
  const waitingCount = rows.filter((r) => !r.reply).length;

  const startReply = (r: RepRow) => {
    setEditId(r._id);
    setEditText(r.reply || "");
  };

  const saveReply = async () => {
    if (!editId) return;
    setBusy(true);
    try {
      const r = await fetch(`/api/ratings/${editId}`, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reply: editText }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok) {
        toast.success(editText.trim() ? t("rsm.replySaved") : t("rsm.replyRemoved"));
        setEditId(null);
        setEditText("");
        load();
      } else toast.error(j.error || t("common.error"));
    } catch {
      toast.error(t("err.conn"));
    }
    setBusy(false);
  };

  const deleteRating = async () => {
    if (!delId) return;
    setBusy(true);
    try {
      const r = await fetch(`/api/ratings?id=${delId}`, { method: "DELETE" });
      if (r.ok) {
        toast.success(t("rsm.deleted"));
        setDelId(null);
        load();
      } else toast.error(t("common.error"));
    } catch {
      toast.error(t("err.conn"));
    }
    setBusy(false);
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2">
        <BackButton onBack={() => navigate("home")} />
        <h1 className="break-words text-xl font-black sm:text-2xl">{t("rsm.title")}</h1>
        <Button variant="outline" size="sm" onClick={load} disabled={loading}
          className="ms-auto gap-1.5 rounded-full text-xs">
          <RefreshCw className={"h-3.5 w-3.5 " + (loading ? "animate-spin" : "")} />
          {t("dash.refresh")}
        </Button>
      </div>
      <p className="leading-relaxed text-muted-foreground">{t("rsm.sub")}</p>

      {/* تنبيه المتدني — أولوية المتابعة المبكرة */}
      {lowCount > 0 && (
        <Card className="rounded-2xl border-rose-500/30 bg-rose-500/[0.05] shadow-sm">
          <CardContent className="flex items-center gap-3 p-4">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-400">
              <MessageSquareQuote className="h-4.5 w-4.5" />
            </span>
            <p className="min-w-0 flex-1 text-sm font-bold leading-relaxed text-rose-700 dark:text-rose-400 break-words">
              {t("rsm.lowAlert", { n: lowCount })}
            </p>
            <Button size="sm" variant="outline" className="shrink-0 rounded-lg border-rose-300 text-rose-700 hover:bg-rose-50 dark:text-rose-400"
              onClick={() => setFilter("low")}>
              {t("rsm.filterLow")}
            </Button>
          </CardContent>
        </Card>
      )}

      <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
        <TabsList className="h-auto flex-wrap">
          <TabsTrigger value="all">{t("common.all")}</TabsTrigger>
          <TabsTrigger value="low">{t("rsm.filterLow")}</TabsTrigger>
          <TabsTrigger value="waiting">{t("rsm.filterWaiting")}</TabsTrigger>
          <TabsTrigger value="replied">{t("rsm.filterReplied")}</TabsTrigger>
        </TabsList>
      </Tabs>

      {loading ? (
        <PageSkeleton kind="rows" count={4} label={t("common.loading")} className="pt-2" />
      ) : shown.length === 0 ? (
        <Card className="rounded-3xl border-dashed">
          <CardContent className="space-y-3 py-14 text-center text-muted-foreground">
            <HeartHandshake className="mx-auto h-12 w-12 text-muted-foreground/40" />
            <p>{t("rsm.empty")}</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-2.5">
          {shown.map((r) => (
            <Card key={r._id} className={cn("rounded-2xl shadow-sm", r.stars <= 2 && "border-rose-300/60")}>
              <CardContent className="space-y-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <StarsRow value={r.stars} />
                    <span className="flex items-center gap-1 text-[12px] font-bold text-muted-foreground">
                      <UserRound className="h-3.5 w-3.5" />
                      {r.clientName}
                    </span>
                    <Badge variant="outline" className="gap-1 border-emerald-500/25 bg-emerald-500/10 text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                      <Stethoscope className="h-3 w-3" />
                      {r.specialistName}
                    </Badge>
                  </div>
                  <span className="text-[10px] text-muted-foreground/70">
                    {r.createdAt && new Date(r.createdAt).toLocaleDateString(localeOf(lang))}
                  </span>
                </div>
                {r.comment && (
                  <p className="text-[13px] leading-relaxed text-muted-foreground break-words">{r.comment}</p>
                )}

                {/* رد المركز الحالي */}
                {r.reply && editId !== r._id && (
                  <div className="rounded-xl border border-primary/20 bg-primary/[0.05] p-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <p className="text-[11px] font-black text-primary">{t("rsm.centerReply")}</p>
                      <span className="text-[10px] text-muted-foreground/70">
                        {r.replyAt && new Date(r.replyAt).toLocaleDateString(localeOf(lang))}
                      </span>
                    </div>
                    <p className="mt-1 text-[12.5px] leading-relaxed text-foreground/85 break-words">{r.reply}</p>
                  </div>
                )}

                {/* محرر الرد */}
                {editId === r._id ? (
                  <div className="space-y-2 rounded-xl border border-primary/25 bg-primary/[0.04] p-3">
                    <p className="text-[11px] font-black text-primary">{r.reply ? t("rsm.editReply") : t("rsm.writeReply")}</p>
                    <Textarea value={editText} onChange={(e) => setEditText(e.target.value)} rows={3} maxLength={600} placeholder={t("rsm.replyPh")} />
                    <div className="flex flex-wrap items-center gap-2">
                      <Button size="sm" onClick={saveReply} disabled={busy} className="gap-1.5 rounded-lg">
                        <MessageSquareQuote className="h-3.5 w-3.5" />
                        {busy ? t("common.saving") : t("rsm.saveReply")}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => { setEditId(null); setEditText(""); }} className="gap-1.5 text-xs">
                        <X className="h-3.5 w-3.5" /> {t("common.cancel")}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" variant={r.reply ? "outline" : "default"} className="gap-1.5 rounded-lg text-xs" onClick={() => startReply(r)}>
                      <PenLine className="h-3.5 w-3.5" />
                      {r.reply ? t("rsm.editReply") : t("rsm.reply")}
                    </Button>
                    <Button size="sm" variant="ghost" className="gap-1.5 rounded-lg text-xs text-destructive hover:text-destructive" onClick={() => setDelId(r._id)}>
                      <Trash2 className="h-3.5 w-3.5" />
                      {t("rsm.deleteRating")}
                    </Button>
                    {!r.reply && (
                      <Badge variant="secondary" className="rounded-full text-[10px]">{t("rsm.awaitingBadge")}</Badge>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <AlertDialog open={!!delId} onOpenChange={(v) => !v && setDelId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>{t("rsm.deleteConfirm")}</AlertDialogTitle></AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive hover:bg-destructive/90" onClick={deleteRating}>
              {t("common.yes")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
