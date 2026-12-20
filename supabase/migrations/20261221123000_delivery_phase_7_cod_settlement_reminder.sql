-- Phase 7: audit and notify when a COD collection is ready for courier remittance.
create or replace function public.run_delivery_cod_settlement_reminder()
returns trigger language plpgsql security definer set search_path=public,private,pg_temp as $$
declare v_enabled boolean;
begin
 if new.status is not distinct from old.status or new.status <> 'collected' then return new; end if;
 select enabled into v_enabled from public.delivery_automation_settings where automation_key='auto_settlement';
 if not coalesce(v_enabled,false) then return new; end if;
 insert into public.delivery_automation_events(automation_key,entity_type,entity_id,event_type,outcome,details)
 values('auto_settlement','cod_settlement',new.id,'courier_remittance_due','success',
  jsonb_build_object('shipment_id',new.shipment_id,'amount',new.amount,
   'instruction','Courier remittance must be confirmed and reconciled by staff. No cash or ledger entry was generated.'));
 return new;
end $$;
revoke all on function public.run_delivery_cod_settlement_reminder() from public,anon,authenticated;
drop trigger if exists trg_delivery_cod_settlement_reminder on public.delivery_cod_settlements;
create trigger trg_delivery_cod_settlement_reminder after update of status on public.delivery_cod_settlements
for each row execute function public.run_delivery_cod_settlement_reminder();
