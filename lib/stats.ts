import "server-only";

// 이용 통계 DB: Supabase(테일스튜디오 tale-dev 프로젝트)의 public.vton_events 표.
// 표는 직접 못 읽고 쓴다(RLS). 쓰기는 vton_log(), 읽기는 비밀번호를 확인하는 vton_stats() 함수로만 한다.
// 그래서 키는 공개용(publishable) 키로 충분하다. 환경변수가 없으면(미리보기·로컬) 아무것도 안 쌓는다.
const URL_ = process.env.VTON_STATS_URL;
const KEY = process.env.VTON_STATS_KEY;
// 서버만 아는 비밀값. 있으면 통계는 vton_stats_srv 로 읽는다(공개 키만으로는 못 읽게, supabase/vton_admin_gate.sql).
const SERVER_KEY = process.env.VTON_STATS_SERVER_KEY;

export const statsEnabled = !!(URL_ && KEY);

async function rpc(fn: string, body: unknown) {
  return fetch(`${URL_}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: KEY!, authorization: `Bearer ${KEY}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
}

const TOP = new Set(["device", "video", "lang", "env", "src"]);

export async function recordEvent(out: Record<string, unknown>) {
  if (!statsEnabled) return;
  const p: Record<string, unknown> = { e: out.e };
  const data: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(out)) {
    if (k === "e") continue;
    if (TOP.has(k)) p[k] = v;
    else data[k] = v;
  }
  if (Object.keys(data).length) p.data = data;
  try {
    const r = await rpc("vton_log", { p });
    if (!r.ok) console.warn("vton stats write failed", r.status);
  } catch (e) {
    console.warn("vton stats write failed", (e as Error).message);
  }
}

type Count = { n: number; u: number };
export type Stats = {
  totals: Record<string, Count>;
  daily: { d: string; visit: number; visitN?: number; view: number; viewN?: number; attempt: number; submitted: number; generated: number; generatedN?: number; saved: number }[];
  byVideo: { video: string; view: number; viewN?: number; attempt: number; submitted: number; generatedN?: number }[];
  byLang: Record<string, number>;
  byEnv: Record<string, number>;
  bySrc: Record<string, number>;
  /** 한국 시간 시(0~23)별 진입 횟수 */
  byHour?: Record<string, number>;
  /** 실패 원인별 횟수 (failed + submit_failed) */
  byFail?: Record<string, number>;
  /** 저장·공유 방식별 횟수 */
  bySave?: Record<string, number>;
  /** 평균 생성 시간(초) */
  genSec?: number | null;
  /** 커플(둘 다 바꾸기)을 시도한 사용자 */
  couple?: number;
  returning: number;
  first: string | null;
  /** 셀카는 접수됐는데 완성·실패 기록이 없는 작업 (사용자가 기다리다 앱을 닫음). settlePending 이 fal 상태로 채운다. */
  pending?: { job: string; device: string | null; video: string | null }[];
};

/**
 * 완성·실패 기록이 없는 작업을 fal에 물어 기록을 채운다.
 * 완성 기록은 화면이 결과를 받을 때 남기므로, 만드는 동안 앱을 닫은 사람은 영상이 만들어져도 「완성」에 빠졌다.
 * fal에서 완성된 작업만, 그 작업을 맡긴 기기(device)로 남기고, 서버가 채운 것임을 via: "server" 로 표시한다. 채운 게 있으면 true.
 */
export async function settlePending(pending: Stats["pending"]): Promise<boolean> {
  if (!statsEnabled || !pending?.length) return false;
  const { jobOutcome } = await import("./jobs");
  const done = await Promise.all(
    pending.slice(0, 30).map(async (p) => {
      // 완성만 채운다. 실패는 오래된 작업이 fal에서 지워진 것과 구분이 안 돼 기록하지 않는다(접수만 된 채로 남는다).
      const o = await jobOutcome(p.job).catch(() => null);
      if (!o?.ok) return false;
      await recordEvent({ e: "generated", job: p.job, device: p.device ?? undefined, video: p.video ?? undefined, via: "server" });
      return true;
    }),
  );
  return done.some(Boolean);
}

/** 기간(서울 날짜, 양끝 포함) 통계. 비밀번호가 틀리면 "denied". */
export async function readStats(token: string, from: string, to: string): Promise<Stats | "denied" | "error"> {
  if (!statsEnabled) return process.env.VTON_MOCK === "1" && token ? (await import("./statsMock")).mockStats(from, to) : "error";
  try {
    const r = SERVER_KEY
      ? await rpc("vton_stats_srv", { p_server: SERVER_KEY, p_token: token, p_from: from, p_to: to })
      : await rpc("vton_stats", { p_token: token, p_from: from, p_to: to });
    if (r.status === 401 || r.status === 403) return "denied";
    if (!r.ok) {
      const t = await r.text();
      return t.includes("denied") ? "denied" : "error";
    }
    return (await r.json()) as Stats;
  } catch {
    return "error";
  }
}
