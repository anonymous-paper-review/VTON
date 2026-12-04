-- 운영 대시보드(/admin)가 읽는 통계 함수. Supabase tale-dev 프로젝트에 적용되어 있다 (2026-12-04 판).
-- 고치면 이 파일도 같이 고친다. 기준:
--  * 'excluded' 표시가 붙은 행(오너가 뺀 내부 시험)은 모두 건너뛴다. data 가 비어 있는(null) 행은 남긴다
--    (예전엔 not (data ? 'excluded') 라서 data 가 null 인 'view' 행이 전부 빠져 재생이 0으로 나왔다).
--    작업(job)의 행 하나라도 excluded 면 그 작업의 다른 행(셀카 접수 등)도 뺀다.
--  * 장면 영상 재생: 홈 목록과 장면 화면 모두 하동 장면 영상이 소리 없이 자동 재생된다.
--      사용자 = 앱에 들어온(visit) 기기 ∪ 장면 화면을 연(view) 기기, 횟수 = 장면 화면 열람 + 홈 목록 열람.
--  * AI 영상 완성: 작업(job) 하나를 한 편으로 센다(결과 화면을 다시 열어도 한 번). 사람은 그 셀카를 보낸 기기로 센다.
--  * pending: 셀카는 접수됐는데 완성·실패 기록이 없는 작업 (사용자가 기다리다 앱을 닫은 경우). 대시보드가 fal 상태를 확인해 채운다.
create or replace function public.vton_stats(p_token text, p_from date, p_to date)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare r jsonb; t0 timestamptz; t1 timestamptz;
begin
  if not exists (select 1 from public.vton_admin where token_hash = encode(sha256(convert_to(coalesce(p_token,''), 'UTF8')), 'hex')) then
    raise exception 'denied' using errcode = '42501';
  end if;
  t0 := (p_from::timestamp) at time zone 'Asia/Seoul';
  t1 := ((p_to + 1)::timestamp) at time zone 'Asia/Seoul';
  with xjob as (select distinct data->>'job' job from public.vton_events where data ? 'excluded' and data ? 'job'),
  ev as (select *, (at at time zone 'Asia/Seoul')::date as d from public.vton_events
         where at >= t0 and at < t1 and not coalesce(data ? 'excluded', false)
           and not coalesce(data->>'job' in (select job from xjob), false)),
  sub as (select distinct on (data->>'job') data->>'job' job, device, video from public.vton_events
          where ev = 'submitted' and data ? 'job' and not coalesce(data ? 'excluded', false) order by data->>'job', at),
  gen as (select distinct on (g.data->>'job') g.data->>'job' job, g.d, g.at, coalesce(s.device, g.device) owner, coalesce(g.video, s.video) vid
          from ev g left join sub s on s.job = g.data->>'job' where g.ev = 'generated' and g.data ? 'job' order by g.data->>'job', g.at),
  play as (select * from ev where ev = 'view' or (ev = 'visit' and coalesce(data->>'path', '/') not like '/v/%'))
  select jsonb_build_object(
    'totals', (select coalesce(jsonb_object_agg(ev, jsonb_build_object('n', n, 'u', u)), '{}') from (select ev, count(*) n, count(distinct device) u from ev group by ev) x)
      || jsonb_build_object(
        'view', jsonb_build_object('n', (select count(*) from play), 'u', (select count(distinct device) from ev where ev in ('visit', 'view'))),
        'generated', jsonb_build_object('n', (select count(*) from gen), 'u', (select count(distinct owner) from gen))),
    'daily', (select coalesce(jsonb_agg(x order by x.d), '[]') from (
      select d,
        count(distinct device) filter (where ev = 'visit') visit,
        count(*) filter (where ev = 'visit') "visitN",
        count(distinct device) filter (where ev in ('visit', 'view')) view,
        (select count(*) from play p where p.d = e.d) "viewN",
        count(distinct device) filter (where ev = 'attempt') attempt,
        count(distinct device) filter (where ev = 'submitted') submitted,
        (select count(distinct owner) from gen g where g.d = e.d) generated,
        (select count(*) from gen g where g.d = e.d) "generatedN",
        count(distinct device) filter (where ev = 'saved') saved
      from ev e group by d) x),
    'byVideo', (select coalesce(jsonb_agg(x order by x.view desc), '[]') from (
      select v.video,
        count(distinct device) filter (where ev = 'view') view,
        count(*) filter (where ev = 'view') "viewN",
        count(distinct device) filter (where ev = 'attempt') attempt,
        count(distinct device) filter (where ev = 'submitted') submitted,
        (select count(*) from gen where gen.vid = v.video) "generatedN"
      from ev v where video is not null and ev in ('view','attempt','submitted') group by v.video) x),
    'byLang', (select coalesce(jsonb_object_agg(k, u), '{}') from (select coalesce(lang,'?') k, count(distinct device) u from ev where ev = 'visit' group by 1) x),
    'byEnv', (select coalesce(jsonb_object_agg(k, u), '{}') from (select coalesce(env,'?') k, count(distinct device) u from ev where ev = 'visit' group by 1) x),
    'bySrc', (select coalesce(jsonb_object_agg(k, u), '{}') from (select coalesce(src,'?') k, count(distinct device) u from ev where ev = 'visit' group by 1) x),
    'byHour', (select coalesce(jsonb_object_agg(h, n), '{}') from (select extract(hour from at at time zone 'Asia/Seoul')::int h, count(*) n from ev where ev = 'visit' group by 1) x),
    'byFail', (select coalesce(jsonb_object_agg(k, n), '{}') from (select coalesce(data->>'code','generic') k, count(*) n from ev where ev in ('failed','submit_failed') group by 1) x),
    'bySave', (select coalesce(jsonb_object_agg(k, n), '{}') from (select coalesce(data->>'how','?') k, count(*) n from ev where ev = 'saved' group by 1) x),
    'genSec', (select round(avg((data->>'s')::numeric)) from ev where ev = 'generated' and data ? 's'),
    'couple', (select count(distinct device) from ev where ev = 'attempt' and (data->>'couple') = 'true'),
    'returning', (select count(*) from (select device from ev where ev = 'visit' and device is not null group by device having count(distinct d) > 1) x),
    'pending', (select coalesce(jsonb_agg(jsonb_build_object('job', s.job, 'device', s.device, 'video', s.video)), '[]') from (
      select e.data->>'job' job, e.device, e.video from ev e
      where e.ev = 'submitted' and e.data ? 'job' and e.at < now() - interval '20 minutes'
        and not exists (select 1 from public.vton_events o where o.ev in ('generated', 'failed') and o.data->>'job' = e.data->>'job')
      limit 30) s),
    'first', (select min(at) from public.vton_events)
  ) into r;
  return r;
end $function$;
