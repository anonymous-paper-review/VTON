import "server-only";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// 관리자(/admin) 2단계 인증.
// 1단계: 아이디 + 비밀번호 (DB vton_admin 에는 "아이디:비밀번호"의 sha256 해시만 있다. 확인은 vton_stats() 함수가 한다.)
// 2단계: 휴대폰 인증 앱(Google Authenticator·Microsoft Authenticator 등)의 6자리 OTP (TOTP, RFC 6238, 30초).
//
// OTP 비밀키는 저장소·DB가 아니라 Vercel 환경변수에만 둔다:
//   VTON_ADMIN_TOTP = "아이디=BASE32비밀키" (계정이 여럿이면 쉼표로: "hadong=ABC...,owner=DEF...")
//   새 비밀키·등록용 QR 만들기: node scripts/admin-otp.mjs <아이디>
// 이 값이 있으면 OTP가 켜지고, 여기 없는 아이디는 로그인할 수 없다. 값이 없으면 예전처럼 아이디·비밀번호만 본다.
//
// 로그인 상태 쿠키: 예전에는 "아이디:비밀번호"를 그대로 담았다. 이제는 서버 키로 암호화(AES-256-GCM)하고
// 만료 시각을 넣어, 쿠키를 꺼내 봐도 비밀번호가 보이지 않고 OTP 없이 쿠키를 만들어 낼 수도 없다.

const TOTP_ENV = process.env.VTON_ADMIN_TOTP ?? "";
export const SESSION_HOURS = 12;

function secrets(): Map<string, Buffer> {
  const m = new Map<string, Buffer>();
  for (const part of TOTP_ENV.split(",")) {
    const i = part.indexOf("=");
    if (i < 1) continue;
    const id = part.slice(0, i).trim();
    const key = base32(part.slice(i + 1));
    if (id && key.length >= 10) m.set(id, key);
  }
  return m;
}

/** OTP(2단계 인증)가 켜져 있는가 */
export const otpEnabled = () => secrets().size > 0;

export function base32(s: string): Buffer {
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0, val = 0;
  const out: number[] = [];
  for (const c of s.toUpperCase().replace(/[\s=-]/g, "")) {
    const v = A.indexOf(c);
    if (v < 0) return Buffer.alloc(0);
    val = (val << 5) | v;
    bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

export function totp(key: Buffer, step: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", key).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** 아이디의 OTP 6자리가 맞는지 (휴대폰 시계 오차를 감안해 앞뒤 30초까지) */
export function checkOtp(id: string, code: string, now = Date.now()): boolean {
  const key = secrets().get(id);
  const c = code.replace(/\s/g, "");
  if (!key || !/^\d{6}$/.test(c)) return false;
  const step = Math.floor(now / 30_000);
  let ok = false;
  for (const d of [-1, 0, 1]) ok = timingSafeEqual(Buffer.from(totp(key, step + d)), Buffer.from(c)) || ok;
  return ok;
}

// 쿠키 암호화 키: VTON_ADMIN_SESSION_KEY(있으면) + OTP 비밀키에서 만든다. 둘 다 서버에만 있는 값이다.
const sessionKey = () => createHash("sha256").update(`vton-admin-session:${process.env.VTON_ADMIN_SESSION_KEY ?? ""}:${TOTP_ENV}`).digest();

/** 로그인 정보("아이디:비밀번호")를 암호화한 쿠키 값 */
export function seal(token: string, now = Date.now()): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", sessionKey(), iv);
  const body = Buffer.concat([c.update(JSON.stringify({ t: token, exp: now + SESSION_HOURS * 3600_000 }), "utf8"), c.final()]);
  return [iv, c.getAuthTag(), body].map((b) => b.toString("base64url")).join(".");
}

/** 쿠키를 풀어 로그인 정보를 돌려준다. 위조·만료·예전 형식이면 null */
export function unseal(v: string | undefined, now = Date.now()): string | null {
  if (!v) return null;
  try {
    const [iv, tag, body] = v.split(".").map((p) => Buffer.from(p, "base64url"));
    if (!iv || !tag || !body || iv.length !== 12 || tag.length !== 16) return null;
    const d = createDecipheriv("aes-256-gcm", sessionKey(), iv);
    d.setAuthTag(tag);
    const o = JSON.parse(Buffer.concat([d.update(body), d.final()]).toString("utf8")) as { t?: unknown; exp?: unknown };
    return typeof o.t === "string" && typeof o.exp === "number" && o.exp > now ? o.t : null;
  } catch {
    return null;
  }
}
