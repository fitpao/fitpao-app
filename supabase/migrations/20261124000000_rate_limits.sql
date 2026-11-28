-- =====================================================================
-- The app's own attempt limits (sign-in, sign-up, password reset, invite codes): src/lib/rate-limit.ts
--   rate_limits   one row per bucket per time window: bucket = rule + a keyed hash of the IP, email or user id
--                 (never the value itself). Server key only; rows older than a day are deleted as it goes.
--   rate_hit(bucket, limit, window_seconds) → true while the bucket is within its limit (counts this attempt)
-- Run after 20261123000000_hardening.sql. Safe to run twice.
-- =====================================================================

create table if not exists public.rate_limits (
  bucket       text not null check (length(bucket) between 3 and 120),
  window_start timestamptz not null,
  hits         int not null default 0,
  primary key (bucket, window_start)
);
create index if not exists rate_limits_window_idx on public.rate_limits (window_start);
alter table public.rate_limits enable row level security;
-- no policies: only the server reads or writes it
revoke all on public.rate_limits from anon, authenticated;
grant select, insert, update, delete on public.rate_limits to service_role;

create or replace function public.rate_hit(p_bucket text, p_limit int, p_window_seconds int)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_start timestamptz;
  v_hits  int;
begin
  if p_bucket is null or length(p_bucket) not between 3 and 120 or p_limit is null or p_limit < 1
     or p_window_seconds is null or p_window_seconds not between 1 and 86400 then
    raise exception 'bad rate limit';
  end if;
  v_start := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  insert into public.rate_limits as r (bucket, window_start, hits) values (p_bucket, v_start, 1)
  on conflict (bucket, window_start) do update set hits = r.hits + 1
  returning hits into v_hits;
  -- tidy up now and then (about one call in a hundred)
  if random() < 0.01 then
    delete from public.rate_limits where window_start < now() - interval '1 day';
  end if;
  return v_hits <= p_limit;
end $$;
revoke execute on function public.rate_hit(text, int, int) from public, anon, authenticated;
grant execute on function public.rate_hit(text, int, int) to service_role;
