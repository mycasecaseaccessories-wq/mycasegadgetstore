import test from "node:test";
import assert from "node:assert/strict";
import { getUnknownProducts, insertParentWithChild, mapDeliveryToOrderStatus, parseTable, splitDelimitedLine, validDate } from "../src/lib/import-validation.js";

test("parses tab-separated values and preserves blank optional fields", () => {
  const result = parseTable("name\tphone\taddress\nAye\t09123\tYangon", "customers");
  assert.equal(result.error, null);
  assert.deepEqual(result.rows[0], { name: "Aye", phone: "09123", address: "Yangon" });
});

test("strips a UTF-8 BOM and preserves physical row numbers", () => {
  const result = parseTable("\uFEFFname,phone\nAye,09123\n,09124", "customers");
  assert.match(result.error, /Row 3: customer name is required/);
});

test("supports quoted CSV commas and escaped quotes", () => {
  assert.deepEqual(splitDelimitedLine('"Aye, Mg","said ""hello"""', ","), ["Aye, Mg", 'said "hello"']);
});

test("rejects duplicate headers and malformed column counts", () => {
  assert.match(parseTable("name,name\nAye,Mg", "customers").error, /Duplicate column/);
  assert.match(parseTable("name,phone\nAye", "customers").error, /has 1 columns; expected 2/);
});

test("rejects unclosed quotes and text after a closing quote", () => {
  assert.match(parseTable('name\n"Aye', "customers").error, /Unclosed quoted field/);
  assert.throws(() => splitDelimitedLine('"Aye"x,09123', ","), /after a closing quote/);
});

test("validates real calendar dates rather than format only", () => {
  assert.equal(validDate("2026-12-08"), "2026-12-08");
  assert.throws(() => validDate("2026-02-30"), /Invalid calendar date/);
  assert.throws(() => validDate("08-12-2026"), /Use YYYY-MM-DD/);
});

test("rejects invalid sale and purchase numeric values", () => {
  const sale = parseTable("date,customer_name,product_name,quantity,unit_price\n2026-12-08,Aye,Case,1,0", "sales");
  assert.match(sale.error, /unit price must be greater than 0/);
  const purchase = parseTable("ordered_at,supplier_name,product_name,quantity,unit_cost\n2026-12-08,Supplier,Case,1,-10", "purchases");
  assert.match(purchase.error, /unit cost must be greater than 0/);
});

test("rejects duplicate customer phones within the import batch", () => {
  const result = parseTable("name,phone\nAye,09-123\nMg,09123", "customers");
  assert.match(result.error, /duplicate phone number 09123/);
});

test("requires all mandatory columns for sales and purchases", () => {
  assert.match(parseTable("date,product_name\n2026-12-08,Case", "sales").error, /Missing required columns: customer_name, quantity, unit_price/);
  assert.match(parseTable("ordered_at,supplier_name\n2026-12-08,Supplier", "purchases").error, /Missing required columns: product_name, quantity, unit_cost/);
});

test("rejects fractional or zero quantities and deposits above the order total", () => {
  const fractional = parseTable("date,customer_name,product_name,quantity,unit_price\n2026-12-08,Aye,Case,1.5,100", "sales");
  assert.match(fractional.error, /quantity must be a positive whole number/);
  const zero = parseTable("ordered_at,supplier_name,product_name,quantity,unit_cost\n2026-12-08,Supplier,Case,0,100", "purchases");
  assert.match(zero.error, /quantity must be a positive whole number/);
  const excessDeposit = parseTable("date,customer_name,product_name,quantity,unit_price,deposit\n2026-12-08,Aye,Case,1,100,101", "sales");
  assert.match(excessDeposit.error, /deposit must be between 0 and the sale total/);
});

test("rejects unsupported delivery and cargo states", () => {
  const sale = parseTable("date,customer_name,product_name,quantity,unit_price,delivery_status\n2026-12-08,Aye,Case,1,100,LOST", "sales");
  assert.match(sale.error, /unsupported delivery status LOST/);
  const purchase = parseTable("ordered_at,supplier_name,product_name,quantity,unit_cost,cargo_status\n2026-12-08,Supplier,Case,1,100,DELIVERED", "purchases");
  assert.match(purchase.error, /unsupported cargo status delivered/);
});

test("rolls back a parent when its child insert fails", async () => {
  const calls = [];
  await assert.rejects(
    insertParentWithChild({
      entityLabel: "Sale",
      createParent: async () => ({ id: "sale-1" }),
      createChild: async () => { calls.push("child"); throw new Error("item constraint failed"); },
      rollbackParent: async (parent) => { calls.push(`rollback:${parent.id}`); },
    }),
    /item constraint failed/,
  );
  assert.deepEqual(calls, ["child", "rollback:sale-1"]);
});

test("reports parent rollback failures with the affected record id", async () => {
  await assert.rejects(
    insertParentWithChild({
      entityLabel: "Purchase order",
      createParent: async () => ({ id: "po-9" }),
      createChild: async () => { throw new Error("line insert failed"); },
      rollbackParent: async () => { throw new Error("delete denied"); },
    }),
    /Purchase order item save failed .*rollback also failed .*po-9/,
  );
});

test("rejects unknown products case-insensitively without duplicating names", () => {
  const rows = [{ product_name: "Case A" }, { product_name: "case a" }, { product_name: "Case B" }];
  const products = [{ id: "p1", name: "CASE A" }];
  assert.deepEqual(getUnknownProducts(rows, products), ["Case B"]);
});

test("maps completed, delivered and cancelled imports to valid order states", () => {
  assert.equal(mapDeliveryToOrderStatus("COMPLETED"), "completed");
  assert.equal(mapDeliveryToOrderStatus("DELIVERED"), "processing");
  assert.equal(mapDeliveryToOrderStatus("CANCELLED"), "cancelled");
  assert.equal(mapDeliveryToOrderStatus("PREPARING"), "pending");
});
