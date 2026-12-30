import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { findVideo, type Group } from "@/lib/videos";
import { readStats, settlePending, statsEnabled, type Stats } from "@/lib/stats";
import { checkOtp, otpEnabled, seal, SESSION_HOURS, unseal } from "@/lib/adminAuth";

// 운영 대시보드 (관광공사 성과 보고용). 앱 어디에도 링크가 없고 주소(/admin)를 직접 넣어 들어온다.
// 로그인: 아이디 + 비밀번호. DB(vton_admin)에는 "아이디:비밀번호"의 sha256 해시만 있다.
//   + 2단계 인증(OTP 6자리): 환경변수 VTON_ADMIN_TOTP 가 있으면 켜진다. 자세한 건 lib/adminAuth.ts.
//   새 계정: insert into vton_admin(token_hash, note) values (encode(sha256(convert_to('아이디:비밀번호','UTF8')),'hex'), '메모');
// 사람 수 = 서로 다른 기기 수(기기마다 만든 익명 번호). 날짜·시간은 한국 시간.
export const metadata: Metadata = { title: "운영 대시보드", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const COOKIE = "vton_admin";
const ymd = (d: Date) => new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
const isDate = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
// KPI 집계 시작일: 정식 오픈(생성 열림)일. 그 전 기록(시험·점검)은 보고 숫자에 넣지 않는다 (오너 2026-11-22).
const KPI_START = "2026-11-30";
const atLeast = (d: string) => (d < KPI_START ? KPI_START : d);

async function login(form: FormData) {
  "use server";
  const id = String(form.get("id") ?? "").trim();
  const pw = String(form.get("pw") ?? "");
  if (otpEnabled() && !checkOtp(id, String(form.get("otp") ?? ""))) {
    await new Promise((r) => setTimeout(r, 1000)); // 번호 맞히기 시도를 느리게
    redirect("/admin?login=fail");
  }
  (await cookies()).set(COOKIE, seal(`${id}:${pw}`), { httpOnly: true, secure: true, sameSite: "strict", path: "/admin", maxAge: SESSION_HOURS * 3600 });
  redirect("/admin");
}
async function logout() {
  "use server";
  (await cookies()).delete({ name: COOKIE, path: "/admin" });
  redirect("/admin");
}

const SRC: Record<string, string> = { direct: "주소 직접 입력", map: "AI 관광집사(지도) 연계", link: "다른 사이트 링크" };
const LANG: Record<string, string> = { ko: "한국어", en: "영어", zh: "중국어(간체)", "zh-Hant": "중국어(번체)", ja: "일본어", vi: "베트남어", th: "태국어", id: "인도네시아어", es: "스페인어", ar: "아랍어" };
const OS: Record<string, string> = { ios: "iPhone", android: "안드로이드", other: "PC·기타" };
const APP: Record<string, string> = { kakao: "카카오톡", naver: "네이버", meta: "인스타·페북", line: "라인", wechat: "위챗" };
const PLACE: Record<Group, string> = { market: "화개장터", river: "섬진강", tea: "녹차밭", simni: "십리벚꽃길" };
const FAIL: Record<string, string> = { network: "사용자 인터넷 끊김", safety: "사진 안전 검사 걸림", generic: "기타 일시 오류", timeout: "시간 초과", closed: "오픈 전 시도", photo: "사진 문제", selfie: "셀카 없음·잘못됨", consent: "동의 누락", length: "사진 용량 초과", config: "서버 설정 오류", video: "영상 정보 오류", role: "역할 선택 오류" };
// 사용자 쪽 원인(사용자 인터넷, 사용자가 올린 사진·입력 문제, 오픈 전 시도). 그 밖(서버 오류·시간 초과 등)은 서비스 쪽 원인으로 센다.
const USER_SIDE = new Set(["network", "safety", "photo", "selfie", "consent", "length", "closed", "role"]);

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; login?: string }> }) {
  const sp = await searchParams;
  const raw = (await cookies()).get(COOKIE)?.value;
  const key = unseal(raw) ?? undefined;
  const today = ymd(new Date());
  const from = atLeast(isDate(sp.from) ? sp.from! : KPI_START);
  const to = atLeast(isDate(sp.to) ? sp.to! : today);

  if (!statsEnabled && process.env.VTON_MOCK !== "1") return <Shell><p>통계 DB 연결 설정(VTON_STATS_URL, VTON_STATS_KEY)이 없는 배포입니다. 운영 주소에서 열어 주세요.</p></Shell>;
  let stats = key ? await readStats(key, from, to) : "denied";
  // 만드는 동안 앱을 닫아 완성 기록이 없는 작업을 fal 상태로 채우고 다시 읽는다 (셀카 접수 ↔ 완성이 맞도록)
  if (typeof stats === "object" && key && (await settlePending(stats.pending))) stats = await readStats(key, from, to);
  if (stats === "denied") return <Login wrong={!!key || sp.login === "fail"} otp={otpEnabled()} />;
  if (stats === "error") return <Shell><p>통계를 불러오지 못했어요. 잠시 뒤 새로고침해 주세요.</p></Shell>;
  return <Dashboard s={stats} from={from} to={to} today={today} />;
}

