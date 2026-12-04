import type { Stats } from "./stats";

// 로컬 점검용 가짜 통계 (VTON_MOCK=1 이고 통계 DB 설정이 없을 때만). 2026-12-02 운영 숫자를 본떴다.
export function mockStats(from: string, to: string): Stats {
  const days: string[] = [];
  for (let d = new Date(from + "T00:00:00Z"); d <= new Date(to + "T00:00:00Z") && days.length < 31; d = new Date(d.getTime() + 86400_000)) days.push(d.toISOString().slice(0, 10));
  return {
    totals: { visit: { n: 90, u: 27 }, view: { n: 171, u: 27 }, attempt: { n: 37, u: 20 }, consented: { n: 27, u: 19 }, submitted: { n: 16, u: 12 }, generated: { n: 16, u: 12 }, downloaded: { n: 15, u: 11 }, saved: { n: 11, u: 4 }, failed: { n: 1, u: 1 }, submit_failed: { n: 3, u: 3 } },
    daily: days.map((d, i) => ({ d, visit: [13, 12, 5][i % 3], visitN: [44, 33, 13][i % 3], view: [9, 11, 4][i % 3], viewN: [34, 35, 17][i % 3], attempt: [8, 9, 3][i % 3], submitted: [6, 5, 2][i % 3], generated: [5, 5, 2][i % 3], generatedN: [5, 9, 2][i % 3], saved: [1, 3, 0][i % 3] })),
    byVideo: [
      { video: "market-1", view: 16, viewN: 32, attempt: 11, submitted: 6, generatedN: 6 },
      { video: "market-2", view: 9, viewN: 20, attempt: 5, submitted: 3, generatedN: 4 },
      { video: "simni-1", view: 6, viewN: 8, attempt: 2, submitted: 2, generatedN: 2 },
      { video: "market-3", view: 5, viewN: 9, attempt: 5, submitted: 3, generatedN: 2 },
      { video: "river-1", view: 3, viewN: 5, attempt: 0, submitted: 0, generatedN: 0 },
      { video: "tea-2", view: 1, viewN: 5, attempt: 1, submitted: 1, generatedN: 1 },
    ],
    byLang: { ko: 25, en: 3 },
    byEnv: { ios: 11, other: 8, android: 4, "ios-kakao": 2, "android-kakao": 3 },
    bySrc: { map: 22, direct: 12 },
    byHour: { 3: 8, 4: 8, 8: 8, 9: 9, 10: 22, 11: 4, 12: 1, 13: 3, 14: 6, 15: 6, 16: 6, 17: 4, 18: 5 },
    byFail: { network: 2, safety: 1, generic: 1 },
    bySave: { share: 11 },
    genSec: 138,
    couple: 5,
    returning: 4,
    first: "2026-11-22T08:28:46Z",
    pending: [],
  };
}
