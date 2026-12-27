"use client";
/**
 * الحسابات — تُنشأ من الإدارة فقط
 * إضافة/تعديل/تفعيل-تعطيل/حذف + ساعات العمل بالنقر + تعيين الأخصائي المعالج
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useApp } from "@/lib/app-context";
import BackButton from "@/components/back-button";
import { PageSkeleton } from "@/components/brand-skeleton";
import WeekHoursEditor from "@/components/week-hours-editor";
import ImageInput from "@/components/image-input";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Plus, Pencil, Trash2, Power, Search, UsersRound, Phone, KeyRound, BellRing, X, Droplet, Lock, Percent, Wallet, Cake, UserRound, Building2 } from "lucide-react";
import { toast } from "sonner";
import { TriInput, TriTextarea, flattenTri, triFrom, triName, TRI3, pickTri } from "@/components/tri-input";
import { FullAvatar } from "@/components/full-image";
import Pagination from "@/components/pagination";
import { cn } from "@/lib/utils";
import { ageFromBirth } from "@/lib/age";
import { BLOOD_TYPES } from "@/lib/blood";
import type { Navigate } from "@/lib/nav";

const ACC_PAGE_SIZE = 12;

type ResetReq = { id: string; name: string; phone: string; role: string; createdAt: string };

type Account = {
  _id: string; name: string; phone: string; role: "admin" | "assistant" | "specialist" | "trainer" | "client";
  specialty?: string; langs?: string[]; title?: string; titleFr?: string; titleEn?: string;
  bio?: string; bioFr?: string; bioEn?: string; yearsExperience?: number; specialties?: string[];
  /** ★ v3.23: نسبة الأخصائي من كل جلسة (%) — تضبطها الإدارة */
  commissionRate?: number;
  /** ★ v3.24: نظام أجر الأخصائي — عمولة لكل جلسة أو راتب شهري ثابت (الموارد البشرية) */
  payModel?: "commission" | "salary";
  salaryAmount?: number;
  /** ★ v3.24.2: تاريخ الميلاد الكامل — السن تُحسب لحظياً وتُحدَّث ذاتياً كل سنة */
  birthDate?: string;
  age?: number | null;
  gender?: "male" | "female" | null;
  /** ★ v3.12: الخدمات التي يجيدها الأخصائي */
  serviceIds?: string[];
  photoBase64?: string;
  weeklyHours?: Record<string, string[]>; assignedSpecialistId?: string | null; active: boolean;
  /** ★ v3.19: زمرة الدم — للعملاء؛ تُضبط من الإدارة/المساعد هنا أو من الأخصائي المعالج في الملف الطلبي */
  bloodType?: string | null;
  /** ★ v3.31: إدارة ذاتية للتوفر — false = أوقات الأخصائي تديرها الإدارة حصراً */
  allowSelfSchedule?: boolean;
  /** ★ v3.36: صلاحية تغيير الموعد من طرف الأخصائي — تحكمها الإدارة لكل أخصائي
   *  null = تُستنبط من isExternal (التابع للمركز نعم، ومن خارجه لا) */
  allowReschedule?: boolean | null;
  /** ★ v3.31: أخصائي من خارج المركز — شارة تظهر للإدارة فقط في القائمة وصفحة الأخصائيين */
  isExternal?: boolean;
  /** ★ v3.34: معلومات استلام المستحقات — تصل للإدارة فقط من الخادم (صرف نهاية الشهر) */
  paymentRip?: string;
  paymentCcp?: string;
};

type SpecialtyRow = { _id: string; ar: string; fr: string; en: string; builtin: boolean };
type ServiceRow = { _id: string; title: string; titleFr?: string; titleEn?: string; icon?: string; active?: boolean };

const ROLE_BADGE: Record<string, string> = {
  admin: "bg-rose-500/12 text-rose-700 dark:text-rose-400 border-rose-500/25",
  assistant: "bg-violet-500/12 text-violet-700 dark:text-violet-400 border-violet-500/25",
  specialist: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25",
  trainer: "bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/25",
  client: "bg-sky-500/12 text-sky-700 dark:text-sky-400 border-sky-500/25",
};

