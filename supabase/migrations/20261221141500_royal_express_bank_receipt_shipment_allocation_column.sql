ALTER TABLE public.courier_bank_receipt_allocations
 ADD COLUMN IF NOT EXISTS remittance_allocation_id uuid
 REFERENCES public.courier_remittance_allocations(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS courier_bank_receipt_allocations_remit_alloc_idx
 ON public.courier_bank_receipt_allocations(remittance_allocation_id,created_at DESC);
