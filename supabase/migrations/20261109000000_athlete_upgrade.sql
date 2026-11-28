-- =====================================================================
-- Upgrade a running standard package to the athlete package right away.
-- The upgrade is its own subscription row (athlete package) covering now → the end of the package
-- it upgrades; it is paid as the prorated difference (src/lib/upgrade.ts) and written by the server only.
-- รันต่อจาก 20261108000000_supps_athlete_monitor.sql
-- =====================================================================
alter table public.subscriptions
  add column upgrade_of uuid references public.subscriptions (id) on delete set null;
create index subscriptions_upgrade_idx on public.subscriptions (upgrade_of) where upgrade_of is not null;
-- one active upgrade per package: a second paid checkout for the same package cannot double the rows
create unique index subscriptions_one_active_upgrade on public.subscriptions (upgrade_of) where upgrade_of is not null and status = 'active';

comment on column public.subscriptions.upgrade_of is
  'set on an athlete upgrade: the standard subscription it upgrades (same end date, not a renewal)';
