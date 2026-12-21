REVOKE UPDATE ON public.courier_remittances FROM authenticated;
CREATE OR REPLACE FUNCTION public.guard_courier_statement_import_mutation()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE current_status text;
BEGIN
 IF TG_TABLE_NAME='courier_statement_imports' THEN
   IF OLD.status='imported' THEN RAISE EXCEPTION 'Imported statement history is immutable'; END IF;
   IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Statement import records cannot be deleted'; END IF;
   IF NEW.status<>OLD.status AND NOT (OLD.status='draft' AND NEW.status='imported'
      AND NEW.imported_remittance_id IS NOT NULL AND NEW.imported_at IS NOT NULL) THEN
     RAISE EXCEPTION 'Invalid statement import status transition';
   END IF;
   RETURN NEW;
 END IF;
 SELECT status INTO current_status FROM public.courier_statement_imports WHERE id=OLD.import_id;
 IF current_status='imported' THEN RAISE EXCEPTION 'Rows belonging to an imported statement are immutable'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 IF NEW.import_id<>OLD.import_id THEN RAISE EXCEPTION 'Statement row cannot be moved to another import'; END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_courier_statement_import_mutation ON public.courier_statement_imports;
CREATE TRIGGER trg_guard_courier_statement_import_mutation BEFORE UPDATE OR DELETE ON public.courier_statement_imports
 FOR EACH ROW EXECUTE FUNCTION public.guard_courier_statement_import_mutation();
DROP TRIGGER IF EXISTS trg_guard_courier_statement_row_mutation ON public.courier_statement_import_rows;
CREATE TRIGGER trg_guard_courier_statement_row_mutation BEFORE UPDATE OR DELETE ON public.courier_statement_import_rows
 FOR EACH ROW EXECUTE FUNCTION public.guard_courier_statement_import_mutation();
REVOKE ALL ON FUNCTION public.guard_courier_statement_import_mutation() FROM PUBLIC;
NOTIFY pgrst,'reload schema';