export default function Accounts({ navigate }: { navigate: Navigate }) {
  const { t, me } = useApp();
  const isAdmin = me?.role === "admin";
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [roleFilter, setRoleFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Partial<Account> & { password?: string } | null>(null);
  const [delId, setDelId] = useState<string | null>(null);
  const [resetReqs, setResetReqs] = useState<ResetReq[]>([]);
  const [resetTarget, setResetTarget] = useState<ResetReq | null>(null);
  const [resetPass, setResetPass] = useState("");
  const [specialtyRows, setSpecialtyRows] = useState<SpecialtyRow[]>([]);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/accounts", { cache: "no-store" });
      const j = await r.json();
      setAccounts(j.users || []);
    } catch {}
    try {
      const rr = await fetch("/api/reset-requests", { cache: "no-store" });
      if (rr.ok) {
        const rj = await rr.json();
        setResetReqs(rj.requests || []);
      }
    } catch {}
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  /* قائمة التخصصات لربطها بالأخصائي */
  useEffect(() => {
    (async () => {
      try {
        const r = await fetch("/api/specialties", { cache: "no-store" });
        if (r.ok) {
          const j = await r.json();
          setSpecialtyRows(j.specialties || []);
        }
      } catch {}
    })();
  }, []);

  const specialists = useMemo(() => accounts.filter((a) => a.role === "specialist"), [accounts]);

  const filtered = accounts.filter((a) => {
    if (roleFilter !== "all" && a.role !== roleFilter) return false;
    if (query && !a.name.includes(query) && !a.phone.includes(query)) return false;
    return true;
  });
  /* ترقيم الصفحات الاحترافي — يتجدد عند تغيير الفلتر/البحث */
  const [page, setPage] = useState(1);
  const accPageCount = Math.max(1, Math.ceil(filtered.length / ACC_PAGE_SIZE));
  const pageFiltered = filtered.slice((page - 1) * ACC_PAGE_SIZE, page * ACC_PAGE_SIZE);
  useEffect(() => { setPage(1); }, [roleFilter, query]);

  const toggleActive = async (a: Account) => {
    const r = await fetch(`/api/accounts/${a._id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ active: !a.active }),
    });
    if (r.ok) { toast.success(a.active ? t("acc.deactivated") : t("acc.activated")); load(); }
    else toast.error(t("common.error"));
  };

  const applyReset = async () => {
    if (!resetTarget) return;
    if (resetPass.length < 6) { toast.error(t("auth.weakPass")); return; }
    const r = await fetch("/api/reset-requests", {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: resetTarget.id, password: resetPass }),
    });
    if (r.ok) {
      toast.success(t("reset.done"));
      setResetTarget(null);
      setResetPass("");
      load();
    } else toast.error(t("common.error"));
  };

  const dismissReset = async (id: string) => {
    const r = await fetch(`/api/reset-requests?id=${id}`, { method: "DELETE" });
    if (r.ok) load();
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <BackButton onBack={() => navigate("home")} />
          <h1 className="text-xl sm:text-2xl font-black">{t("nav.accounts")}</h1>
        </div>
        {isAdmin && (
          <Button onClick={() => setEditing({ role: "client", langs: ["ar"], active: true, weeklyHours: {} })}
            className="gap-2 rounded-xl shadow-md shadow-primary/20">
            <Plus className="h-4.5 w-4.5" /> {t("acc.newAccount")}
          </Button>
        )}
      </div>

      {/* طلبات استعادة كلمة المرور */}
      {resetReqs.length > 0 && (
        <Card className="rounded-2xl border-amber-500/30 bg-amber-500/[0.05] shadow-sm">
          <CardContent className="p-4 space-y-3">
            <p className="font-bold text-sm flex items-center gap-2 text-amber-700 dark:text-amber-400">
              <BellRing className="h-4 w-4" />
              {t("reset.requests")} ({resetReqs.length})
            </p>
            <p className="text-xs text-muted-foreground">{t("reset.hint")}</p>
            <div className="space-y-2">
              {resetReqs.map((rq) => (
                <div key={rq.id} className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-400">
                    <KeyRound className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-auto">
                    <p className="text-sm font-bold break-words">{rq.name}</p>
                    <p className="text-xs text-muted-foreground" dir="ltr">{rq.phone}</p>
                  </div>
                  <Button size="sm" onClick={() => { setResetTarget(rq); setResetPass(""); }} className="gap-1.5 rounded-lg">
                    <KeyRound className="h-3.5 w-3.5" /> {t("reset.setPass")}
                  </Button>
                  <Button size="icon" variant="ghost" className="h-8 w-8 text-muted-foreground" onClick={() => dismissReset(rq.id)} aria-label={t("common.cancel")}>
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={roleFilter} onValueChange={setRoleFilter}>
          <TabsList className="h-auto flex-wrap">
            <TabsTrigger value="all">{t("common.all")}</TabsTrigger>
            <TabsTrigger value="admin">{t("roles.admin")}</TabsTrigger>
            <TabsTrigger value="assistant">{t("roles.assistant")}</TabsTrigger>
            <TabsTrigger value="specialist">{t("roles.specialist")}</TabsTrigger>
            <TabsTrigger value="trainer">{t("roles.trainer")}</TabsTrigger>
            <TabsTrigger value="client">{t("roles.client")}</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="relative flex-1 min-w-44">
          <Search className="absolute top-1/2 -translate-y-1/2 start-3 h-4 w-4 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("common.search")} className="ps-9 h-10" />
        </div>
      </div>

      {loading ? (
        <PageSkeleton kind="rows" count={4} label={t("common.loading")} className="pt-2" />
      ) : (
        <div className="grid gap-2.5">
          {pageFiltered.map((a) => (
            <Card key={a._id} className={cn("rounded-2xl shadow-sm", !a.active && "opacity-60")}>
              <CardContent className="flex flex-wrap items-center gap-3 p-4">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary/10 font-black text-primary overflow-hidden">
                  {a.photoBase64 ? (
                    <FullAvatar src={a.photoBase64} alt={a.name} className="h-12 w-12" imgClassName="p-0.5" />
                  ) : a.name.charAt(0)}
                </span>
                {/* ★ v3.16: flex-auto (أساس المحتوى) بدل flex-1 (أساس صفر) — الاسم يحجز مساحته
                    ويلتف بالكلمات كاملة في نفس السطر بدل التقطّع حرفاً حرفاً عمودياً على الهاتف */}
                <div className="min-w-0 flex-auto">
                  <p className="font-bold text-sm break-words">{a.name}</p>
                  <p className="text-xs text-muted-foreground flex items-center gap-1.5" dir="ltr">
                    <Phone className="h-3 w-3" /> {a.phone}
                  </p>
                </div>
                <Badge variant="outline" className={ROLE_BADGE[a.role]}>{t(`roles.${a.role}`)}</Badge>
                {/* ★ v3.31: شارة «أخصائي من خارج المركز» — للإدارة في قائمة الحسابات */}
                {a.role === "specialist" && a.isExternal && (
                  <Badge variant="outline" className="gap-1 bg-violet-500/10 text-violet-700 dark:text-violet-400 border-violet-500/25">
                    <Building2 className="h-3 w-3" aria-hidden="true" />
                    <span className="font-bold">{t("acc.externalBadge")}</span>
                  </Badge>
                )}
                {/* ★ v3.19: شارة زمرة الدم للعملاء — dir=ltr للرمز العالمي */}
                {a.role === "client" && a.bloodType && (
                  <Badge variant="outline" className="bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/25 gap-1">
                    <Droplet className="h-3 w-3" aria-hidden="true" />
                    <span dir="ltr" className="font-bold tabular-nums">{a.bloodType}</span>
                  </Badge>
                )}
                {a.role === "specialist" && a.specialty && (
                  <span className="text-xs text-muted-foreground">
                    {a.specialty === "art_therapy" ? t("acc.art") : a.specialty === "both" ? t("acc.both") : t("acc.psycho")}
                  </span>
                )}
                {/* ★ v3.23: شارة نسبة الأخصائي — مرئية للإدارة في قائمة الحسابات */}
                {a.role === "specialist" && a.payModel === "salary" ? (
                  <Badge variant="outline" className="bg-violet-500/10 text-violet-700 dark:text-violet-400 border-violet-500/25 gap-1">
                    <Wallet className="h-3 w-3" aria-hidden="true" />
                    <span className="font-bold">{t("pm.salaryBadge")}</span>
                  </Badge>
                ) : a.role === "specialist" && (a.commissionRate ?? 0) > 0 ? (
                  <Badge variant="outline" className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25 gap-1">
                    <Percent className="h-3 w-3" aria-hidden="true" />
                    <span className="font-bold tabular-nums">{a.commissionRate}%</span>
                  </Badge>
                ) : null}
                {/* ★ v3.24: شارة سن وجنس العميل في قائمة الحسابات */}
                {a.role === "client" && (a.gender || (a.age ?? null) !== null) && (
                  <Badge variant="outline" className="bg-sky-500/10 text-sky-700 dark:text-sky-400 border-sky-500/25 gap-1">
                    {a.gender === "male" ? <UserRound className="h-3 w-3" aria-hidden="true" /> : a.gender === "female" ? <UserRound className="h-3 w-3" aria-hidden="true" /> : <Cake className="h-3 w-3" aria-hidden="true" />}
                    <span className="font-bold">
                      {a.gender === "male" ? t("cld.male") : a.gender === "female" ? t("cld.female") : ""}
                      {a.gender && (a.age ?? null) !== null ? " · " : ""}
                      {(a.age ?? null) !== null ? t("cld.years", { n: a.age as number }) : ""}
                    </span>
                  </Badge>
                )}
                {/* ★ v3.34: معلومات استلام المستحقات — سطر للإدارة فقط (RIP/CCP كاملان مع التفاف تلقائي) */}
                {a.role === "specialist" && isAdmin && (a.paymentRip || a.paymentCcp) && (
                  <div className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-primary/15 bg-primary/[0.04] px-3 py-2">
                    <span className="flex items-center gap-1.5 text-[11px] font-bold text-primary">
                      <Wallet className="h-3.5 w-3.5 shrink-0" />
                      {t("acc.paymentAdminLabel")}
                    </span>
                    {a.paymentRip && (
                      <span className="min-w-0 break-all text-[11px] text-muted-foreground" dir="ltr">
                        RIP: <span className="font-semibold tabular-nums text-foreground">{a.paymentRip}</span>
                      </span>
                    )}
                    {a.paymentCcp && (
                      <span className="min-w-0 break-all text-[11px] text-muted-foreground" dir="ltr">
                        CCP: <span className="font-semibold tabular-nums text-foreground">{a.paymentCcp}</span>
                      </span>
                    )}
                  </div>
                )}
                {(a.role === "specialist" || a.role === "trainer") && (a.yearsExperience || 0) > 0 && (
                  <span className="text-xs font-bold text-primary">+{a.yearsExperience} {t("spec.years")}</span>
                )}
                {!a.active && <Badge variant="secondary">{t("common.inactive")}</Badge>}
                <div className="flex items-center gap-1 ms-auto flex-wrap">
                  {/* ★ v3.19: زر التعديل متاح للمساعد أيضاً — نمط مقيّد (زمرة الدم والتفعيل فقط) */}
                  {(isAdmin || me?.role === "assistant") && (
                    <Button size="sm" variant="ghost" className="gap-1.5 text-xs" onClick={() => setEditing(a)}>
                      <Pencil className="h-3.5 w-3.5" /> {t("common.edit")}
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" className="gap-1.5 text-xs" onClick={() => toggleActive(a)}>
                    <Power className="h-3.5 w-3.5" /> {a.active ? t("common.deactivate") : t("common.activate")}
                  </Button>
                  {isAdmin && a._id !== me?._id && (
                    <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive" onClick={() => setDelId(a._id)} aria-label={t("common.delete")}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
          {filtered.length === 0 && (
            <Card className="rounded-3xl border-dashed">
              <CardContent className="py-12 text-center text-muted-foreground flex flex-col items-center gap-2">
                <UsersRound className="h-10 w-10 opacity-40" />
                {t("common.noData")} — {t("acc.accountHint")}
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {filtered.length > 0 && (
        <Pagination page={page} pageCount={accPageCount} onPage={setPage} total={filtered.length} pageSize={ACC_PAGE_SIZE} />
      )}

      {/* نافذة إنشاء/تعديل حساب */}
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        <DialogContent className="max-w-xl max-h-[90dvh] overflow-y-auto rounded-3xl">
          <DialogHeader>
            <DialogTitle className="text-start">{editing?._id ? t("acc.editAccount") : t("acc.newAccount")}</DialogTitle>
            <DialogDescription className="text-start">{t("acc.accountHint")}</DialogDescription>
          </DialogHeader>
          <AccountForm
            value={editing}
            specialists={specialists}
            specialtyRows={specialtyRows}
            onChange={setEditing}
            onDone={() => { setEditing(null); load(); }}
          />
        </DialogContent>
      </Dialog>

      {/* نافذة تعيين كلمة مرور لطلب الاستعادة */}
      <Dialog open={!!resetTarget} onOpenChange={(v) => !v && setResetTarget(null)}>
        <DialogContent className="max-w-sm rounded-3xl">
          <DialogHeader>
            <DialogTitle className="text-start">{t("reset.setPass")}</DialogTitle>
            <DialogDescription className="text-start">
              {resetTarget?.name} — <span dir="ltr">{resetTarget?.phone}</span>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="reset-pass">{t("prof.newPass")}</Label>
              <Input id="reset-pass" type="text" value={resetPass} onChange={(e) => setResetPass(e.target.value)}
                placeholder="••••••" className="h-11 rounded-xl" dir="ltr" />
            </div>
            <Button onClick={applyReset} className="w-full h-11 rounded-xl gap-2">
              <KeyRound className="h-4 w-4" /> {t("common.confirm")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!delId} onOpenChange={(v) => !v && setDelId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>{t("common.confirmDelete")}</AlertDialogTitle></AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive hover:bg-destructive/90"
              onClick={async () => {
                const r = await fetch(`/api/accounts/${delId}`, { method: "DELETE" });
                if (r.ok) { toast.success(t("toast.accountDeleted")); setDelId(null); load(); }
              }}>
              {t("common.yes")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function AccountForm({
  value, specialists, specialtyRows, onChange, onDone,
}: {
  value: (Partial<Account> & { password?: string }) | null;
  specialists: Account[];
  specialtyRows: SpecialtyRow[];
  onChange: (v: (Partial<Account> & { password?: string }) | null) => void;
  onDone: () => void;
}) {
  const { t, lang, me } = useApp();
  const [busy, setBusy] = useState(false);
  /* ★ v3.19: المساعد — نمط مقيّد: زمرة الدم للعملاء + التفعيل فقط */
  const isAssistant = me?.role === "assistant";
  /* ★ v3.12: قائمة الخدمات لربطها بالأخصائي */
  const [serviceRows, setServiceRows] = useState<ServiceRow[]>([]);
  const upd = (patch: Partial<Account> & { password?: string }) => onChange({ ...value, ...patch });
  const isNew = !value?._id;

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch("/api/services", { cache: "no-store" });
        if (r.ok) {
          const j = await r.json();
          setServiceRows(j.services || []);
        }
      } catch {}
    })();
  }, []);

  const toggleSpecialty = (id: string) => {
    const cur = value?.specialties || [];
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    upd({ specialties: next });
  };

  const toggleService = (id: string) => {
    const cur = value?.serviceIds || [];
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    upd({ serviceIds: next });
  };

  const save = async () => {
    if (!value?.name?.trim() || !value?.phone?.trim() || (isNew && !value?.password)) {
      toast.error(t("err.required"));
      return;
    }
    setBusy(true);
    /* ★ v3.19: المساعد يرسل زمرة الدم والتفعيل فقط — الخادم يرفض الباقي أصلاً */
    if (isAssistant) {
      const bodyA: Record<string, unknown> = {};
      if (value?.role === "client") bodyA.bloodType = value?.bloodType ?? null;
      if (!isNew && typeof value?.active === "boolean") bodyA.active = value.active;
      const rA = await fetch(`/api/accounts/${value._id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyA),
      });
      const jA = await rA.json().catch(() => ({}));
      setBusy(false);
      if (rA.ok) { toast.success(t("toast.accountSaved")); onDone(); }
      else toast.error(jA.error || t("common.error"));
      return;
    }
    const { password, ...rest } = value;
    const body = isNew ? value : { ...rest, ...(password ? { password } : {}) };
    const r = await fetch(isNew ? "/api/accounts" : `/api/accounts/${value._id}`, {
      method: isNew ? "POST" : "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (r.ok) { toast.success(t("toast.accountSaved")); onDone(); }
    else toast.error(j.error || t("common.error"));
  };

  const toggleLang = (l: string) => {
    const cur = value?.langs || ["ar"];
    const next = cur.includes(l) ? cur.filter((x) => x !== l) : [...cur, l];
    upd({ langs: next.length ? next : ["ar"] });
  };

  /* ★ v3.19: نمط المساعد المقيّد — بلا حقول الحساب الكاملة */
  if (isAssistant) {
    return (
      <div className="space-y-4">
        <p className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-3 text-xs leading-relaxed text-amber-800 dark:text-amber-300">
          <Lock className="h-4 w-4 shrink-0 mt-0.5" />
          {t("acc.assistantLimit")}
        </p>
        {value?.role === "client" && (
          <>
          <div className="space-y-2">
            <Label className="flex items-center gap-1.5">
              <Droplet className="h-3.5 w-3.5 text-primary" />
              {t("blood.title")}
            </Label>
            <Select
              value={value?.bloodType || "none"}
              onValueChange={(v) => upd({ bloodType: v === "none" ? null : v })}
            >
              <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">{t("common.none")}</SelectItem>
                {BLOOD_TYPES.map((bt) => (
                  <SelectItem key={bt} value={bt} dir="ltr" className="font-bold">{bt}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {/* ★ v3.24: سن وجنس العميل — للمساعد أيضاً (اختياريان) */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-primary/15 bg-primary/[0.04] p-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">
                <Cake className="h-3.5 w-3.5 text-primary" />
                {t("client.age")}
              </Label>
              <Input
                type="number" min={0} max={120}
                value={value?.age ?? ""}
                onChange={(e) => {
                  const v = e.target.value;
                  upd({ age: v === "" ? null : Math.max(0, Math.min(120, Math.round(Number(v) || 0))) });
                }}
                className="h-11 tabular-nums"
                aria-label={t("client.age")}
              />
            </div>
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">
                <UserRound className="h-3.5 w-3.5 text-primary" />
                {t("client.gender")}
              </Label>
              <Select
                value={value?.gender || "none"}
                onValueChange={(v) => upd({ gender: v === "none" ? null : (v as "male" | "female") })}
              >
                <SelectTrigger className="h-11" aria-label={t("client.gender")}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t("client.genderSelect")}</SelectItem>
                  <SelectItem value="male">{t("client.male")}</SelectItem>
                  <SelectItem value="female">{t("client.female")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          </>
        )}
        {!isNew && (
          <label className="flex items-center justify-between rounded-xl border p-3">
            <span className="text-sm font-semibold">{t("common.active")}</span>
            <Switch checked={value?.active !== false} onCheckedChange={(v) => upd({ active: v })} />
          </label>
        )}
        <Button onClick={save} disabled={busy} className="w-full h-12 rounded-xl text-base">
          {busy ? t("common.saving") : t("common.save")}
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label>{t("common.name")}</Label>
          <Input value={value?.name || ""} onChange={(e) => upd({ name: e.target.value })} className="h-11" />
        </div>
        <div className="space-y-2">
          <Label>{t("common.phone")}</Label>
          <Input type="tel" dir="ltr" value={value?.phone || ""} onChange={(e) => upd({ phone: e.target.value })} className="h-11 text-start" />
        </div>
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label>{t("common.password")} {value?._id && <span className="text-xs text-muted-foreground">({t("common.optional")})</span>}</Label>
          <Input type="password" value={value?.password || ""} onChange={(e) => upd({ password: e.target.value })} className="h-11" placeholder="••••••" />
        </div>
        <div className="space-y-2">
          <Label>{t("common.role")}</Label>
          <Select value={value?.role || "client"} onValueChange={(v) => upd({ role: v as Account["role"] })}>
            <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
            <SelectContent>
              {(["admin", "assistant", "specialist", "trainer", "client"] as const).map((r) => (
                <SelectItem key={r} value={r}>{t(`roles.${r}`)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* ★ v3.11: شرح دور المكوّن — صلاحيات الأخصائي بلا مواعيد وبلا ظهور في قائمة الأخصائيين */}
      {value?.role === "trainer" && (
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-3 text-xs leading-relaxed text-amber-800 dark:text-amber-300">
          {t("acc.trainerNote")}
        </p>
      )}

      {(value?.role === "specialist" || value?.role === "trainer") && (
        <>
          {/* نوع الخدمة الإكلينيكي — للأخصائي فقط (المكوّن لا يستقبل مواعيد ★ v3.11) */}
          {value?.role === "specialist" ? (
            <>
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>{t("acc.specialty")}</Label>
                <Select value={value?.specialty || "psychological"} onValueChange={(v) => upd({ specialty: v })}>
                  <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="psychological">{t("acc.psycho")}</SelectItem>
                    <SelectItem value="art_therapy">{t("acc.art")}</SelectItem>
                    <SelectItem value="both">{t("acc.both")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>{t("acc.years")}</Label>
                <Input
                  type="number" min={0} max={70}
                  value={value?.yearsExperience ?? 0}
                  onChange={(e) => upd({ yearsExperience: Math.max(0, Math.min(70, Number(e.target.value) || 0)) })}
                  className="h-11"
                />
              </div>
            </div>
            {/* ★ v3.24: نظام أجر الأخصائي — عمولة لكل جلسة أو راتب شهري ثابت عبر الموارد البشرية */}
            <div className="space-y-2 rounded-xl border border-primary/15 bg-primary/[0.04] p-3">
              <Label className="flex items-center gap-1.5">
                <Wallet className="h-3.5 w-3.5 text-primary" />
                {t("pm.title")}
              </Label>
              <Select
                value={value?.payModel || "commission"}
                onValueChange={(v) => upd({ payModel: v as "commission" | "salary" })}
              >
                <SelectTrigger className="h-11" aria-label={t("pm.title")}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="commission">{t("pm.commission")}</SelectItem>
                  <SelectItem value="salary">{t("pm.salary")}</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-[11px] leading-relaxed text-muted-foreground">{t("pm.note")}</p>
              {(value?.payModel || "commission") === "commission" ? (
                <div className="space-y-2">
                  <Label className="flex items-center gap-1.5">
                    <Percent className="h-3.5 w-3.5 text-primary" />
                    {t("acc.commissionRate")}
                  </Label>
                  <div className="flex items-center gap-2">
                    <Input
                      type="number" min={0} max={100} step={1}
                      value={value?.commissionRate ?? 0}
                      onChange={(e) => upd({ commissionRate: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })}
                      className="h-11 tabular-nums"
                      aria-label={t("acc.commissionRate")}
                    />
                    <span className="text-sm font-black text-muted-foreground">%</span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">{t("acc.commissionHint")}</p>
                </div>
              ) : (
                <div className="space-y-2">
                  <Label>{t("pm.salaryAmount")}</Label>
                  <Input
                    type="number" min={0} step={500}
                    value={value?.salaryAmount ?? 0}
                    onChange={(e) => upd({ salaryAmount: Math.max(0, Number(e.target.value) || 0) })}
                    className="h-11 tabular-nums"
                    aria-label={t("pm.salaryAmount")}
                  />
                  <p className="text-[11px] leading-relaxed text-muted-foreground">{t("earn.formulaSalary")}</p>
                </div>
              )}
            </div>
            </>
          ) : (
            <div className="space-y-2">
              <Label>{t("acc.years")}</Label>
              <Input
                type="number" min={0} max={70}
                value={value?.yearsExperience ?? 0}
                onChange={(e) => upd({ yearsExperience: Math.max(0, Math.min(70, Number(e.target.value) || 0)) })}
                className="h-11"
              />
            </div>
          )}
          {/* اللقب المهني — ثلاثي اللغة */}
          <TriInput langs={TRI3}
            label={t("acc.title")}
            value={triFrom(value as Record<string, unknown>, "title")}
            onChange={(v) => upd({ ...flattenTri("title", v) } as Partial<Account> & { password?: string })}
          />
          <div className="space-y-2">
            <Label>{t("acc.langs")}</Label>
            <div className="flex flex-wrap gap-4 pt-1">
              {[
                { k: "ar", label: "العربية" },
                { k: "fr", label: "Français" },
                { k: "en", label: "English" },
              ].map((l) => (
                <label key={l.k} className="flex items-center gap-2 text-sm cursor-pointer">
                  <Checkbox checked={(value?.langs || ["ar"]).includes(l.k)} onCheckedChange={() => toggleLang(l.k)} />
                  {l.label}
                </label>
              ))}
            </div>
          </div>
          {/* التخصصات المرتبطة بالأخصائي/المكوّن — من القائمة الدائمة + إضافات الإدارة */}
          {specialtyRows.length > 0 && (
            <div className="space-y-2">
              <Label>{t("acc.linkSpecialties")}</Label>
              <div className="flex flex-wrap gap-2 rounded-xl border bg-card/40 p-3">
                {specialtyRows.map((sp) => {
                  const checked = (value?.specialties || []).includes(sp._id);
                  const name = triName(sp, lang);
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
                      <Checkbox checked={checked} onCheckedChange={() => toggleSpecialty(sp._id)} />
                      {name}
                      {sp.builtin && <span className="text-[9px] opacity-60" title={t("acc.builtinStar")}>★</span>}
                    </label>
                  );
                })}
              </div>
            </div>
          )}
          {/* ★ v3.12: الخدمات التي يجيدها الأخصائي — العميل يختار من بينها عند الحجز */}
          {value?.role === "specialist" && serviceRows.length > 0 && (
            <div className="space-y-2">
              <Label>{t("acc.linkServices")}</Label>
              <div className="flex flex-wrap gap-2 rounded-xl border bg-card/40 p-3">
                {serviceRows.map((sv) => {
                  const checked = (value?.serviceIds || []).includes(sv._id);
                  const name = pickTri(sv as unknown as Record<string, unknown>, "title", lang) || sv.title;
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
                      <Checkbox checked={checked} onCheckedChange={() => toggleService(sv._id)} />
                      <span aria-hidden="true">{sv.icon || "✨"}</span>
                      {name}
                    </label>
                  );
                })}
              </div>
              <p className="text-[11px] leading-relaxed text-muted-foreground">{t("acc.linkServicesHint")}</p>
            </div>
          )}
          {/* ساعات الاستقبال — للأخصائي فقط (المكوّن لا يستقبل مواعيد أصلاً ★ v3.11) */}
          {value?.role === "specialist" && (
            <div className="space-y-2">
              <Label>{t("acc.weeklyHours")}</Label>
              <WeekHoursEditor value={value?.weeklyHours || {}} onChange={(v) => upd({ weeklyHours: v })} />
            </div>
          )}
          {/* ★ v3.31: إدارة ذاتية للتوفر — فتح/قفل تعديل الأوقات من ملف الأخصائي */}
          {value?.role === "specialist" && (
            <label className="flex items-center justify-between gap-3 rounded-xl border p-3">
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{t("acc.selfSchedule")}</span>
                <span className="block text-[11px] leading-relaxed text-muted-foreground">{t("acc.selfScheduleHint")}</span>
              </span>
              <Switch checked={value?.allowSelfSchedule !== false} onCheckedChange={(v) => upd({ allowSelfSchedule: v })} />
            </label>
          )}
          {/* ★ v3.36: صلاحية تغيير الموعد من طرف الأخصائي — تفتح/تغلق زر «تغيير موعد» في صفحة مواعيدي
              المفتاح يعرض الصلاحية الفعلية (null تُستنبط من isExternal) والحفظ يثبت قيمة صريحة */}
          {value?.role === "specialist" && (
            <label className="flex items-center justify-between gap-3 rounded-xl border p-3">
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{t("acc.allowReschedule")}</span>
                <span className="block text-[11px] leading-relaxed text-muted-foreground">{t("acc.allowRescheduleHint")}</span>
              </span>
              <Switch
                checked={value?.allowReschedule === true || (value?.allowReschedule == null && value?.isExternal !== true)}
                onCheckedChange={(v) => upd({ allowReschedule: v })}
              />
            </label>
          )}
          {/* ★ v3.31: شارة «أخصائي من خارج المركز» — للإدارة فقط ولا تُنشر للزوار */}
          {value?.role === "specialist" && (
            <label className="flex items-center justify-between gap-3 rounded-xl border p-3">
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{t("acc.isExternal")}</span>
                <span className="block text-[11px] leading-relaxed text-muted-foreground">{t("acc.isExternalHint")}</span>
              </span>
              <Switch checked={value?.isExternal === true} onCheckedChange={(v) => upd({ isExternal: v })} />
            </label>
          )}
          {/* ★ v3.34: معلومات استلام المستحقات — يملؤها الأخصائي من ملفه، وتصححها الإدارة عند الحاجة (للإدارة فقط) */}
          {value?.role === "specialist" && !isAssistant && (
            <div className="space-y-3 rounded-xl border border-primary/15 bg-primary/[0.04] p-3">
              <Label className="flex items-center gap-1.5">
                <Wallet className="h-3.5 w-3.5 text-primary" />
                {t("acc.paymentAdminLabel")}
              </Label>
              <p className="text-[11px] leading-relaxed text-muted-foreground">{t("prof.paymentNote")}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className="text-xs">{t("acc.paymentRip")}</Label>
                  <Input
                    dir="ltr" inputMode="numeric" maxLength={24}
                    value={value?.paymentRip || ""}
                    onChange={(e) => upd({ paymentRip: e.target.value })}
                    placeholder="00234567890123456789"
                    className="h-11 text-start tabular-nums"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">{t("acc.paymentCcp")}</Label>
                  <Input
                    dir="ltr" maxLength={16}
                    value={value?.paymentCcp || ""}
                    onChange={(e) => upd({ paymentCcp: e.target.value })}
                    placeholder="0012345678/34"
                    className="h-11 text-start tabular-nums"
                  />
                </div>
              </div>
              <p className="text-[10.5px] leading-relaxed text-muted-foreground">{t("prof.paymentRipHint")} — {t("prof.paymentCcpHint")}</p>
            </div>
          )}
        </>
      )}

      {value?.role === "client" && (
        <>
          {/* ★ v3.24.2: تاريخ ميلاد العميل بدل السن اليدوي — السن تُحسب لحظياً وتُحدَّث ذاتياً كل سنة */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-primary/15 bg-primary/[0.04] p-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">
                <Cake className="h-3.5 w-3.5 text-primary" />
                {t("client.birthDate")}
              </Label>
              <Input
                type="date"
                min={`${new Date().getFullYear() - 120}-01-01`}
                max={new Date().toISOString().slice(0, 10)}
                value={value?.birthDate || ""}
                onChange={(e) => upd({ birthDate: e.target.value })}
                className="h-11 tabular-nums"
                aria-label={t("client.birthDate")}
              />
              {ageFromBirth(value?.birthDate) !== null && (
                <p className="text-[11px] font-bold text-primary">
                  {t("client.ageComputed")}: {ageFromBirth(value?.birthDate)} {t("client.yearsUnit")}
                  <span className="text-muted-foreground"> — {t("client.ageAuto")}</span>
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">
                <UserRound className="h-3.5 w-3.5 text-primary" />
                {t("client.gender")}
              </Label>
              <Select
                value={value?.gender || "none"}
                onValueChange={(v) => upd({ gender: v === "none" ? null : (v as "male" | "female") })}
              >
                <SelectTrigger className="h-11" aria-label={t("client.gender")}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t("client.genderSelect")}</SelectItem>
                  <SelectItem value="male">{t("client.male")}</SelectItem>
                  <SelectItem value="female">{t("client.female")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground sm:col-span-2">{t("client.ageGenderNote")}</p>
          </div>
          {/* ★ v3.19: زمرة الدم — تضيفها/تعدّلها الإدارة (والمساعد عبر نفس النموذج) */}
          <div className="space-y-2">
            <Label className="flex items-center gap-1.5">
              <Droplet className="h-3.5 w-3.5 text-primary" />
              {t("blood.title")}
            </Label>
            <Select
              value={value?.bloodType || "none"}
              onValueChange={(v) => upd({ bloodType: v === "none" ? null : v })}
            >
              <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">{t("common.none")}</SelectItem>
                {BLOOD_TYPES.map((bt) => (
                  <SelectItem key={bt} value={bt} dir="ltr" className="font-bold">{bt}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>{t("acc.assignSpecialist")}</Label>
            <Select value={value?.assignedSpecialistId || "none"} onValueChange={(v) => upd({ assignedSpecialistId: v === "none" ? null : v })}>
              <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">{t("common.none")}</SelectItem>
                {specialists.map((s) => (
                  <SelectItem key={s._id} value={s._id}>{s.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </>
      )}

      <TriTextarea langs={TRI3}
        label={t("acc.bio")}
        value={triFrom(value as Record<string, unknown>, "bio")}
        onChange={(v) => upd({ ...flattenTri("bio", v) } as Partial<Account> & { password?: string })}
        rows={2}
      />
      <div className="space-y-2">
        <Label>{t("common.uploadImage")}</Label>
        <ImageInput value={value?.photoBase64 || ""} onChange={(v) => upd({ photoBase64: v })} label={t("common.uploadImage")} maxWidth={400} />
      </div>

      {!isNew && (
        <label className="flex items-center justify-between rounded-xl border p-3">
          <span className="text-sm font-semibold">{t("common.active")}</span>
          <Switch checked={value?.active !== false} onCheckedChange={(v) => upd({ active: v })} />
        </label>
      )}
      <Button onClick={save} disabled={busy} className="w-full h-12 rounded-xl text-base">
        {busy ? t("common.saving") : t("common.save")}
      </Button>
    </div>
  );
}
