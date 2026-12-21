CREATE TABLE IF NOT EXISTS public.courier_statement_imports (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), courier_id uuid NOT NULL REFERENCES public.delivery_couriers(id) ON DELETE RESTRICT,
 file_name text NOT NULL, transfer_date date NOT NULL, transfer_reference text,
 currency_code text NOT NULL DEFAULT 'MMK' CHECK (length(currency_code)=3),
 status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','imported','rejected')),
 imported_remittance_id uuid REFERENCES public.courier_remittances(id) ON DELETE RESTRICT,
 row_count integer NOT NULL DEFAULT 0 CHECK (row_count>=0), notes text,
 uploaded_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now(), imported_at timestamptz
);
CREATE TABLE IF NOT EXISTS public.courier_statement_import_rows (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), import_id uuid NOT NULL REFERENCES public.courier_statement_imports(id) ON DELETE CASCADE,
 row_number integer NOT NULL CHECK (row_number>0), raw_data jsonb NOT NULL DEFAULT '{}'::jsonb,
 tracking_number text NOT NULL, collected_amount numeric(14,2), actual_delivery_fee numeric(14,2),
 other_deductions numeric(14,2) NOT NULL DEFAULT 0, net_amount numeric(14,2) NOT NULL CHECK (net_amount>0),
 matched_shipment_id uuid REFERENCES public.delivery_shipments(id) ON DELETE RESTRICT,
 match_status text NOT NULL DEFAULT 'unmatched' CHECK (match_status IN ('matched','unmatched','duplicate','mismatch')),
 validation_message text, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(import_id,row_number), UNIQUE(import_id,tracking_number)
);
CREATE INDEX IF NOT EXISTS courier_statement_imports_date_idx ON public.courier_statement_imports(transfer_date DESC,created_at DESC);
CREATE INDEX IF NOT EXISTS courier_statement_rows_tracking_idx ON public.courier_statement_import_rows(tracking_number,match_status);
ALTER TABLE public.courier_statement_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.courier_statement_import_rows ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "courier statement imports staff manage" ON public.courier_statement_imports;
CREATE POLICY "courier statement imports staff manage" ON public.courier_statement_imports FOR ALL TO authenticated
 USING (private.has_role((select auth.uid()),'admin'::app_role) OR private.has_role((select auth.uid()),'staff'::app_role))
 WITH CHECK (private.has_role((select auth.uid()),'admin'::app_role) OR private.has_role((select auth.uid()),'staff'::app_role));
DROP POLICY IF EXISTS "courier statement rows staff manage" ON public.courier_statement_import_rows;
CREATE POLICY "courier statement rows staff manage" ON public.courier_statement_import_rows FOR ALL TO authenticated
 USING (private.has_role((select auth.uid()),'admin'::app_role) OR private.has_role((select auth.uid()),'staff'::app_role))
 WITH CHECK (private.has_role((select auth.uid()),'admin'::app_role) OR private.has_role((select auth.uid()),'staff'::app_role));
