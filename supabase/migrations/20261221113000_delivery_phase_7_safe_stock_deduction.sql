-- Phase 7: safe, idempotent warehouse deduction for explicitly item-mapped shipments.
-- This affects delivery_warehouse_stock only; legacy product/variant stock is untouched.
create unique index if not exists delivery_warehouse_movements_shipment_ref_uidx
 on public.delivery_warehouse_movements(reference)
 where reference like 'delivery-shipment:%';

create or replace function public.run_delivery_stock_deduction()
returns trigger
language plpgsql
security definer
set search_path=public,private,pg_temp
as $$
declare
 v_enabled boolean;
 v_item public.order_items%rowtype;
 v_stock public.delivery_warehouse_stock%rowtype;
 v_count integer;
 v_reference text;
 v_movement_id uuid;
begin
 if new.status is not distinct from old.status or new.status <> 'picked_up' then return new; end if;
 select enabled into v_enabled from public.delivery_automation_settings where automation_key='auto_stock_deduction';
 if not coalesce(v_enabled,false) then return new; end if;
 v_reference := 'delivery-shipment:' || new.id::text;
 if exists(select 1 from public.delivery_warehouse_movements where reference=v_reference) then
  return new;
 end if;
 if new.origin_warehouse_id is null or new.order_item_id is null then
  insert into public.delivery_automation_events(automation_key,entity_type,entity_id,event_type,outcome,details)
  values('auto_stock_deduction','shipment',new.id,'dispatch_stock_deduction','skipped',
   jsonb_build_object('reason','Origin warehouse or order item mapping is missing.'));
  return new;
 end if;
 select * into v_item from public.order_items where id=new.order_item_id and order_id=new.order_id;
 if not found or v_item.quantity is null or v_item.quantity <= 0 or (v_item.product_id is null and v_item.variant_id is null) then
  insert into public.delivery_automation_events(automation_key,entity_type,entity_id,event_type,outcome,details)
  values('auto_stock_deduction','shipment',new.id,'dispatch_stock_deduction','failed',
   jsonb_build_object('reason','Order item mapping is invalid or has no product/variant.'));
  return new;
 end if;
 if v_item.variant_id is not null then
  select count(*) into v_count from public.delivery_warehouse_stock
   where warehouse_id=new.origin_warehouse_id and variant_id=v_item.variant_id;
  if v_count=1 then
   select * into v_stock from public.delivery_warehouse_stock
    where warehouse_id=new.origin_warehouse_id and variant_id=v_item.variant_id for update;
  end if;
 else
  select count(*) into v_count from public.delivery_warehouse_stock
   where warehouse_id=new.origin_warehouse_id and product_id=v_item.product_id and variant_id is null;
  if v_count=1 then
   select * into v_stock from public.delivery_warehouse_stock
    where warehouse_id=new.origin_warehouse_id and product_id=v_item.product_id and variant_id is null for update;
  end if;
 end if;
 if v_count <> 1 then
  insert into public.delivery_automation_events(automation_key,entity_type,entity_id,event_type,outcome,details)
  values('auto_stock_deduction','shipment',new.id,'dispatch_stock_deduction','failed',
   jsonb_build_object('reason','Expected exactly one matching delivery warehouse stock row.','matches',v_count));
  return new;
 end if;
 if v_stock.quantity < v_item.quantity then
  insert into public.delivery_automation_events(automation_key,entity_type,entity_id,event_type,outcome,details)
  values('auto_stock_deduction','shipment',new.id,'dispatch_stock_deduction','failed',
   jsonb_build_object('reason','Insufficient delivery warehouse stock.','available',v_stock.quantity,'required',v_item.quantity));
  return new;
 end if;
 update public.delivery_warehouse_stock
  set quantity=quantity-v_item.quantity,updated_at=now() where id=v_stock.id;
 insert into public.delivery_warehouse_movements(warehouse_id,stock_id,movement_type,quantity,reference,note)
  values(new.origin_warehouse_id,v_stock.id,'outbound',v_item.quantity,v_reference,
   'Automatic deduction when shipment was picked up; shipment ' || coalesce(new.tracking_number,new.id::text))
  returning id into v_movement_id;
 insert into public.delivery_automation_events(automation_key,entity_type,entity_id,event_type,outcome,details)
 values('auto_stock_deduction','shipment',new.id,'dispatch_stock_deduction','success',
  jsonb_build_object('movement_id',v_movement_id,'stock_id',v_stock.id,'quantity',v_item.quantity));
 return new;
exception when unique_violation then
 return new;
end $$;
revoke all on function public.run_delivery_stock_deduction() from public,anon,authenticated;
drop trigger if exists trg_delivery_stock_deduction on public.delivery_shipments;
create trigger trg_delivery_stock_deduction
 after update of status on public.delivery_shipments
 for each row execute function public.run_delivery_stock_deduction();