function Login({ wrong, otp }: { wrong: boolean; otp: boolean }) {
  return (
    <Shell narrow>
      <form action={login} className="login">
        <h2>관리자 로그인</h2>
        {wrong && <p className="warn">{otp ? "아이디, 비밀번호 또는 인증번호가 맞지 않아요." : "아이디 또는 비밀번호가 맞지 않아요."}</p>}
        <label>아이디<input name="id" autoComplete="username" required /></label>
        <label>비밀번호<input name="pw" type="password" autoComplete="current-password" required /></label>
        {otp && <label>인증번호 (OTP 6자리)<input name="otp" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" placeholder="인증 앱의 6자리 숫자" required /></label>}
        <button className="btn">로그인</button>
      </form>
    </Shell>
  );
}

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "-");

function Dashboard({ s, from, to, today }: { s: Stats; from: string; to: string; today: string }) {
  const u = (e: string) => s.totals[e]?.u ?? 0;
  const n = (e: string) => s.totals[e]?.n ?? 0;
  const failN = n("failed") + n("submit_failed");
  const failRows = Object.entries(s.byFail ?? {}).sort((a, b) => b[1] - a[1]);
  const userFail = failRows.filter(([k]) => USER_SIDE.has(k));
  const svcFail = failRows.filter(([k]) => !USER_SIDE.has(k));
  const userFailN = userFail.reduce((a, [, v]) => a + v, 0);
  const svcFailN = failN - userFailN;
  const failText = (rows: [string, number][]) => (rows.length ? rows.map(([k, v]) => `${FAIL[k] ?? k} ${v}`).join(" · ") : "없음");
  const mapShare = pct(Math.min(s.bySrc.map ?? 0, u("visit")), u("visit"));
  const daysAgo = (k: number) => ymd(new Date(Date.now() - k * 86400_000));
  const quick = (label: string, f: string) => <a className="chip" data-on={from === f && to === today ? "1" : undefined} href={`?from=${f}&to=${today}`}>{label}</a>;
  const dayUsers = s.daily.reduce((a, d) => a + d.visit, 0);

  // 시도부터는 사람 수만 보인다 (오너 2026-12-04: 한 사람이 여러 번 해도 1명). 진입·재생만 횟수를 같이 보인다.
  const funnel: [string, string, number, number | null][] = [
    ["앱 진입", "지도 앱 등으로 서비스에 들어옴", u("visit"), n("visit")],
    ["장면 영상 재생", "홈 목록·장면 화면에서 하동 장면 영상이 자동 재생됨", u("view"), n("view")],
    ["「주인공 되기」 시도", "내 얼굴로 바꾸기를 누름", u("attempt"), null],
    ["개인정보 동의", "", u("consented"), null],
    ["셀카 접수", s.pending?.length ? `AI 생성 요청 · 결과 기록 없음 ${s.pending.length}편` : "AI 생성 요청", u("submitted"), null],
    ["AI 영상 완성", "내가 주인공인 영상이 만들어짐", u("generated"), null],
  ];

  const places = new Map<Group, { view: number; viewN: number; attempt: number; gen: number }>();
  for (const v of s.byVideo) {
    const g = findVideo(v.video)?.group;
    if (!g) continue;
    const p = places.get(g) ?? { view: 0, viewN: 0, attempt: 0, gen: 0 };
    p.view += v.view; p.viewN += v.viewN ?? v.view; p.attempt += v.attempt; p.gen += v.generatedN ?? 0;
    places.set(g, p);
  }
  const placeRows = [...places.entries()].sort((a, b) => b[1].viewN - a[1].viewN);

  const csv = [
    ["날짜", "진입 사용자", "진입 횟수", "영상 재생 사용자", "영상 재생 횟수", "생성 시도 사용자", "셀카 접수 사용자", "완성 사용자", "완성 영상(편)"].join(","),
    ...s.daily.map((d) => [d.d, d.visit, d.visitN ?? "", d.view, d.viewN ?? "", d.attempt, d.submitted, d.generated, d.generatedN ?? ""].join(",")),
    ["기간 합계(서로 다른 사용자)", u("visit"), n("visit"), u("view"), n("view"), u("attempt"), u("submitted"), u("generated"), n("generated")].join(","),
  ].join("\n");
  const href = "data:text/csv;charset=utf-8," + encodeURIComponent("﻿" + csv);

  return (
    <Shell>
      <div className="bar">
        <form className="range">
          <input type="date" name="from" defaultValue={from} min={KPI_START} aria-label="시작일" />
          <span>~</span>
          <input type="date" name="to" defaultValue={to} aria-label="종료일" />
          <button className="btn sub">조회</button>
        </form>
        <div className="chips">{quick("오늘", today)}{quick("최근 7일", atLeast(daysAgo(6)))}{quick("최근 30일", atLeast(daysAgo(29)))}{quick("오픈 이후 전체", KPI_START)}</div>
      </div>
      <p className="note">집계 기간 {from} ~ {to} · 정식 오픈 {KPI_START}부터 집계 · 사용자 수는 서로 다른 기기 수(익명, 개인정보 미수집)</p>

      <section className="kpis">
        <Kpi wide label="하동 장면 영상 재생" value={n("view")} unit="회" sub={`${u("view")}명이 재생 (홈·장면 자동 재생)`} />
        <Kpi label="이용자 수" value={u("visit")} unit="명" sub={`진입 ${n("visit").toLocaleString()}회 · 일별 연인원 ${dayUsers}명`} />
        <Kpi label="AI 주인공 영상 완성" value={n("generated")} unit="편" sub={`${u("generated")}명의 영상`} />
        <Kpi label="지도 앱 연계 유입" value={parseInt(mapShare) || 0} unit="%" sub={`AI 관광집사에서 넘어온 사용자 ${s.bySrc.map ?? 0}명`} />
        <Kpi label="평균 생성 시간" value={s.genSec ? Math.floor(s.genSec / 60) : 0} unit={`분 ${s.genSec ? s.genSec % 60 : 0}초`} sub={`서비스 성공률 ${pct(n("generated"), n("generated") + svcFailN)}`} />
      </section>

      <Card title="이용 단계별 사용자" sub="진입한 사람 중 몇 명이 다음 단계로 갔는지">
        <div className="funnel">
          {funnel.map(([label, note, users, times]) => (
            <div key={label} className="frow" title={`${label}: ${users}명${times != null ? `, ${times}회` : ""}`}>
              <div className="flabel">{label}{note && <small>{note}</small>}</div>
              <div className="track"><div className="fill" style={{ width: `${u("visit") ? (users / u("visit")) * 100 : 0}%` }} /></div>
              <div className="fnum"><b>{users}명</b><small>{times != null && `${times}회 · `}{pct(users, u("visit"))}</small></div>
            </div>
          ))}
        </div>
      </Card>

      <Card title="날짜별 이용 추이" sub="막대 = 그날 들어온 사용자, 숫자 = 진입 횟수" action={<a className="text-btn" href={href} download={`하동스토리-화개장터-운영통계-${from}_${to}.csv`}>엑셀(CSV) 받기</a>}>
        <Columns data={s.daily.map((d) => ({ k: d.d.slice(5).replace("-", "/"), v: d.visit, tip: `${d.d} · 사용자 ${d.visit}명 · 진입 ${d.visitN ?? "-"}회 · 완성 ${d.generatedN ?? d.generated}편`, label: String(d.visitN ?? d.visit) }))} />
        <table className="tbl">
          <thead><tr><th>날짜</th><th>진입(명/회)</th><th>재생(명/회)</th><th>시도</th><th>셀카</th><th>완성(명/편)</th></tr></thead>
          <tbody>
            {s.daily.length === 0 && <tr><td colSpan={7}>기록 없음</td></tr>}
            {s.daily.map((d) => <tr key={d.d}><td>{d.d}</td><td>{d.visit} / {d.visitN ?? "-"}</td><td>{d.view} / {d.viewN ?? "-"}</td><td>{d.attempt}</td><td>{d.submitted}</td><td>{d.generated} / {d.generatedN ?? "-"}</td></tr>)}
          </tbody>
        </table>
      </Card>

      <div className="two">
        <Card title="장소별 관심도" sub="장면을 눌러 열어 본 횟수와 주인공 체험 (홈 목록 자동 재생은 빼고)">
          <table className="tbl">
            <thead><tr><th>장소</th><th>재생(회)</th><th>재생 사용자</th><th>체험 시도</th><th>완성(편)</th></tr></thead>
            <tbody>
              {placeRows.length === 0 && <tr><td colSpan={5}>기록 없음</td></tr>}
              {placeRows.map(([g, p]) => <tr key={g}><td>{PLACE[g]}</td><td>{p.viewN}</td><td>{p.view}</td><td>{p.attempt}</td><td>{p.gen}</td></tr>)}
            </tbody>
          </table>
        </Card>
        <Card title="장면별 순위" sub="장면을 눌러 열어 본 횟수 순">
          <Bars rows={s.byVideo.slice(0, 10).map((v) => { const f = findVideo(v.video); return { k: f ? `${PLACE[f.group]} · ${f.title.ko}` : v.video, v: v.viewN ?? v.view, tip: `재생 ${v.viewN ?? v.view}회(${v.view}명) · 시도 ${v.attempt}명 · 완성 ${v.generatedN ?? 0}편` }; })} unit="회" />
        </Card>
      </div>

      <div className="three">
        <Card title="들어온 경로"><Bars rows={toRows(s.bySrc, (k) => SRC[k] ?? k)} unit="명" share /></Card>
        <Card title="기기"><Bars rows={envRows(s.byEnv)} unit="명" share /></Card>
        <Card title="언어"><Bars rows={toRows(s.byLang, (k) => LANG[k] ?? k)} unit="명" share /></Card>
      </div>

      <div className="two">
        <Card title="시간대별 진입" sub="한국 시간, 기간 합계 횟수">
          <Columns data={Array.from({ length: 24 }, (_, h) => ({ k: h % 3 === 0 ? `${h}시` : "", v: s.byHour?.[h] ?? 0, tip: `${h}시대 진입 ${s.byHour?.[h] ?? 0}회` }))} thin />
        </Card>
        <Card title="운영 품질">
          <table className="tbl kv">
            <tbody>
              <tr><td>평균 생성 시간</td><td>{s.genSec ? `${Math.floor(s.genSec / 60)}분 ${s.genSec % 60}초` : "-"}</td></tr>
              <tr><td>서비스 성공률<div className="small">서버 쪽 원인 기준 (사용자 인터넷·사진 문제 제외)</div></td><td>{pct(n("generated"), n("generated") + svcFailN)} ({n("generated")}편 / {n("generated") + svcFailN}건)</td></tr>
              <tr><td>실패: 서비스 쪽 원인<div className="small">서버 오류·시간 초과 등</div></td><td>{svcFailN}건{svcFailN ? ` (${failText(svcFail)})` : ""}</td></tr>
              <tr><td>실패: 사용자 쪽 원인<div className="small">사용자 인터넷·사진 문제 등</div></td><td>{userFailN}건{userFailN ? ` (${failText(userFail)})` : ""}</td></tr>
              <tr><td>커플(둘 다 주인공) 시도</td><td>{s.couple ?? 0}명</td></tr>
              <tr><td>다시 찾은 사용자</td><td>{s.returning}명 ({pct(s.returning, u("visit"))}, 이틀 이상 방문)</td></tr>
              <tr><td>지원 언어</td><td>10개 (한·영·중 간체·중 번체·일·베·태·인니·스페인·아랍)</td></tr>
            </tbody>
          </table>
        </Card>
      </div>

      <form action={logout} className="out"><button className="text-btn">로그아웃</button></form>
    </Shell>
  );
}

