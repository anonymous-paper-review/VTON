import type { NextConfig } from "next";

// 관리자 화면은 어떤 사이트에도 끼워 넣지 못하게 하고, 캐시에 남기지 않는다
const ADMIN = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
  { key: "Cache-Control", value: "no-store" },
];

const config: NextConfig = {
  // 결과 영상 이어 붙이기(/api/result, lib/stitch.ts)에 필요한 파일을 서버 함수에 함께 올린다:
  // ffmpeg 바이너리(Vercel에는 ffmpeg이 없다)와 원본 전체 영상(<id>.mp4). 생성용 영상(<id>-gen.mp4)과 그림은 싣지 않는다.
  outputFileTracingIncludes: {
    "/api/result": ["./node_modules/ffmpeg-static/ffmpeg", "./public/videos/*-[0-9].mp4"],
  },
  outputFileTracingExcludes: {
    "/api/result": ["./public/videos/*-gen.mp4", "./public/videos/*.jpg", "./public/mediapipe/**", "./public/fonts/**", "./public/models/**"],
  },
  // 보안 응답 헤더 (2026-12 보안약점 점검). 지도 앱(AI 관광집사)은 우리를 새 탭으로 열지만,
  // 혹시 협업사 화면 안에 넣는 경우를 위해 traveljipsa.com 은 액자(iframe)로 띄우는 것을 허용한다.
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'self' https://*.traveljipsa.com; base-uri 'self'; form-action 'self'; object-src 'none'" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=()" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
        ],
      },
      { source: "/admin/:path*", headers: ADMIN },
      { source: "/admin", headers: ADMIN },
    ];
  },
};

export default config;
