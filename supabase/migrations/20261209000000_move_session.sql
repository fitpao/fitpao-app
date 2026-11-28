-- =====================================================================
-- เลื่อนนัด (README 6.44): the client moves a session at the gym to another time in one step. The old time is given
-- back and the new one booked together: if the new time can't be booked (taken, past the pack's end, …) nothing
-- changes. Free only 12 hours or more before the session, like canceling. The server checks the trainer's hours and
-- the gym's rules first (actions/onsite.ts), as for any booking.
-- Run after 20261208020000_admin_data.sql. Safe to run twice.
-- =====================================================================

create or replace function public.move_session(p_session uuid, p_start timestamptz, p_by uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  s public.onsite_sessions;
begin
  select * into s from public.onsite_sessions where id = p_session for update;
  if not found or s.client_id is distinct from p_by or s.status <> 'booked' or s.checked_in_at is not null then
    raise exception 'เลื่อนนัดนี้ไม่ได้';
  end if;
  if s.starts_at - now() < interval '12 hours' then raise exception 'เลื่อนฟรีได้ก่อนนัด 12 ชั่วโมงเท่านั้น'; end if;
  if p_start <= now() then raise exception 'เลือกเวลาที่ยังไม่ผ่านไป'; end if;
  update public.onsite_sessions set status = 'canceled', canceled_by = p_by, canceled_at = now() where id = p_session;
  -- an error here undoes the cancel above too (one transaction)
  return public.book_session(s.pack_id, p_start, p_by);
end $$;
revoke execute on function public.move_session(uuid, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.move_session(uuid, timestamptz, uuid) to service_role;
