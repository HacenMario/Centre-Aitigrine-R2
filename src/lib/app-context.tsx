"use client";
/**
 * مركز أيت تقرين — سياق التطبيق العام (v3)
 * اللغة (ar/fr/en) + حجم النص + المستخدم + إعدادات المركز + الإخفاء السريع
 * ★ الجديد v3: التنقل الداخلي (view/navigate) مصدر وحيد للحقيقة —
 *   الهيدر والقائمة الجانبية والفوتر والشعار كلها تتنقل عبر useApp().navigate
 *   (يقتل جذرياً أخطاء "النقر على القائمة الجانبية لا يفعل شيئاً" و"الشعار لا يوجه للرئيسية")
 * الجلسة: توكن في localStorage (نمط طمأنينة) + مزامنة عند الإقلاع عبر /api/auth/me
 */
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { ar, fr, en, tr, es } from "./dicts";
import type { ViewKey, Navigate } from "./nav";
import { isHidden as qhIsHidden, setHidden as qhSetHidden } from "./quick-hide";
import {
  clearSession,
  getStoredUser,
  getToken,
  installAuthFetch,
  setStoredUser,
  setToken,
} from "./client-api";

export type Lang = "ar" | "fr" | "en" | "tr" | "es";
export type Me = {
  _id: string;
  name: string;
  phone: string;
  role: "admin" | "assistant" | "specialist" | "trainer" | "client";
  specialty?: "psychological" | "art_therapy" | "both";
  langs?: string[];
  title?: string;
  titleFr?: string;
  titleEn?: string;
  bio?: string;
  bioFr?: string;
  bioEn?: string;
  yearsExperience?: number;
  /** ★ v3.23: نسبة الأخصائي من كل جلسة (%) — تظهر له في صفحة أرباحه */
  commissionRate?: number;
  specialties?: string[];
  /** ★ v3.12: الخدمات التي يجيدها الأخصائي (معرفات) */
  serviceIds?: string[];
  photoBase64?: string;
  weeklyHours?: Record<string, string[]>;
  assignedSpecialistId?: string | null;
  /** ★ v3.19: زمرة الدم — تظهر في ملف العميل وتضبطها الإدارة/المساعد */
  bloodType?: string | null;
  /** ★ v3.24.2: تاريخ الميلاد الكامل — السن تُحسب لحظياً وتُحدَّث ذاتياً كل سنة */
  birthDate?: string;
  /** ★ v3.24.1: سن وجنس العميل — يرى ويعدّلهما العميل من ملفه الشخصي */
  age?: number | null;
  gender?: "male" | "female" | null;
  /** ★ v3.24: نظام أجر الأخصائي — يظهر في صفحة الأرباح */
  payModel?: "commission" | "salary";
  salaryAmount?: number;
  /** ★ v3.31: أخصائي من خارج المركز — شارة للإدارة فقط في صفحة الأخصائيين */
  isExternal?: boolean;
  /** ★ v3.31: إدارة ذاتية للتوفر — الأخصائي يعدّل أوقاته من ملفه إن لم تقفلها الإدارة */
  allowSelfSchedule?: boolean;
  /** ★ v3.36: صلاحية تغيير الموعد من طرف الأخصائي — تحكمها الإدارة (زر «تغيير موعد» في مواعيدي) */
  allowReschedule?: boolean | null;
  active?: boolean;
} | null;

export type TriCat = { ar: string; fr: string; en: string; tr?: string; es?: string };
export type DayHours = { start: string; end: string; closed: boolean };

export type CenterSettings = {
  centerName: string;
  centerNameFr: string;
  centerNameEn: string;
  /** ★ v3.10: تركي/إسباني — كل حقول الواجهة بخمس لغات */
  centerNameTr: string;
  centerNameEs: string;
  tagline: string;
  taglineFr: string;
  taglineEn: string;
  taglineTr: string;
  taglineEs: string;
  aboutShort: string;
  aboutShortFr: string;
  aboutShortEn: string;
  aboutShortTr: string;
  aboutShortEs: string;
  phone: string;
  whatsapp: string;
  email: string;
  address: string;
  addressFr: string;
  addressEn: string;
  addressTr: string;
  addressEs: string;
  lat: number;
  lng: number;
  /** رابط الموقع على خرائط Google — يوجه الزوار للمركز مباشرة من الفوتر وصفحة التواصل */
  mapsUrl: string;
  logoBase64: string;
  langFr: boolean;
  langEn: boolean;
  /** v3.8.1: التركية والإسبانية */
  langTr: boolean;
  langEs: boolean;
  options: {
    specialties: string[];
    /** v3.5: التصنيفات ثلاثية اللغة — { ar, fr, en } */
    serviceCategories: TriCat[];
    courseCategories: TriCat[];
    slotMinutes: number;
    dayStart: string;
    dayEnd: string;
    /** v3.5: أوقات كل يوم من الأسبوع — "0" = الأحد … "6" = السبت */
    dayHours: Record<string, DayHours>;
  };
  social: {
    facebook: string;
    instagram: string;
    tiktok: string;
    youtube: string;
    telegram: string;
  };
  sliderMedia: { type: "image" | "video"; url?: string; data?: string; title: string }[];
};

