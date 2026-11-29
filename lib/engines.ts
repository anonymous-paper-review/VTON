// fal 교체 엔진 정의. 호출 형식은 faceswap-studio.html에서 동작 확인된 것을 따른다.
// 기본 엔진은 VTON_ENGINE 환경변수로 바꾼다. 엔진 비교 2차(2026-10-21) 결과 MiniMax H3 Max Recast가 1순위
// (닮음 점수 Kling O3보다 높고 3분 vs 8분, 대신 초당 비용 약 2.5배). Kling O3는 싼 대안으로 둔다.
// 셀카 정면 1장이 캐릭터시트보다 닮음 점수가 오히려 높았다.
// Seedance 2.5 editing은 실존 인물 닮음 정책으로 얼굴 교체 요청을 거부해서(422) 뺐다.
// Wan은 화면에서 가장 큰 인물만 바뀌고 대상을 고를 수 없으며 한 번에 13~18분 걸린다.

export type EngineKey = "minimax-h3" | "kling-o3" | "kling-o1" | "wan";

/**
 * target: 바꿀 인물을 특정하는 말.
 * lineup: 화면 왼쪽부터 바꿀 인물까지의 인물별 참고 사진 (바꿀 인물은 셀카, 그 왼쪽 인물은 원본 얼굴).
 */
type BuildArgs = {
  videoUrl: string;
  faceUrl: string;
  target: string;
  lineup: { target: string; imageUrl: string; swap: boolean; sheet?: boolean }[];
  /** 영상의 샷별 표정 연기 서술 (lib/videos.ts의 acting) */
  acting?: string;
};

// 교체된 얼굴이 원래 배우의 표정 연기를 따라 하게 하는 문장. 2026-11-30 시험: 큰 웃음은 없어도 따라오지만,
// 입 다문 은근한 미소처럼 미묘한 표정은 이 문장과 샷별 연기 서술을 넣어야 조금 더 살아남았다.
const actingPrompt = (acting: string) =>
  " Every replaced person must act exactly like the original actor: copy the facial performance frame by frame, with the same expression changes at the same moments " +
  "(eyes crease first, then the mouth), the same mouth opening, laughs, blinks, head tilts and gaze direction. Do not freeze a face into one fixed expression. " +
  acting;

type Engine = {
  endpoint: string;
  /** 셀카 대신 캐릭터시트(한 사람을 세 각도로 그린 한 장)를 참고 사진으로 받아도 되는 엔진 */
  sheet?: boolean;
  /** 한 번에 여러 인물을 각자 다른 사진으로 바꿀 수 있는 엔진 (둘이 함께 바꾸기) */
  multi?: boolean;
  minSeconds: number;
  maxSeconds: number;
  build: (a: BuildArgs) => Record<string, unknown>;
};

const klingPrompt = (videoRef: string, target: string) =>
  `Replace ${target} in ${videoRef} with @Element1. ` +
  "Keep exactly the same body motion, facial expression timing, camera movement, framing, lighting and color grade. " +
  "Do not change the background or any other people in the scene.";

export const ENGINES: Record<EngineKey, Engine> = {
  // 참고 사진이 화면의 주요 인물에 왼쪽부터 대응한다. 오른쪽 인물을 바꿀 땐 왼쪽 인물의 원본 얼굴을 앞에 넣어
  // 그대로 두게 한다 (실험: 원본 유지 ArcFace 0.85, 바뀐 인물 0.59). 인물 전체를 다시 그려서 옷·성별도 셀카를 따라간다.
  // 배경은 다시 그려지지만 눈으로는 거의 같다. 실험은 1080P로 했고, 휴대폰 화면에선 차이가 작아 768P로 만든다 (요금은 README 참고).
  "minimax-h3": {
    endpoint: "minimax/h3-max/recast",
    sheet: true,
    // 참고 사진을 1~4장 받아 왼쪽 인물부터 대응한다. 2026-10-21 엔진 비교도 남녀 둘을 한 번에 바꾼 것이다.
    multi: true,
    minSeconds: 5,
    maxSeconds: 30,
    build: ({ videoUrl, lineup, acting }) => ({
      video_url: videoUrl,
      reference_image_urls: lineup.map((p) => p.imageUrl),
      resolution: "768P",
      prompt:
        lineup
          .map((p, i) => (p.swap ? `${p.target} becomes the person in photo ${i + 1}${p.sheet ? ` (photo ${i + 1} is a character sheet showing this one person from three angles)` : ""}` : `${p.target} stays the same person as in photo ${i + 1}`))
          .join("; ") + ". Keep everything else unchanged." + (acting ? actingPrompt(acting) : ""),
    }),
  },
  "kling-o3": {
    endpoint: "fal-ai/kling-video/o3/pro/video-to-video/edit",
    minSeconds: 3,
    maxSeconds: 15,
    build: ({ videoUrl, faceUrl, target }) => ({
      video_url: videoUrl,
      prompt: klingPrompt("@Video1", target),
      keep_audio: true,
      elements: [{ frontal_image_url: faceUrl, reference_image_urls: [faceUrl] }],
    }),
  },
  "kling-o1": {
    endpoint: "fal-ai/kling-video/o1/video-to-video/edit",
    minSeconds: 3,
    maxSeconds: 10,
    build: ({ videoUrl, faceUrl, target }) => ({
      video_url: videoUrl,
      prompt: klingPrompt("the video", target),
      keep_audio: true,
      elements: [{ frontal_image_url: faceUrl, reference_image_urls: [faceUrl] }],
    }),
  },
  wan: {
    endpoint: "fal-ai/wan/v2.2-14b/animate/replace",
    minSeconds: 1,
    maxSeconds: 30,
    build: ({ videoUrl, faceUrl }) => ({
      video_url: videoUrl,
      image_url: faceUrl,
      resolution: "720p",
      num_inference_steps: 20,
      use_turbo: false,
      video_quality: "high",
    }),
  },
};

export function engineKey(raw = process.env.VTON_ENGINE): EngineKey {
  return raw && raw in ENGINES ? (raw as EngineKey) : "minimax-h3";
}
