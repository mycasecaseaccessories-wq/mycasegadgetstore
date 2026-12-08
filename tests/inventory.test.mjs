import test from "node:test";
import assert from "node:assert/strict";
import { calculateStockAdjustment, getInventoryNumbers } from "../src/lib/inventory.js";

test("available stock subtracts sold and reserved quantities", () => {
  assert.deepEqual(
    getInventoryNumbers({ stock_in: 20, sold_qty: 5, reserved_qty: 4, low_stock_threshold: 5 }),
    { stockIn: 20, sold: 5, reserved: 4, onHand: 15, available: 11, threshold: 5, state: "ok" },
  );
});

test("low and out stock states use available quantity", () => {
  assert.equal(getInventoryNumbers({ stock_in: 10, sold_qty: 3, reserved_qty: 3, low_stock_threshold: 5 }).state, "low");
  assert.equal(getInventoryNumbers({ stock_in: 10, sold_qty: 4, reserved_qty: 6, low_stock_threshold: 5 }).state, "out");
});

test("stock-in adjustment increases physical stock", () => {
  assert.deepEqual(
    calculateStockAdjustment({ stockIn: 8, sold: 2, reserved: 1, quantity: 3, direction: "in" }),
    { delta: 3, nextStock: 11, committed: 3 },
  );
});

test("stock-out adjustment cannot consume sold or reserved quantities", () => {
  assert.deepEqual(
    calculateStockAdjustment({ stockIn: 10, sold: 2, reserved: 3, quantity: 5, direction: "out" }),
    { delta: -5, nextStock: 5, committed: 5 },
  );
  assert.throws(
    () => calculateStockAdjustment({ stockIn: 10, sold: 2, reserved: 3, quantity: 6, direction: "out" }),
    /sold \+ reserved/,
  );
});

test("stock adjustments reject decimals, zero, and invalid directions", () => {
  const base = { stockIn: 10, sold: 0, reserved: 0, direction: "in" };
  assert.throws(() => calculateStockAdjustment({ ...base, quantity: 0 }), /positive whole-number/);
  assert.throws(() => calculateStockAdjustment({ ...base, quantity: 1.5 }), /positive whole-number/);
  assert.throws(() => calculateStockAdjustment({ ...base, quantity: 1, direction: "other" }), /Choose stock in or stock out/);
});
