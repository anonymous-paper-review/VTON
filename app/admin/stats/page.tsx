import { redirect } from "next/navigation";

// 예전 주소. 운영 대시보드는 /admin 으로 옮겼다.
export const dynamic = "force-dynamic";
export default function OldStats() {
  redirect("/admin");
}
