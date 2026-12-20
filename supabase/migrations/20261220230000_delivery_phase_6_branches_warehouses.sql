-- Phase 6: Branch & Warehouse operations. Additive; no existing stock is backfilled or rewritten.
create table if not exists public.delivery_branches (
 id uuid primary key default gen_random_uuid(), code text not null unique check (length(btrim(code)) between 2 and 24),
 name text not null check (length(btrim(name)) > 0), phone text, address text, city text, region text,
 is_active boolean not null default true, notes text, created_by uuid default auth.uid() references auth.users(id) on delete set null,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.delivery_warehouses (
 id uuid primary key default gen_random_uuid(), branch_id uuid not null references public.delivery_branches(id) on delete restrict,
 code text not null check (length(btrim(code)) between 2 and 24), name text not null check (length(btrim(name)) > 0),
 address text, manager_name text, phone text, is_active boolean not null default true, notes text,
 created_by uuid default auth.uid() references auth.users(id) on delete set null, created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(), unique(branch_id, code)
);
create table if not exists public.delivery_warehouse_stock (
 id uuid primary key default gen_random_uuid(), warehouse_id uuid not null references public.delivery_warehouses(id) on delete restrict,
 product_id uuid references public.products(id) on delete restrict, variant_id uuid references public.product_variants(id) on delete restrict,
 sku text, item_name text not null check (length(btrim(item_name)) > 0), quantity numeric(14,2) not null default 0 check (quantity >= 0),
 updated_at timestamptz not null default now(),
 unique nulls not distinct (warehouse_id, product_id, variant_id, sku, item_name)
);
create table if not exists public.delivery_warehouse_movements (
 id uuid primary key default gen_random_uuid(), warehouse_id uuid not null references public.delivery_warehouses(id) on delete restrict,
 stock_id uuid not null references public.delivery_warehouse_stock(id) on delete restrict,
 movement_type text not null check (movement_type in ('opening','inbound','outbound','adjustment_in','adjustment_out','transfer_in','transfer_out')),
 quantity numeric(14,2) not null check (quantity > 0), reference text, note text, related_transfer_id uuid,
 created_by uuid default auth.uid() references auth.users(id) on delete set null, created_at timestamptz not null default now()
);
create table if not exists public.delivery_warehouse_transfers (
 id uuid primary key default gen_random_uuid(), transfer_no text not null unique,
 source_warehouse_id uuid not null references public.delivery_warehouses(id) on delete restrict,
 destination_warehouse_id uuid not null references public.delivery_warehouses(id) on delete restrict,
 status text not null default 'draft' check (status in ('draft','in_transit','completed','cancelled')),
 note text, created_by uuid default auth.uid() references auth.users(id) on delete set null,
 dispatched_at timestamptz, completed_at timestamptz, created_at timestamptz not null default now(),
 check (source_warehouse_id <> destination_warehouse_id)
);
create table if not exists public.delivery_warehouse_transfer_items (
 id uuid primary key default gen_random_uuid(), transfer_id uuid not null references public.delivery_warehouse_transfers(id) on delete cascade,
 item_name text not null, product_id uuid references public.products(id) on delete restrict,
 variant_id uuid references public.product_variants(id) on delete restrict, sku text, quantity numeric(14,2) not null check (quantity > 0)
);
alter table public.delivery_shipments add column if not exists origin_warehouse_id uuid references public.delivery_warehouses(id) on delete set null,
 add column if not exists destination_branch_id uuid references public.delivery_branches(id) on delete set null,
 add column if not exists destination_warehouse_id uuid references public.delivery_warehouses(id) on delete set null;
create index if not exists delivery_warehouses_branch_idx on public.delivery_warehouses(branch_id);
create index if not exists delivery_warehouse_stock_warehouse_idx on public.delivery_warehouse_stock(warehouse_id,item_name);
create index if not exists delivery_warehouse_movements_stock_idx on public.delivery_warehouse_movements(stock_id,created_at desc);
create index if not exists delivery_warehouse_transfers_status_idx on public.delivery_warehouse_transfers(status,created_at desc);
do $$ declare t text; begin
 foreach t in array array['delivery_branches','delivery_warehouses','delivery_warehouse_stock','delivery_warehouse_movements','delivery_warehouse_transfers','delivery_warehouse_transfer_items'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('drop policy if exists %I on public.%I',t||' staff manage',t);
  execute format('create policy %I on public.%I for all to authenticated using (private.has_role((select auth.uid()), ''admin''::app_role) or private.has_role((select auth.uid()), ''staff''::app_role)) with check (private.has_role((select auth.uid()), ''admin''::app_role) or private.has_role((select auth.uid()), ''staff''::app_role))',t||' staff manage',t);
  execute format('grant select, insert, update, delete on public.%I to authenticated',t);
  execute format('revoke all on public.%I from anon',t);
 end loop;
end $$;
drop policy if exists "delivery_warehouse_movements staff manage" on public.delivery_warehouse_movements;
create policy delivery_warehouse_movements_read on public.delivery_warehouse_movements for select to authenticated using (private.has_role((select auth.uid()),'admin'::app_role) or private.has_role((select auth.uid()),'staff'::app_role));
create policy delivery_warehouse_movements_insert on public.delivery_warehouse_movements for insert to authenticated with check (private.has_role((select auth.uid()),'admin'::app_role) or private.has_role((select auth.uid()),'staff'::app_role));
revoke update, delete, truncate on public.delivery_warehouse_movements from authenticated;
create or replace function public.post_delivery_warehouse_movement(p_warehouse_id uuid,p_stock_id uuid,p_type text,p_quantity numeric,p_note text default null,p_reference text default null)
returns uuid language plpgsql security definer set search_path = public, private as $$
declare v_stock public.delivery_warehouse_stock%rowtype; v_id uuid; v_delta numeric;
begin
 if not (private.has_role((select auth.uid()),'admin'::app_role) or private.has_role((select auth.uid()),'staff'::app_role)) then raise exception 'Staff access required'; end if;
 if p_type not in ('opening','inbound','outbound','adjustment_in','adjustment_out') or p_quantity <= 0 then raise exception 'Invalid movement type or quantity'; end if;
 select * into v_stock from public.delivery_warehouse_stock where id=p_stock_id and warehouse_id=p_warehouse_id for update;
 if not found then raise exception 'Stock item not found in selected warehouse'; end if;
 v_delta := case when p_type in ('outbound','adjustment_out') then -p_quantity else p_quantity end;
 if v_stock.quantity + v_delta < 0 then raise exception 'Insufficient warehouse stock'; end if;
 update public.delivery_warehouse_stock set quantity=quantity+v_delta,updated_at=now() where id=p_stock_id;
 insert into public.delivery_warehouse_movements(warehouse_id,stock_id,movement_type,quantity,note,reference) values(p_warehouse_id,p_stock_id,p_type,p_quantity,p_note,p_reference) returning id into v_id;
 return v_id;
end $$;
revoke all on function public.post_delivery_warehouse_movement(uuid,uuid,text,numeric,text,text) from public,anon;
grant execute on function public.post_delivery_warehouse_movement(uuid,uuid,text,numeric,text,text) to authenticated;
create or replace function public.complete_delivery_warehouse_transfer(p_transfer_id uuid)
returns void language plpgsql security definer set search_path = public, private as $$
declare v public.delivery_warehouse_transfers%rowtype; i record; s public.delivery_warehouse_stock%rowtype; v_dest uuid; v_item_count integer;
begin
 if not (private.has_role((select auth.uid()),'admin'::app_role) or private.has_role((select auth.uid()),'staff'::app_role)) then raise exception 'Staff access required'; end if;
 select * into v from public.delivery_warehouse_transfers where id=p_transfer_id for update;
 if not found or v.status <> 'in_transit' then raise exception 'Only in-transit transfers can be completed'; end if;
 select count(*) into v_item_count from public.delivery_warehouse_transfer_items where transfer_id=p_transfer_id;
 if v_item_count=0 then raise exception 'Transfer must contain at least one item'; end if;
 for i in select * from public.delivery_warehouse_transfer_items where transfer_id=p_transfer_id loop
  select * into s from public.delivery_warehouse_stock where warehouse_id=v.source_warehouse_id and product_id is not distinct from i.product_id and variant_id is not distinct from i.variant_id and sku is not distinct from i.sku and item_name=i.item_name for update;
  if not found or s.quantity < i.quantity then raise exception 'Insufficient source stock for %',i.item_name; end if;
  update public.delivery_warehouse_stock set quantity=quantity-i.quantity,updated_at=now() where id=s.id;
  insert into public.delivery_warehouse_movements(warehouse_id,stock_id,movement_type,quantity,related_transfer_id,note) values(v.source_warehouse_id,s.id,'transfer_out',i.quantity,p_transfer_id,'Warehouse transfer');
  select id into v_dest from public.delivery_warehouse_stock where warehouse_id=v.destination_warehouse_id and product_id is not distinct from i.product_id and variant_id is not distinct from i.variant_id and sku is not distinct from i.sku and item_name=i.item_name;
  if v_dest is null then insert into public.delivery_warehouse_stock(warehouse_id,product_id,variant_id,sku,item_name,quantity) values(v.destination_warehouse_id,i.product_id,i.variant_id,i.sku,i.item_name,i.quantity) returning id into v_dest;
  else update public.delivery_warehouse_stock set quantity=quantity+i.quantity,updated_at=now() where id=v_dest; end if;
  insert into public.delivery_warehouse_movements(warehouse_id,stock_id,movement_type,quantity,related_transfer_id,note) values(v.destination_warehouse_id,v_dest,'transfer_in',i.quantity,p_transfer_id,'Warehouse transfer');
 end loop;
 update public.delivery_warehouse_transfers set status='completed',completed_at=now() where id=p_transfer_id;
end $$;
revoke all on function public.complete_delivery_warehouse_transfer(uuid) from public,anon;
grant execute on function public.complete_delivery_warehouse_transfer(uuid) to authenticated;
drop policy if exists "delivery_warehouse_stock staff manage" on public.delivery_warehouse_stock;
create policy delivery_warehouse_stock_read on public.delivery_warehouse_stock for select to authenticated using (private.has_role((select auth.uid()),'admin'::app_role) or private.has_role((select auth.uid()),'staff'::app_role));
create policy delivery_warehouse_stock_insert on public.delivery_warehouse_stock for insert to authenticated with check ((private.has_role((select auth.uid()),'admin'::app_role) or private.has_role((select auth.uid()),'staff'::app_role)) and quantity=0);
revoke update, delete, truncate on public.delivery_warehouse_stock from authenticated;
drop policy if exists "delivery_warehouse_transfers staff manage" on public.delivery_warehouse_transfers;
create policy delivery_warehouse_transfers_read on public.delivery_warehouse_transfers for select to authenticated using (private.has_role((select auth.uid()),'admin'::app_role) or private.has_role((select auth.uid()),'staff'::app_role));
create policy delivery_warehouse_transfers_insert on public.delivery_warehouse_transfers for insert to authenticated with check ((private.has_role((select auth.uid()),'admin'::app_role) or private.has_role((select auth.uid()),'staff'::app_role)) and status in ('draft','in_transit'));
revoke update, delete, truncate on public.delivery_warehouse_transfers from authenticated;
drop policy if exists "delivery_warehouse_transfer_items staff manage" on public.delivery_warehouse_transfer_items;
create policy delivery_warehouse_transfer_items_read on public.delivery_warehouse_transfer_items for select to authenticated using (private.has_role((select auth.uid()),'admin'::app_role) or private.has_role((select auth.uid()),'staff'::app_role));
create policy delivery_warehouse_transfer_items_insert on public.delivery_warehouse_transfer_items for insert to authenticated with check ((private.has_role((select auth.uid()),'admin'::app_role) or private.has_role((select auth.uid()),'staff'::app_role)) and exists (select 1 from public.delivery_warehouse_transfers t where t.id=transfer_id and t.status in ('draft','in_transit')));
revoke update, delete, truncate on public.delivery_warehouse_transfer_items from authenticated;
comment on table public.delivery_warehouse_stock is 'Warehouse-local stock ledger, separate from legacy product stock_in/sold_qty; no backfill.';
comment on table public.delivery_warehouse_movements is 'Immutable warehouse stock movement audit log.';
notify pgrst,'reload schema';