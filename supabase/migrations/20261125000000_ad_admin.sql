-- =====================================================================
-- The team's hand on ads (หลังบ้าน → ดีลและโฆษณา → โฆษณา)
--   held       the team paused a running ad; only the team turns it back on
--   hold_note  why (stays while held, even if the team writes again about an edit)
--   note_at    when the team last wrote to the owner (reject, pause, edit, stop): shown with the note
--   edited_at / edited_by   the team corrected the wording or targeting (what changed is in admin_audit)
-- Every message is also in admin_audit, so the history stays even when note is replaced.
-- Run after 20261124000000_rate_limits.sql. Safe to run twice.
-- =====================================================================

alter table public.ads add column if not exists held boolean not null default false;
alter table public.ads add column if not exists hold_note text check (length(hold_note) <= 300);
alter table public.ads add column if not exists note_at timestamptz;
alter table public.ads add column if not exists edited_at timestamptz;
alter table public.ads add column if not exists edited_by uuid references public.profiles (id) on delete set null;

-- held only means something while paused
alter table public.ads drop constraint if exists ads_held_paused;
alter table public.ads add constraint ads_held_paused check (not held or (status = 'paused' and hold_note is not null));

-- owners see the team's note, when it was written, and that the team holds or edited their ad
grant select (held, hold_note, note_at, edited_at) on public.ads to authenticated;
grant select, insert, update on public.ads to service_role;
