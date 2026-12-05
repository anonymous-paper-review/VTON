// 이 기기에서 만든 영상 목록 (브라우저 localStorage).
// 영상 생성은 fal 큐에서 약 2분 걸리고 앱을 닫아도 계속되므로, job id를 남겨 두면 다시 열었을 때 이어서 보여 줄 수 있다.

export type MyJob = { jobId: string; videoId: string; at: number; resultUrl?: string; /** 완성 영상의 한 장면(작은 JPEG data URL). 목록에서 원본 배우 사진 대신 내 영상을 보여 준다. */ thumb?: string };

const KEY = "vton.jobs";
const TTL_MS = 24 * 60 * 60 * 1000; // fal 결과 링크가 오래 가지 않으므로 하루만 둔다

function read(): MyJob[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]") as MyJob[];
    return list.filter((j) => Date.now() - j.at < TTL_MS);
  } catch {
    return [];
  }
}

function write(list: MyJob[]) {
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, 10))); } catch {}
}

/** 최근 것부터 */
export const listJobs = () => read().sort((a, b) => b.at - a.at);

export const latestJobFor = (videoId: string) => listJobs().find((j) => j.videoId === videoId);

export function saveJob(job: Omit<MyJob, "at"> & { at?: number }) {
  const list = read();
  const prev = list.find((j) => j.jobId === job.jobId);
  write([{ ...prev, ...job, at: prev?.at ?? job.at ?? Date.now() }, ...list.filter((j) => j.jobId !== job.jobId)]);
}

export const forgetJobsFor = (videoId: string) => write(read().filter((j) => j.videoId !== videoId));

/** 다른 기기나 브라우저에서도 이어 볼 수 있는 링크 */
export const resumeUrl = (videoId: string, jobId: string) =>
  `${location.origin}/v/${videoId}?job=${encodeURIComponent(jobId)}`;

/** 완성 영상에서 목록용 작은 사진을 뽑는다 (첫 1초 부근, 얼굴이 카메라를 볼 때). 실패하면 null. */
export function makeThumb(file: Blob, size = 168): Promise<string | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    const done = (out: string | null) => { clearTimeout(timer); URL.revokeObjectURL(url); resolve(out); };
    const timer = setTimeout(() => done(null), 8000);
    v.muted = true; v.playsInline = true; v.preload = "auto";
    v.onloadeddata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 2); };
    v.onseeked = () => {
      try {
        const side = Math.min(v.videoWidth, v.videoHeight);
        if (!side) return done(null);
        const c = document.createElement("canvas");
        c.width = c.height = size;
        c.getContext("2d")!.drawImage(v, (v.videoWidth - side) / 2, (v.videoHeight - side) / 2, side, side, 0, 0, size, size);
        done(c.toDataURL("image/jpeg", 0.7));
      } catch { done(null); }
    };
    v.onerror = () => done(null);
    v.src = url;
  });
}
