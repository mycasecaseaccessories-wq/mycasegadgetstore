-- Phase 7: configurable, idempotent delivery automation foundation.
create table if not exists public.delivery_automation_settings (
  automation_key text primary key check (automation_key in ('auto_shipment','auto_stock_deduction','auto_cod','auto_settlement','auto_return','auto_notification')),
  enabled boolean not null default false,
  config jsonb not null default '{}'::jsonb,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.delivery_automation_settings(automation_key,enabled) values
 ('auto_shipment',false),('auto_stock_deduction',false),('auto_cod',false),
 ('auto_settlement',false),('auto_return',false),('auto_notification',false)
on conflict (automation_key) do nothing;
create table if not exists public.delivery_automation_events (
 id uuid primary key default gen_random_uuid(), automation_key text not null,
 entity_type text not null, entity_id uuid, event_type text not null,
 outcome text not null check (outcome in ('success','skipped','failed')),
 details jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);
create index if not exists delivery_automation_events_created_idx on public.delivery_automation_events(created_at desc);
create index if not exists delivery_automation_events_entity_idx on public.delivery_automation_events(entity_type,entity_id,created_at desc);
alter table public.delivery_automation_settings enable row level security;
alter table public.delivery_automation_events enable row level security;
drop policy if exists "delivery automation settings staff read" on public.delivery_automation_settings;
create policy "delivery automation settings staff read" on public.delivery_automation_settings for select to authenticated
using (private.has_role((select auth.uid()),'admin'::app_role) or private.has_role((select auth.uid()),'staff'::app_role));
drop policy if exists "delivery automation settings admin manage" on public.delivery_automation_settings;
create policy "delivery automation settings admin manage" on public.delivery_automation_settings for all to authenticated
using (private.has_role((select auth.uid()),'admin'::app_role)) with check (private.has_role((select auth.uid()),'admin'::app_role));
drop policy if exists "delivery automation events staff read" on public.delivery_automation_events;
create policy "delivery automation events staff read" on public.delivery_automation_events for select to authenticated
using (private.has_role((select auth.uid()),'admin'::app_role) or private.has_role((select auth.uid()),'staff'::app_role));
grant select on public.delivery_automation_settings, public.delivery_automation_events to authenticated;
grant insert,update,delete on public.delivery_automation_settings to authenticated;
revoke all on public.delivery_automation_settings, public.delivery_automation_events from anon;
revoke insert,update,delete,truncate on public.delivery_automation_events from anon,authenticated;
create or replace function public.run_delivery_status_automation()
returns trigger language plpgsql security definer set search_path=public,private,pg_temp as $$
declare v_enabled boolean; v_id uuid;
begin
 if new.status is not distinct from old.status then return new; end if;
 if new.status='delivered' and new.cod_amount > 0 then
  select enabled into v_enabled from public.delivery_automation_settings where automation_key='auto_cod';
  if coalesce(v_enabled,false) then
   insert into public.delivery_cod_settlements(shipment_id,amount,status,note,collected_at)
   values(new.id,new.cod_amount,'pending','Auto-created COD collection task after delivery; staff must confirm cash collection.',null)
   on conflict (shipment_id) where status <> 'void' do nothing returning id into v_id;
   insert into public.delivery_automation_events(automation_key,entity_type,entity_id,event_type,outcome,details)
   values('auto_cod','shipment',new.id,'delivered_cod_task',case when v_id is null then 'skipped' else 'success' end,
    jsonb_build_object('settlement_id',v_id,'reason','Pending task only; not marked collected.'));
  end if;
 end if;
 if new.status='returned' then
  select enabled into v_enabled from public.delivery_automation_settings where automation_key='auto_return';
  if coalesce(v_enabled,false) then
   if new.order_item_id is not null then
    insert into public.delivery_return_requests(order_id,shipment_id,order_item_id,request_type,reason,status,customer_note)
    values(new.order_id,new.id,new.order_item_id,'return','Automatically opened from shipment returned status','requested',
    'Physical receipt and inspection are required before any restock.') on conflict do nothing returning id into v_id;
   else
    insert into public.delivery_return_requests(order_id,shipment_id,request_type,reason,status,customer_note)
    values(new.order_id,new.id,'return','Automatically opened from shipment returned status','requested',
    'No item-level mapping. Verify returned items manually; no stock is restored automatically.') on conflict do nothing returning id into v_id;
   end if;
   insert into public.delivery_automation_events(automation_key,entity_type,entity_id,event_type,outcome,details)
   values('auto_return','shipment',new.id,'returned_request',case when v_id is null then 'skipped' else 'success' end,
    jsonb_build_object('return_request_id',v_id,'stock_restored',false));
  end if;
 end if;
 return new;
end $$;
revoke all on function public.run_delivery_status_automation() from public,anon,authenticated;
drop trigger if exists trg_delivery_status_automation on public.delivery_shipments;
create trigger trg_delivery_status_automation after update of status on public.delivery_shipments for each row execute function public.run_delivery_status_automation();
