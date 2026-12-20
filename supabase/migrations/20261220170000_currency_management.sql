-- Admin-managed currency catalog for Rates & Calculator.
-- Existing rate history remains in public.rates; source values continue to use ISO currency codes.

create table if not exists public.currencies (
  code text primary key
    check (code ~ '^[A-Z]{3}$'),
  name text not null
    check (char_length(btrim(name)) between 1 and 80),
  symbol text not null
    check (char_length(btrim(symbol)) between 1 and 8),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.currency_preferences (
  id boolean primary key default true check (id),
  default_rate_source text not null references public.currencies(code) on update cascade on delete restrict,
  updated_at timestamptz not null default now()
);

alter table public.currencies enable row level security;
alter table public.currency_preferences enable row level security;

grant select, insert, update, delete on public.currencies to authenticated;
grant select, insert, update, delete on public.currency_preferences to authenticated;

drop policy if exists "staff read currencies" on public.currencies;
create policy "staff read currencies"
  on public.currencies for select to authenticated
  using (
    (select private.has_role((select auth.uid()), 'admin'::app_role))
    or (select private.has_role((select auth.uid()), 'staff'::app_role))
  );

drop policy if exists "admin manage currencies" on public.currencies;
create policy "admin manage currencies"
  on public.currencies for all to authenticated
  using ((select private.has_role((select auth.uid()), 'admin'::app_role)))
  with check ((select private.has_role((select auth.uid()), 'admin'::app_role)));

drop policy if exists "staff read currency preferences" on public.currency_preferences;
create policy "staff read currency preferences"
  on public.currency_preferences for select to authenticated
  using (
    (select private.has_role((select auth.uid()), 'admin'::app_role))
    or (select private.has_role((select auth.uid()), 'staff'::app_role))
  );

drop policy if exists "admin manage currency preferences" on public.currency_preferences;
create policy "admin manage currency preferences"
  on public.currency_preferences for all to authenticated
  using ((select private.has_role((select auth.uid()), 'admin'::app_role)))
  with check ((select private.has_role((select auth.uid()), 'admin'::app_role)));

insert into public.currencies (code, name, symbol, is_active)
values
  ('THB', 'Thai Baht', '฿', true),
  ('USD', 'US Dollar', '$', true),
  ('CNY', 'Chinese Yuan', '¥', true),
  ('SGD', 'Singapore Dollar', 'S$', true)
on conflict (code) do update
set name = excluded.name,
    symbol = excluded.symbol,
    is_active = true,
    updated_at = now();

insert into public.currency_preferences (id, default_rate_source)
values (true, 'THB')
on conflict (id) do nothing;