function toRows(o: Record<string, number>, label: (k: string) => string) {
  return Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ k: label(k), v }));
}
function envRows(o: Record<string, number>) {
  const m = new Map<string, number>();
  let inApp = 0;
  for (const [k, v] of Object.entries(o)) {
    const [os, app] = k.split("-");
    const l = OS[os] ?? os;
    m.set(l, (m.get(l) ?? 0) + v);
    if (app) inApp += v;
  }
  const rows: { k: string; v: number; sub?: boolean }[] = [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ k, v }));
  if (inApp) rows.push({ k: `그중 앱 안 브라우저(${[...new Set(Object.keys(o).map((k) => k.split("-")[1]).filter(Boolean))].map((a) => APP[a] ?? a).join("·")})`, v: inApp, sub: true });
  return rows;
}

function Kpi({ label, value, unit, sub, wide }: { label: string; value: number; unit: string; sub: string; wide?: boolean }) {
  return (
    <div className={wide ? "kpi wide" : "kpi"}>
      <div className="kl">{label}</div>
      <div className="kv"><b>{value.toLocaleString()}</b><span>{unit}</span></div>
      <div className="ks">{sub}</div>
    </div>
  );
}

function Card({ title, sub, action, children }: { title: string; sub?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="card">
      <header><div><h3>{title}</h3>{sub && <p>{sub}</p>}</div>{action}</header>
      {children}
    </section>
  );
}