const dicts: Record<Lang, Record<string, string>> = { ar, fr, en, tr, es };
/** الوصول للقواميس من الخارج (enable-push ومكوّنات خارج مزوّد السياق) */
export { dicts };

type Ctx = {
  lang: Lang;
  setLang: (l: Lang) => void;
  /** ترجمة مع دعم القيم المُدرجة: t("doc.presenceBody", { date }) */
  t: (k: string, params?: Record<string, string | number>) => string;
  dir: "rtl" | "ltr";
  fontScale: number;
  fontUp: () => void;
  fontDown: () => void;
  me: Me;
  setMe: (m: Me) => void;
  /** تسجيل جلسة كاملة (نمط طمأنينة): يحفظ المستخدم والتوكن معاً */
  setSession: (m: Me, token: string) => void;
  /** خروج كامل: يمسح التوكن والمستخدم محلياً */
  logout: () => void;
  settings: CenterSettings | null;
  refreshSettings: () => Promise<void>;
  hidden: boolean;
  setHidden: (v: boolean) => void;
  ready: boolean;
  /** الصفحة الحالية (تطبيق صفحة واحدة) */
  view: ViewKey;
  viewId?: string;
  /** ★ v3.13: عدّاد التنقّل — يزداد مع كل تنقّل (حتى لنفس الصفحة/المعرّف)
   *  ليعاد إطلاق التأثيرات المعتمدة عليه مثل فتح نافذة الحجز من بطاقة أخصائي */
  navSeq: number;
  /** التنقل الداخلي — يعمل من أي مكوّن دون تمرير خصائص */
  navigate: Navigate;
};

const AppCtx = createContext<Ctx | null>(null);

const DEFAULT_SETTINGS: CenterSettings = {
  centerName: "مركز أيت تقرين",
  centerNameFr: "",
  centerNameEn: "",
  centerNameTr: "",
  centerNameEs: "",
  tagline: "",
  taglineFr: "",
  taglineEn: "",
  taglineTr: "",
  taglineEs: "",
  aboutShort: "",
  aboutShortFr: "",
  aboutShortEn: "",
  aboutShortTr: "",
  aboutShortEs: "",
  phone: "",
  whatsapp: "",
  email: "",
  address: "",
  addressFr: "",
  addressEn: "",
  addressTr: "",
  addressEs: "",
  lat: 36.7538,
  lng: 3.0588,
  mapsUrl: "",
  logoBase64: "",
  langFr: true,
  langEn: true,
  langTr: true,
  langEs: true,
  options: {
    specialties: [],
    serviceCategories: [],
    courseCategories: [],
    slotMinutes: 60,
    dayStart: "09:00",
    dayEnd: "17:00",
    dayHours: {},
  },
  social: { facebook: "", instagram: "", tiktok: "", youtube: "", telegram: "" },
  sliderMedia: [],
};

/** قراءة الصفحة من عنوان الرابط (?view=...) — للروابط المباشرة وزر الرجوع */
function viewFromUrl(): { view: ViewKey; id?: string } {
  try {
    const sp = new URLSearchParams(window.location.search);
    const v = sp.get("view") as ViewKey | null;
    const id = sp.get("id") || undefined;
    if (v) return { view: v, id };
  } catch {}
  return { view: "home" };
}

/** آخر صفحة زارها المستخدم في جلسة التبويب الحالية —
 *  عند تحميل الصفحة يبقى المستخدم في نفس الصفحة/النافذة لا يعاد للرئيسية */
function lastView(): { view: ViewKey; id?: string } | null {
  try {
    const raw = sessionStorage.getItem("ait_last_view");
    if (!raw) return null;
    const p = JSON.parse(raw) as { view: ViewKey; id?: string };
    if (p && p.view && typeof p.view === "string") return { view: p.view, id: p.id };
  } catch {}
  return null;
}

