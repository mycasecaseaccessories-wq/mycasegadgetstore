-- Add covering indexes for courier-financial foreign keys that reference actor,
-- courier, remittance, and shipment records. Safe additive change.
CREATE INDEX IF NOT EXISTS courier_remittances_recorded_by_idx
  ON public.courier_remittances (recorded_by);
CREATE INDEX IF NOT EXISTS courier_remittance_allocations_allocated_by_idx
  ON public.courier_remittance_allocations (allocated_by);
CREATE INDEX IF NOT EXISTS courier_remittance_allocations_reversed_by_idx
  ON public.courier_remittance_allocations (reversed_by);
CREATE INDEX IF NOT EXISTS courier_bank_receipts_recorded_by_idx
  ON public.courier_bank_receipts (recorded_by);
CREATE INDEX IF NOT EXISTS courier_bank_receipts_verified_by_idx
  ON public.courier_bank_receipts (verified_by);
CREATE INDEX IF NOT EXISTS courier_bank_receipt_allocations_allocated_by_idx
  ON public.courier_bank_receipt_allocations (allocated_by);
CREATE INDEX IF NOT EXISTS courier_bank_receipt_allocations_reversed_by_idx
  ON public.courier_bank_receipt_allocations (reversed_by);
CREATE INDEX IF NOT EXISTS courier_financial_events_actor_id_idx
  ON public.courier_financial_events (actor_id);
CREATE INDEX IF NOT EXISTS courier_statement_imports_courier_id_idx
  ON public.courier_statement_imports (courier_id);
CREATE INDEX IF NOT EXISTS courier_statement_imports_imported_remittance_id_idx
  ON public.courier_statement_imports (imported_remittance_id);
CREATE INDEX IF NOT EXISTS courier_statement_imports_uploaded_by_idx
  ON public.courier_statement_imports (uploaded_by);
CREATE INDEX IF NOT EXISTS courier_statement_import_rows_matched_shipment_id_idx
  ON public.courier_statement_import_rows (matched_shipment_id);
