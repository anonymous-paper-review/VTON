import "server-only";
import { createHash } from "node:crypto";

// 영상 생성 요청 횟수 제한 (fal 요금 남용 막기). 앱을 거치지 않고 /api/jobs 를 직접 불러도 여기서 막힌다.
// 기록은 통계 DB(Supabase)의 vton_take() 함수가 맡는다 (supabase/vton_rate.sql).
// 휴대폰 통신사·행사장 와이파이는 여러 사람이 IP 하나를 함께 쓰므로 IP 한도는 넉넉히 잡는다.
// 12-16 시연 때 기기 한 대가 하루 8편을 만든 적이 있다 → 그 몇 배여도 막히지 않게.
export const LIMITS = { hour: 20, day: 40, globalDay: 150 } as const;

const URL_ = process.env.VTON_STATS_URL;
const KEY = process.env.VTON_STATS_KEY;
const SECRET = process.env.VTON_RATE_SECRET;

export type Take = { ok: true } | { ok: false; why: "hour" | "day" | "global" };

/** 요청한 사람의 IP. Vercel 은 x-real-ip 에 실제 접속 IP 를 넣는다(사용자가 덮어쓸 수 없음). */
export function clientIp(req: Request): string {
  const h = req.headers;
  return h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}

/**
 * 한 편 만들 몫을 가져간다. 한도를 넘었으면 ok:false.
 * 설정이 없거나(로컬·미리보기) DB가 응답하지 않으면 막지 않는다: 제한 장치 고장으로 서비스가 멈추면 안 되므로.
 */
export async function takeGeneration(req: Request): Promise<Take> {
  if (!URL_ || !KEY || !SECRET) return { ok: true };
  // IP 원문은 남기지 않고 비밀값을 섞은 해시만 쓴다
  const k = "ip:" + createHash("sha256").update(`${SECRET}:${clientIp(req)}`).digest("hex").slice(0, 32);
  try {
    const r = await fetch(`${URL_}/rest/v1/rpc/vton_take`, {
      method: "POST",
      headers: { apikey: KEY, authorization: `Bearer ${KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ p_secret: SECRET, p_key: k, p_hour: LIMITS.hour, p_day: LIMITS.day, p_global_day: LIMITS.globalDay }),
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) {
      console.warn("rate limit check failed", r.status);
      return { ok: true };
    }
    const d = (await r.json()) as { ok?: boolean; why?: string };
    if (d.ok === false) return { ok: false, why: d.why === "global" ? "global" : d.why === "day" ? "day" : "hour" };
    return { ok: true };
  } catch (e) {
    console.warn("rate limit check failed", (e as Error).message);
    return { ok: true };
  }
}
