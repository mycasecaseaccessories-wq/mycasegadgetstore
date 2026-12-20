export type InventoryState = "ok" | "low" | "out";
export function getInventoryNumbers(input: {
  stock_in: number | null | undefined;
  sold_qty: number | null | undefined;
  reserved_qty: number | null | undefined;
  low_stock_threshold?: number | null;
}): {
  stockIn: number;
  sold: number;
  reserved: number;
  onHand: number;
  available: number;
  threshold: number;
  state: InventoryState;
};
export function calculateStockAdjustment(input: {
  stockIn: number;
  sold: number;
  reserved: number;
  quantity: number;
  direction: "in" | "out";
}): { delta: number; nextStock: number; committed: number };