GRANT SELECT,INSERT,UPDATE ON public.courier_statement_imports,public.courier_statement_import_rows TO authenticated;
REVOKE ALL ON public.courier_statement_imports,public.courier_statement_import_rows FROM anon;
CREATE OR REPLACE FUNCTION public.confirm_courier_statement_import(p_import_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE imp public.courier_statement_imports%ROWTYPE; row_rec public.courier_statement_import_rows%ROWTYPE;
 st public.delivery_cod_settlements%ROWTYPE; sh public.delivery_shipments%ROWTYPE;
 total_net numeric(14,2):=0; rem_id uuid; alloc_id uuid;
BEGIN
 SELECT * INTO imp FROM public.courier_statement_imports WHERE id=p_import_id FOR UPDATE;
 IF NOT FOUND OR imp.status<>'draft' THEN RAISE EXCEPTION 'Draft statement import not found or access denied'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.courier_statement_import_rows WHERE import_id=p_import_id) THEN RAISE EXCEPTION 'Statement has no data rows'; END IF;
 IF EXISTS(SELECT 1 FROM public.courier_statement_import_rows WHERE import_id=p_import_id AND match_status<>'matched') THEN
   RAISE EXCEPTION 'Resolve unmatched, duplicate or mismatched statement rows before import';
 END IF;
 FOR row_rec IN SELECT * FROM public.courier_statement_import_rows WHERE import_id=p_import_id ORDER BY row_number LOOP
   SELECT * INTO sh FROM public.delivery_shipments WHERE id=row_rec.matched_shipment_id FOR UPDATE;
   IF NOT FOUND OR sh.courier_id IS DISTINCT FROM imp.courier_id OR sh.tracking_number IS DISTINCT FROM row_rec.tracking_number THEN
     RAISE EXCEPTION 'Row % tracking number is not matched to this courier shipment',row_rec.row_number;
   END IF;
   SELECT * INTO st FROM public.delivery_cod_settlements WHERE shipment_id=sh.id AND status IN ('collected','remitted','reconciled')
   ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Row % has no active COD collection',row_rec.row_number; END IF;
   IF row_rec.collected_amount IS NOT NULL AND row_rec.collected_amount<>st.amount THEN RAISE EXCEPTION 'Row % collected COD mismatch; verify COD amount before importing',row_rec.row_number; END IF;
   IF row_rec.actual_delivery_fee IS NOT NULL AND row_rec.actual_delivery_fee<>st.courier_fee_deducted THEN
     RAISE EXCEPTION 'Row % delivery fee differs from approved settlement fee; review and approve adjustment first',row_rec.row_number;
   END IF;
   IF row_rec.other_deductions<>st.other_approved_deductions THEN RAISE EXCEPTION 'Row % other deductions differ from approved settlement deductions',row_rec.row_number; END IF;
   IF abs(row_rec.net_amount-round(st.amount-st.courier_fee_deducted-st.other_approved_deductions,2))>0.01 THEN
     RAISE EXCEPTION 'Row % net amount does not match approved COD less deductions',row_rec.row_number;
   END IF;
   total_net:=total_net+row_rec.net_amount;
 END LOOP;
 IF total_net<=0 THEN RAISE EXCEPTION 'Statement total must be positive'; END IF;
 INSERT INTO public.courier_remittances(courier_id,remittance_reference,transfer_reference,transfer_date,amount,currency_code,notes)
 VALUES(imp.courier_id,'STATEMENT-'||p_import_id::text,imp.transfer_reference,imp.transfer_date,total_net,imp.currency_code,
        'Imported from courier statement: '||imp.file_name) RETURNING id INTO rem_id;
 FOR row_rec IN SELECT * FROM public.courier_statement_import_rows WHERE import_id=p_import_id ORDER BY row_number LOOP
   alloc_id:=public.allocate_courier_remittance(rem_id,row_rec.matched_shipment_id,row_rec.net_amount,
     'Statement import '||p_import_id::text||', row '||row_rec.row_number::text);
 END LOOP;
 UPDATE public.courier_statement_imports SET status='imported',imported_remittance_id=rem_id,imported_at=now() WHERE id=p_import_id;
 INSERT INTO public.courier_financial_events(entity_type,entity_id,action,details)
 VALUES('remittance',rem_id,'statement_imported',jsonb_build_object('import_id',p_import_id,'file_name',imp.file_name,'row_count',imp.row_count,'total_net',total_net));
 RETURN rem_id;
END $$;
REVOKE ALL ON FUNCTION public.confirm_courier_statement_import(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.confirm_courier_statement_import(uuid) TO authenticated;
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('courier-financial-evidence','courier-financial-evidence',false,10485760,
 ARRAY['image/jpeg','image/png','image/webp','application/pdf','text/csv','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
ON CONFLICT(id) DO NOTHING;
DROP POLICY IF EXISTS "courier financial evidence staff read" ON storage.objects;
CREATE POLICY "courier financial evidence staff read" ON storage.objects FOR SELECT TO authenticated
 USING (bucket_id='courier-financial-evidence' AND (private.has_role((select auth.uid()),'admin'::app_role) OR private.has_role((select auth.uid()),'staff'::app_role)));
DROP POLICY IF EXISTS "courier financial evidence staff upload" ON storage.objects;
CREATE POLICY "courier financial evidence staff upload" ON storage.objects FOR INSERT TO authenticated
 WITH CHECK (bucket_id='courier-financial-evidence' AND (private.has_role((select auth.uid()),'admin'::app_role) OR private.has_role((select auth.uid()),'staff'::app_role)));
DROP POLICY IF EXISTS "courier financial evidence staff update" ON storage.objects;
CREATE POLICY "courier financial evidence staff update" ON storage.objects FOR UPDATE TO authenticated
 USING (bucket_id='courier-financial-evidence' AND (private.has_role((select auth.uid()),'admin'::app_role) OR private.has_role((select auth.uid()),'staff'::app_role)))
 WITH CHECK (bucket_id='courier-financial-evidence' AND (private.has_role((select auth.uid()),'admin'::app_role) OR private.has_role((select auth.uid()),'staff'::app_role)));
COMMENT ON TABLE public.courier_statement_imports IS 'Audited staging records for courier CSV/XLSX statements before confirmed import.';
COMMENT ON TABLE public.courier_statement_import_rows IS 'Preview and matching rows for courier statement imports; financial records are only created on confirmation.';
NOTIFY pgrst,'reload schema';