/** كتابة الصفحة في العنوان دون إعادة تحميل */
function pushUrl(view: ViewKey, id?: string, replace = false) {
  try {
    const url = view === "home" && !id ? "/" : `/?view=${view}${id ? `&id=${id}` : ""}`;
    if (replace) window.history.replaceState({ view, id }, "", url);
    else window.history.pushState({ view, id }, "", url);
  } catch {}
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>("ar");
  const [fontScale, setFontScale] = useState(1);
  const [me, setMeState] = useState<Me>(null);
  const [settings, setSettings] = useState<CenterSettings | null>(null);
  const [hidden, setHiddenState] = useState(false);
  const [ready, setReady] = useState(false);
  const [{ view, id: viewId }, setNav] = useState<{ view: ViewKey; id?: string }>({ view: "home" });
  /* ★ v3.13: عدّاد التنقّل — يزداد مع كل حدث تنقّل فعلي */
  const [navSeq, setNavSeq] = useState(0);

  /* تركيب غلاف fetch الموحّد + استرجاع الجلسة واللغة من التخزين المحلي */
  useEffect(() => {
    installAuthFetch();
    /* ★ v3.8: تسجيل Service Worker عند الإقلاع مباشرة — وضع عدم الاتصال يعمل من أول زيارة
       (التسجيل وحده لا يطلب أي إذن — إشعارات Push تبقى اختيارية كما كانت) */
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    try {
      const l = localStorage.getItem("ait_lang") as Lang | null;
      if (l && ["ar", "fr", "en", "tr", "es"].includes(l)) setLangState(l);
      /* ★ v3.35: المستوى الثاني لحجم الخط هو الافتراضي للموقع — ولكل مستخدم تغييره
         (A-/A+) فيُحفظ آخر قرار في جهازه ويُستعاد عند كل زيارة */
      const f = parseFloat(localStorage.getItem("ait_font") || "1.1");
      if (f >= 0.8 && f <= 1.4) setFontScale(f);
    } catch {}
    /* ★ v3.8: دخول Google — العودة من الموافقة تحمل التوكن في الرابط ?gtoken=...
       نحفظه فوراً وننظف الرابط، ثم مزامنة الجلسة الاعتيادية تدخل الحساب تلقائياً */
    try {
      const sp = new URLSearchParams(window.location.search);
      const gt = sp.get("gtoken");
      const gauth = sp.get("gauth");
      if (gt && gt.includes(".")) {
        setToken(gt);
        sessionStorage.setItem("ait_gauth_welcome", "1");
        sp.delete("gtoken");
        sp.delete("gauth");
        const clean = window.location.pathname + (sp.toString() ? `?${sp}` : "");
        window.history.replaceState({}, "", clean);
      } else if (gauth) {
        sessionStorage.setItem("ait_gauth_error", gauth);
        sp.delete("gauth");
        const clean = window.location.pathname + (sp.toString() ? `?${sp}` : "");
        window.history.replaceState({}, "", clean);
      }
    } catch {}
    const saved = getStoredUser<Me>();
    if (saved && getToken()) setMeState(saved);
    /* روابط مباشرة: ?view=login إلخ — وإلا نعيد المستخدم لآخر صفحة زارها */
    const initial = viewFromUrl();
    if (initial.view !== "home") {
      setNav(initial);
      try { sessionStorage.setItem("ait_last_view", JSON.stringify(initial)); } catch {}
    } else {
      const lv = lastView();
      if (lv && lv.view !== "home") {
        setNav(lv);
        pushUrl(lv.view, lv.id, true);
      }
    }
    /* الإخفاء السريع يبقى مفروضاً عند تحديث الصفحة (جلسة التبويب الحالية) */
    setHiddenState(qhIsHidden());
  }, []);

  /* تطبيق الاتجاه وحجم الخط */
  useEffect(() => {
    const dir = lang === "ar" ? "rtl" : "ltr";
    document.documentElement.setAttribute("dir", dir);
    document.documentElement.setAttribute("lang", lang);
    document.documentElement.style.fontSize = `${16 * fontScale}px`;
  }, [lang, fontScale]);

  /* زر رجوع المتصفح يعمل مع التنقل الداخلي */
  useEffect(() => {
    const onPop = () => { setNav(viewFromUrl()); setNavSeq((n) => n + 1); };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  /* جلب الإعدادات */
  const refreshSettings = useCallback(async () => {
    try {
      const r = await fetch("/api/settings", { cache: "no-store" });
      if (r.ok) {
        const j = await r.json();
        const s = { ...DEFAULT_SETTINGS, ...j.settings } as CenterSettings;
        /* حماية إضافية: تطبيع التصنيفات وأوقات الأسبوع مهما كان شكلها */
        s.options = { ...DEFAULT_SETTINGS.options, ...(s.options || {}) };
        s.options.serviceCategories = (s.options.serviceCategories || []).map((c: unknown) =>
          typeof c === "string" ? { ar: c, fr: "", en: "" } : (c as TriCat)
        );
        s.options.courseCategories = (s.options.courseCategories || []).map((c: unknown) =>
          typeof c === "string" ? { ar: c, fr: "", en: "" } : (c as TriCat)
        );
        s.options.dayHours = s.options.dayHours || {};
        setSettings(s);
      }
    } catch {}
  }, []);

  /* مزامنة الجلسة مع الخادم عند الإقلاع: توكن صالح → بيانات حية؛ مرفوض → مسح نظيف */
  useEffect(() => {
    (async () => {
      if (getToken()) {
        try {
          const r = await fetch("/api/auth/me", { cache: "no-store" });
          if (r.ok) {
            const j = await r.json();
            if (j.user) {
              setMeState(j.user);
              setStoredUser(j.user);
            } else {
              clearSession();
              setMeState(null);
            }
          } else {
            clearSession();
            setMeState(null);
          }
        } catch {}
      } else {
        setMeState(null);
      }
      await refreshSettings();
      setReady(true);
    })();
  }, [refreshSettings]);

  const setMe = useCallback((m: Me) => {
    setMeState(m);
    setStoredUser(m);
    if (!m) setToken("");
  }, []);

  const setSession = useCallback((m: Me, token: string) => {
    setToken(token);
    setStoredUser(m);
    setMeState(m);
  }, []);

  const logout = useCallback(() => {
    clearSession();
    setMeState(null);
  }, []);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem("ait_lang", l);
    } catch {}
  }, []);

  const fontUp = useCallback(() => {
    setFontScale((f) => {
      const n = Math.min(1.4, +(f + 0.1).toFixed(1));
      try {
        localStorage.setItem("ait_font", String(n));
      } catch {}
      return n;
    });
  }, []);

  const fontDown = useCallback(() => {
    setFontScale((f) => {
      const n = Math.max(0.8, +(f - 0.1).toFixed(1));
      try {
        localStorage.setItem("ait_font", String(n));
      } catch {}
      return n;
    });
  }, []);

  const t = useCallback(
    (k: string, params?: Record<string, string | number>) => {
      const d = dicts[lang] || ar;
      let s: string = d[k] || ar[k] || k;
      if (params) {
        for (const [p, v] of Object.entries(params)) {
          s = s.split(`{${p}}`).join(String(v));
        }
      }
      return s;
    },
    [lang]
  );

  /** الإخفاء السريع — يُحفظ في جلسة التبويب (يبقى بعد التحديث، يزول بإغلاق التبويب) */
  const setHidden = useCallback((v: boolean) => {
    qhSetHidden(v);
    setHiddenState(v);
  }, []);

  /** التنقل الداخلي — ينقل ويصعد للأعلى ويحدّث العنوان (SPA كامل) */
  const navigate = useCallback<Navigate>((v, id) => {
    setNav({ view: v, id });
    setNavSeq((n) => n + 1); /* ★ v3.13 */
    pushUrl(v, id);
    try {
      sessionStorage.setItem("ait_last_view", JSON.stringify({ view: v, id }));
    } catch {}
    try {
      window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    } catch {
      window.scrollTo(0, 0);
    }
  }, []);

  /* رسالة من Service Worker: الضغط على إشعار الجهاز ينقل للموضع المناسب داخل التطبيق */
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    const onMsg = (e: MessageEvent) => {
      const d = e.data as { type?: string; view?: ViewKey; id?: string } | null;
      if (d && d.type === "ait-navigate" && d.view) {
        setNav({ view: d.view as ViewKey, id: d.id });
        setNavSeq((n) => n + 1); /* ★ v3.13 */
        pushUrl(d.view as ViewKey, d.id);
        try {
          sessionStorage.setItem("ait_last_view", JSON.stringify({ view: d.view, id: d.id }));
        } catch {}
        try {
          window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
        } catch {
          window.scrollTo(0, 0);
        }
      }
    };
    navigator.serviceWorker.addEventListener("message", onMsg);
    return () => navigator.serviceWorker.removeEventListener("message", onMsg);
  }, []);

  const value = useMemo<Ctx>(
    () => ({
      lang,
      setLang,
      t,
      dir: lang === "ar" ? "rtl" : "ltr",
      fontScale,
      fontUp,
      fontDown,
      me,
      setMe,
      setSession,
      logout,
      settings,
      refreshSettings,
      hidden,
      setHidden,
      ready,
      view,
      viewId,
      navSeq,
      navigate,
    }),
    [lang, setLang, t, fontScale, fontUp, fontDown, me, setMe, setSession, logout, settings, refreshSettings, hidden, ready, view, viewId, navSeq, navigate]
  );

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

export function useApp(): Ctx {
  const c = useContext(AppCtx);
  if (!c) throw new Error("useApp outside provider");
  return c;
}