function Bars({ rows, unit, share }: { rows: { k: string; v: number; tip?: string; sub?: boolean }[]; unit: string; share?: boolean }) {
  const max = Math.max(1, ...rows.map((r) => r.v));
  const total = rows.filter((r) => !r.sub).reduce((a, r) => a + r.v, 0);
  if (!rows.length) return <p className="empty">기록 없음</p>;
  return (
    <div className="bars">
      {rows.map((r) => (
        <div key={r.k} className={`brow${r.sub ? " sub" : ""}`} title={r.tip ?? `${r.k}: ${r.v}${unit}`}>
          <div className="bl">{r.k}</div>
          <div className="track"><div className="fill" style={{ width: `${(r.v / max) * 100}%` }} /></div>
          <div className="bn">{r.v}{unit}{share && !r.sub && <small> {pct(r.v, total)}</small>}</div>
        </div>
      ))}
    </div>
  );
}

function Columns({ data, thin }: { data: { k: string; v: number; tip: string; label?: string }[]; thin?: boolean }) {
  const max = Math.max(1, ...data.map((d) => d.v));
  if (!data.length) return <p className="empty">기록 없음</p>;
  return (
    <div className={`cols${thin ? " thin" : ""}`}>
      {data.map((d, i) => (
        <div key={i} className="col" title={d.tip}>
          <div className="cv">{d.label ?? (d.v || "")}</div>
          <div className="cbar" style={{ height: `${(d.v / max) * 100}%` }} />
          <div className="ck">{d.k}</div>
        </div>
      ))}
    </div>
  );
}

