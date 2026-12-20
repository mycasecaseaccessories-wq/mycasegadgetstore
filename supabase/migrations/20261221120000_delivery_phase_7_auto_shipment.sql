-- Phase 7: configured automatic shipment creation for processing orders.
create or replace function public.run_delivery_auto_shipment()
returns trigger language plpgsql security definer set search_path=public,private,pg_temp as $$
declare
 v_enabled boolean; v_config jsonb; v_warehouse uuid; v_courier uuid;
 v_customer public.customers%rowtype; v_item public.order_items%rowtype;
 v_created integer:=0; v_order_no text;
begin
 if new.status is not distinct from old.status or new.status <> 'processing' then return new; end if;
 select enabled,config into v_enabled,v_config from public.delivery_automation_settings where automation_key='auto_shipment';
 if not coalesce(v_enabled,false) then return new; end if;
 begin
  v_warehouse := nullif(v_config->>'default_warehouse_id','')::uuid;
  v_courier := nullif(v_config->>'default_courier_id','')::uuid;
 exception when invalid_text_representation then
  insert into public.delivery_automation_events(automation_key,entity_type,entity_id,event_type,outcome,details)
  values('auto_shipment','order',new.id,'shipment_creation','failed',jsonb_build_object('reason','Invalid default warehouse or courier configuration.'));
  return new;
 end;
 if v_warehouse is null or v_courier is null then
  insert into public.delivery_automation_events(automation_key,entity_type,entity_id,event_type,outcome,details)
  values('auto_shipment','order',new.id,'shipment_creation','skipped',jsonb_build_object('reason','Default warehouse and courier must be configured.'));
  return new;
 end if;
 if not exists(select 1 from public.delivery_warehouses where id=v_warehouse and is_active)
 or not exists(select 1 from public.delivery_couriers where id=v_courier and is_active) then
  insert into public.delivery_automation_events(automation_key,entity_type,entity_id,event_type,outcome,details)
  values('auto_shipment','order',new.id,'shipment_creation','failed',jsonb_build_object('reason','Configured warehouse or courier is inactive or missing.'));
  return new;
 end if;
 select * into v_customer from public.customers where id=new.customer_id;
 if new.customer_id is null or coalesce(v_customer.address,'')='' or coalesce(v_customer.phone,new.customer_phone,'')='' then
  insert into public.delivery_automation_events(automation_key,entity_type,entity_id,event_type,outcome,details)
  values('auto_shipment','order',new.id,'shipment_creation','skipped',jsonb_build_object('reason','Customer delivery address or phone is missing.'));
  return new;
 end if;
 v_order_no:=coalesce(new.order_no::text,new.id::text);
 for v_item in select * from public.order_items where order_id=new.id and fulfillment_type='IN_STOCK' loop
  if not exists(select 1 from public.delivery_shipments where order_item_id=v_item.id) then
   insert into public.delivery_shipments(order_id,order_item_id,courier_id,origin_warehouse_id,tracking_number,recipient_name,recipient_phone,address_line,city,region,shipping_fee,cod_amount,delivery_note)
   values(new.id,v_item.id,v_courier,v_warehouse,'AUTO-'||v_order_no||'-'||left(v_item.id::text,8),
    new.customer_name,coalesce(v_customer.phone,new.customer_phone),v_customer.address,v_customer.city,v_customer.region,0,
    case when new.payment_status='paid' then 0 else greatest(0,coalesce(new.balance_amount,new.total,0)) end,
    'Automatically created from order processing. Verify address and COD before dispatch.');
   v_created:=v_created+1;
  end if;
 end loop;
 insert into public.delivery_automation_events(automation_key,entity_type,entity_id,event_type,outcome,details)
 values('auto_shipment','order',new.id,'shipment_creation',case when v_created>0 then 'success' else 'skipped' end,
  jsonb_build_object('shipments_created',v_created,'eligible_items','IN_STOCK only','cod','manual verification required'));
 return new;
end $$;
revoke all on function public.run_delivery_auto_shipment() from public,anon,authenticated;
drop trigger if exists trg_delivery_auto_shipment on public.orders;
create trigger trg_delivery_auto_shipment after update of status on public.orders for each row execute function public.run_delivery_auto_shipment();
