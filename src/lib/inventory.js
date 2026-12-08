export function getInventoryNumbers({ stock_in, sold_qty, reserved_qty, low_stock_threshold = 5 }) {
  const stockIn = Math.max(0, Number(stock_in ?? 0));
  const sold = Math.max(0, Number(sold_qty ?? 0));
  const reserved = Math.max(0, Number(reserved_qty ?? 0));
  const onHand = stockIn - sold;
  const available = onHand - reserved;
  const threshold = Math.max(0, Number(low_stock_threshold ?? 5));
  const state = available <= 0 ? "out" : available <= threshold ? "low" : "ok";
  return { stockIn, sold, reserved, onHand, available, threshold, state };
}

export function calculateStockAdjustment({ stockIn, sold, reserved, quantity, direction }) {
  const current = Number(stockIn);
  const soldQty = Number(sold);
  const reservedQty = Number(reserved);
  const qty = Number(quantity);
  if (![current, soldQty, reservedQty].every(Number.isSafeInteger) || current < 0 || soldQty < 0 || reservedQty < 0) {
    throw new Error("Current stock values must be non-negative whole numbers.");
  }
  if (!Number.isSafeInteger(qty) || qty <= 0) {
    throw new Error("Enter a positive whole-number quantity.");
  }
  if (direction !== "in" && direction !== "out") {
    throw new Error("Choose stock in or stock out.");
  }
  const delta = direction === "in" ? qty : -qty;
  const nextStock = current + delta;
  const committed = soldQty + reservedQty;
  if (!Number.isSafeInteger(nextStock) || nextStock < committed) {
    throw new Error(`Cannot reduce stock below sold + reserved quantity (${committed}).`);
  }
  return { delta, nextStock, committed };
}
