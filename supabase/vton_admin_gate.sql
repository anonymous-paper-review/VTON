-- 관리자 통계를 서버(하동 스토리 /admin)만 읽을 수 있게 막는다 (2026-12-30, 2단계 인증 적용과 함께).
-- 문제: vton_stats(p_token, ...)는 공개용(publishable) 키로 Supabase 주소에 바로 호출할 수 있어,
--       /admin 화면의 OTP를 거치지 않고 아이디·비밀번호만으로 통계를 읽거나 비밀번호를 대입해 볼 수 있었다.
-- 해결: 서버만 아는 비밀값(Vercel env VTON_STATS_SERVER_KEY)을 함께 내야 하는 vton_stats_srv 를 두고,
--       운영 반영 뒤 vton_stats 를 공개 호출에서 뺀다. 비밀값은 DB에 sha256 해시만 둔다.
--
-- 운영 반영 순서
--  1) 아래 [1] 실행 (추가만 하므로 지금 운영에 영향 없음)
--  2) 서버 비밀값 등록: insert into public.vton_server_key(key_hash, note)
--       values (encode(sha256(convert_to('<긴 임의 문자열>','UTF8')),'hex'), '하동 스토리 /admin 서버');
--     같은 문자열을 Vercel Production env VTON_STATS_SERVER_KEY 에 넣는다.
--  3) PR 머지·배포 후 /admin 로그인 확인
--  4) 아래 [2] 실행 (예전 공개 경로 닫기)

-- [1]
create table if not exists public.vton_server_key (key_hash text primary key, note text, created_at timestamptz default now());
alter table public.vton_server_key enable row level security;
revoke all on public.vton_server_key from anon, authenticated;

create or replace function public.vton_stats_srv(p_server text, p_token text, p_from date, p_to date)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  if not exists (select 1 from public.vton_server_key where key_hash = encode(sha256(convert_to(coalesce(p_server,''), 'UTF8')), 'hex')) then
    raise exception 'denied' using errcode = '42501';
  end if;
  return public.vton_stats(p_token, p_from, p_to);
end;
$function$;

-- [2] 배포 확인 뒤
-- revoke execute on function public.vton_stats(text, date, date) from public, anon, authenticated;
