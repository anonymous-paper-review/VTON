// 관리자 2단계 인증(OTP) 등록용: 새 비밀키와 휴대폰 인증 앱에 찍을 QR을 만든다.
// 실행: node scripts/admin-otp.mjs <아이디> [QR 파일 경로, 기본 admin-otp-<아이디>.png]
// 1) 만들어진 QR을 Google Authenticator·Microsoft Authenticator 등으로 찍는다 (QR 파일은 등록 후 지운다).
// 2) 출력된 "아이디=비밀키"를 Vercel 운영(Production) 환경변수 VTON_ADMIN_TOTP 에 넣는다(여럿이면 쉼표로 잇기) → 다시 배포.
// 비밀키·QR은 저장소·메일·메신저에 올리지 않는다.
import { randomBytes } from "node:crypto";
import QRCode from "qrcode";

const id = process.argv[2];
if (!id || /[=,:\s]/.test(id)) {
  console.error("사용법: node scripts/admin-otp.mjs <아이디>  (아이디에 = , : 공백 불가)");
  process.exit(1);
}
const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const bytes = randomBytes(20);
let bits = 0, val = 0, secret = "";
for (const b of bytes) {
  val = (val << 8) | b;
  bits += 8;
  while (bits >= 5) { secret += A[(val >>> (bits - 5)) & 31]; bits -= 5; }
}
if (bits > 0) secret += A[(val << (5 - bits)) & 31];

const issuer = "하동 스토리 관리자";
const uri = `otpauth://totp/${encodeURIComponent(`${issuer}:${id}`)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
const out = process.argv[3] ?? `admin-otp-${id}.png`;
await QRCode.toFile(out, uri, { width: 360, margin: 2 });
console.log(`QR: ${out}`);
console.log(`수동 입력용 키: ${secret}`);
console.log(`VTON_ADMIN_TOTP 에 넣을 값: ${id}=${secret}`);
