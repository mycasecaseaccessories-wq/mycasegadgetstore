-- Phase C accounting report query indexes.
CREATE INDEX IF NOT EXISTS orders_completed_at_idx
  ON public.orders(completed_at DESC)
  WHERE status = 'completed' AND completed_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS orders_receivable_idx
  ON public.orders(balance_amount DESC)
  WHERE status <> 'cancelled' AND balance_amount > 0;

CREATE INDEX IF NOT EXISTS order_payment_transactions_created_at_idx
  ON public.order_payment_transactions(created_at DESC);

CREATE INDEX IF NOT EXISTS expenses_spent_at_idx
  ON public.expenses(spent_at DESC);

CREATE INDEX IF NOT EXISTS purchase_orders_payable_idx
  ON public.purchase_orders(payment_status)
  WHERE payment_status <> 'paid';
