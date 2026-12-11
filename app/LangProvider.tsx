"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Chevron, Tick } from "./icons";
import { DEFAULT_LANG, LANGS, isRtl, pickStartLang, translate, type Lang, type Localized, type MsgKey } from "@/lib/i18n";
import { entrySource, track } from "@/lib/track";

const KEY = "vton.lang";
const TAB_KEY = "vton.tabLang"; // 이 탭에서 쓰는 언어(sessionStorage). 지도 앱 lan으로 연 탭을 새로고침해도 그 언어가 유지되게

type Ctx = { lang: Lang; setLang: (l: Lang) => void; t: (k: MsgKey) => string; pick: (v: Localized) => string };
const LangContext = createContext<Ctx | null>(null);

export function LangProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(DEFAULT_LANG);

  // 첫 언어 고르기 (lib/i18n.ts pickStartLang 참고)
  //  1) 같은 탭 새로고침·뒤로 가기: 이 탭에서 쓰던 언어(사용자가 시트로 바꾼 것 포함)
  //  2) 지도 앱(하동 관광 앱)이 붙여 준 ?lan= (en·ja·zh) → 저장된 언어보다 우선
  //  3) 우리 링크의 ?lang=
  //  4) 지도 앱에서 왔는데 lan 없음 → 한국어 (지도 앱 규칙: lan 없음 = 한국어)
  //  5) 지난번에 직접 고른 언어(localStorage) > 휴대폰·브라우저 언어 > 한국어
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    let saved: string | null = null, tab: string | null = null;
    try { saved = localStorage.getItem(KEY); } catch {}
    try { tab = sessionStorage.getItem(TAB_KEY); } catch {}
    let navType = "navigate";
    try { navType = (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.type ?? "navigate"; } catch {}
    const l = pickStartLang({
      lan: q.get("lan"),
      lang: q.get("lang"),
      fromMap: entrySource() === "map",
      tab: navType === "navigate" ? null : tab,
      saved,
      device: navigator.languages?.length ? navigator.languages : [navigator.language],
    });
    setLangState(l);
    // 이용 통계: 앱 진입 (주소를 새로 열 때 한 번. 앱 안 이동은 다시 세지 않는다)
    if (!/^\/(admin|qr)/.test(location.pathname)) track("visit", { lang: l, path: location.pathname, src: entrySource() });
  }, []);

  useEffect(() => {
    try { sessionStorage.setItem(TAB_KEY, lang); } catch {}
    document.documentElement.lang = lang;
    document.documentElement.dir = isRtl(lang) ? "rtl" : "ltr";
  }, [lang]);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try { localStorage.setItem(KEY, l); } catch {}
  }, []);
  const t = useCallback((k: MsgKey) => translate(lang, k), [lang]);
  const pick = useCallback((v: Localized) => v[lang], [lang]);

  return <LangContext.Provider value={{ lang, setLang, t, pick }}>{children}</LangContext.Provider>;
}

export function useLang() {
  const c = useContext(LangContext);
  if (!c) throw new Error("LangProvider가 필요해요");
  return c;
}

/** 헤더 오른쪽 언어 버튼. 누르면 아래에서 시트가 올라와 지원 언어(10개) 중 하나를 고른다. 언어가 늘어도 헤더에는 버튼 하나만 둔다. */
export function LangSwitch() {
  const { lang, setLang, t } = useLang();
  const [open, setOpen] = useState(false);
  const cur = LANGS.find((l) => l.id === lang)!;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <>
      <button className="lang-btn" aria-label={`${t("lang.title")}: ${cur.name}`} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {cur.code}<Chevron size={16} />
      </button>
      {open && (
        <div className="sheet-dim" onClick={() => setOpen(false)}>
          <div className="sheet" role="dialog" aria-modal="true" aria-label={t("lang.title")} onClick={(e) => e.stopPropagation()}>
            <div className="handle" />
            <h2>{t("lang.title")}</h2>
            {LANGS.map((l) => (
              <button key={l.id} className="opt" lang={l.id} aria-pressed={lang === l.id} onClick={() => { setLang(l.id); setOpen(false); }}>
                <span>{l.name}</span>
                <small>{l.code}</small>
                {lang === l.id ? <Tick /> : <i style={{ width: 20 }} />}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

/** 잠깐 떴다 사라지는 알림. 눌리지 않고(pointer-events: none) 2.4초 뒤 사라진다. */
export function useToast() {
  const [msg, setMsg] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const show = useCallback((m: string) => {
    setMsg(m);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMsg(null), 2400);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  const node = msg ? <div className="toast" role="status">{msg}</div> : null;
  return [show, node] as const;
}