function Shell({ children, narrow }: { children: React.ReactNode; narrow?: boolean }) {
  return (
    <main className={`adm${narrow ? " narrow" : ""}`} lang="ko">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className="adm-top">
        <div className="brand">하동 스토리 <span>·</span> 화개장터 주인공 되기</div>
        <h1>운영 대시보드</h1>
      </div>
      {children}
    </main>
  );
}

const CSS = `
.adm{max-width:1200px;margin:0 auto;padding:28px 24px 64px;text-align:left;color:var(--grey-900);font-variant-numeric:tabular-nums}
.adm.narrow{max-width:420px}
.adm .adm-top{margin-bottom:20px}
.adm .brand{font-size:14px;font-weight:600;color:var(--green)}
.adm .brand span{color:var(--grey-400)}
.adm h1{text-align:left;font-size:28px;font-weight:800;margin:4px 0 0;letter-spacing:-.02em}
.adm .login{display:flex;flex-direction:column;gap:14px;border:1px solid var(--grey-100);border-radius:16px;padding:24px;margin-top:24px}
.adm .login h2{font-size:18px;font-weight:700;margin:0}
.adm .login label{display:flex;flex-direction:column;gap:6px;font-size:14px;font-weight:600}
.adm input{height:42px;padding:0 12px;border:1px solid var(--grey-200);border-radius:10px;font:inherit;background:var(--grey-0)}
.adm .warn{color:var(--brick);margin:0;font-size:14px}
.adm .bar{display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center}
.adm .range{display:flex;gap:8px;align-items:center;max-width:100%}
.adm .range input{min-width:0;flex:1 1 140px}
.adm .range .btn{width:auto;height:42px;padding:0 18px}
.adm .chips{display:flex;flex-wrap:wrap;gap:6px}
.adm a.chip{text-decoration:none;background:var(--fill-section);color:var(--text-secondary)}
.adm a.chip[data-on]{background:var(--fill-brand);border-color:var(--fill-brand);color:var(--text-inverse)}
.adm .card header .text-btn{width:auto;margin:0;white-space:nowrap;text-decoration:underline}
.adm .out .text-btn{width:auto}
.adm .note{font-size:13px;color:var(--grey-500);margin:10px 0 18px}
.adm .kpis{display:grid;grid-template-columns:repeat(6,1fr);gap:12px;margin-bottom:16px}
.adm .kpi{border-radius:16px;padding:16px 16px 14px;background:var(--grey-50);border:1px solid var(--grey-100)}
.adm .kpi .kl{font-size:13px;font-weight:600;color:var(--grey-600)}
.adm .kpi .kv{margin:6px 0 4px;display:flex;align-items:baseline;gap:3px}
.adm .kpi .kv b{font-size:34px;font-weight:800;color:var(--green);letter-spacing:-.02em;line-height:1.1}
.adm .kpi .kv span{font-size:15px;font-weight:600;color:var(--grey-600)}
.adm .kpi .ks{font-size:12px;color:var(--grey-500);line-height:1.4}
.adm .kpi.wide{grid-column:span 2}
.adm .card{border:1px solid var(--grey-100);border-radius:16px;padding:18px 20px;margin-bottom:16px;background:var(--grey-0);min-width:0}
.adm .card header{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:14px}
.adm .card h3{font-size:17px;font-weight:700;margin:0}
.adm .card header p{font-size:13px;color:var(--grey-500);margin:2px 0 0}
.adm .two{display:grid;grid-template-columns:1fr 1fr;gap:16px}
.adm .three{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
.adm .two>.card,.adm .three>.card{margin-bottom:16px}
.adm .track{background:var(--grey-50);border-radius:4px;height:14px;overflow:hidden}
.adm .fill{background:var(--green);height:100%;border-radius:0 4px 4px 0;min-width:2px}
.adm .funnel{display:flex;flex-direction:column;gap:12px}
.adm .frow{display:grid;grid-template-columns:200px 1fr 130px;gap:14px;align-items:center}
.adm .frow .track{height:22px}
.adm .flabel{font-size:14px;font-weight:600}
.adm .flabel small,.adm .fnum small{display:block;font-size:12px;font-weight:400;color:var(--grey-500)}
.adm .fnum{text-align:right;font-size:15px}
.adm .bars{display:flex;flex-direction:column;gap:10px}
.adm .brow{display:grid;grid-template-columns:minmax(0,42%) 1fr auto;gap:10px;align-items:center;font-size:14px}
.adm .brow .bl{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.adm .brow .bn{text-align:right;white-space:nowrap;font-weight:600}
.adm .brow .bn small{font-weight:400;color:var(--grey-500)}
.adm .brow.sub{font-size:12px;color:var(--grey-500)}
.adm .brow.sub .fill{background:var(--grey-400)}
.adm .cols{display:flex;align-items:flex-end;gap:6px;height:180px;padding-top:18px;margin-bottom:12px}
.adm .col{flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;height:100%;min-width:0}
.adm .cbar{width:100%;max-width:44px;background:var(--green);border-radius:4px 4px 0 0;min-height:2px}
.adm .cv{font-size:12px;font-weight:600;color:var(--grey-600);margin-bottom:4px}
.adm .ck{font-size:11px;color:var(--grey-500);margin-top:6px;height:14px;white-space:nowrap}
.adm .cols.thin{gap:2px;height:150px}
.adm .cols.thin .cv{display:none}
.adm .tbl{width:100%;border-collapse:collapse;font-size:14px}
.adm .tbl th{text-align:right;padding:8px 6px;border-bottom:1.5px solid var(--grey-200);font-weight:600;white-space:nowrap;font-size:13px;color:var(--grey-600)}
.adm .tbl td{text-align:right;padding:8px 6px;border-bottom:1px solid var(--grey-100);white-space:nowrap}
.adm .tbl th:first-child,.adm .tbl td:first-child{text-align:left}
.adm .tbl.kv td{white-space:normal}
.adm .tbl.kv td:first-child{color:var(--grey-600);width:40%}\n.adm .tbl.kv .small{font-size:12px;color:var(--grey-500);font-weight:400}
.adm .tbl.kv td:last-child{text-align:left;font-weight:600}
.adm .empty{color:var(--grey-500);font-size:14px}
.adm .out{margin-top:24px}
@media (max-width:1000px){.adm .kpis{grid-template-columns:repeat(3,1fr)}.adm .three{grid-template-columns:1fr}}
@media (max-width:720px){.adm{padding:20px 16px 48px}.adm .kpis{grid-template-columns:repeat(2,1fr)}.adm .two{grid-template-columns:1fr}.adm .frow{grid-template-columns:1fr 92px}.adm .frow{row-gap:6px}.adm .frow .track{grid-column:1/-1;grid-row:2}.adm .range{flex-wrap:wrap}.adm .range input{flex:1 1 0}.adm .card{padding:16px}.adm .tbl{font-size:13px}.adm .card:has(.tbl){overflow-x:auto}}
`;
