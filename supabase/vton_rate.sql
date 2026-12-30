-- 영상 생성 요청 횟수 제한 (Supabase tale-dev, 2026-12-30). /api/jobs 가 fal 에 작업을 맡기기 직전에 부른다 (lib/rateLimit.ts).
-- 한도는 lib/rateLimit.ts 가 넘긴다. 같은 IP(해시)는 1시간·24시간 한도, 서비스 전체는 24시간 한도.
-- 서버만 부를 수 있게 비밀값(VTON_RATE_SECRET)을 확인한다. 비밀값의 sha256 만 vton_rate_secret 에 둔다(원문은 Vercel 환경변수에만).
--   insert into public.vton_rate_secret(hash) values (encode(sha256(convert_to('<비밀값>','UTF8')),'hex'));
-- IP 원문은 저장하지 않는다(서버가 비밀값을 섞어 해시한 값만). 2일 지난 기록은 지운다.
create table if not exists public.vton_rate (at timestamptz not null default now(), k text not null);
create index if not exists vton_rate_k_at on public.vton_rate (k, at);
create index if not exists vton_rate_at on public.vton_rate (at);
alter table public.vton_rate enable row level security;
create table if not exists public.vton_rate_secret (hash text primary key);
alter table public.vton_rate_secret enable row level security;

create or replace function public.vton_take(p_secret text, p_key text, p_hour int, p_day int, p_global_day int)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare n_hour int; n_day int; n_all int;
begin
  if not exists (select 1 from public.vton_rate_secret where hash = encode(sha256(convert_to(coalesce(p_secret,''), 'UTF8')), 'hex')) then
    raise exception 'denied' using errcode = '42501';
  end if;
  -- 같은 순간에 몰린 요청이 한도를 함께 넘지 않게 한 줄로 세운다
  perform pg_advisory_xact_lock(hashtext('vton_take'));
  delete from public.vton_rate where at < now() - interval '2 days';
  select count(*) filter (where at > now() - interval '1 hour'), count(*) into n_hour, n_day
    from public.vton_rate where k = p_key and at > now() - interval '24 hours';
  select count(*) into n_all from public.vton_rate where at > now() - interval '24 hours';
  if n_all >= p_global_day then return jsonb_build_object('ok', false, 'why', 'global'); end if;
  if n_hour >= p_hour then return jsonb_build_object('ok', false, 'why', 'hour'); end if;
  if n_day >= p_day then return jsonb_build_object('ok', false, 'why', 'day'); end if;
  insert into public.vton_rate(k) values (p_key);
  return jsonb_build_object('ok', true);
end $function$;

revoke all on function public.vton_take(text, text, int, int, int) from public;
grant execute on function public.vton_take(text, text, int, int, int) to anon, authenticated, service_role;
