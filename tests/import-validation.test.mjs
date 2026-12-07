import test from "node:test";
import assert from "node:assert/strict";
import { parseTable, splitDelimitedLine, validDate } from "../src/lib/import-validation.mjs";

test("parses tab-separated values and preserves blank optional fields", () => {
  const result = parseTable("name\\tphone\\taddress\\nAye\\t09123\\tYangon", "customers");
  assert.equal(result.error, null);
  assert.deepEqual(result.rows[0], { name: "Aye", phone: "09123", address: "Yangon" });
});

test("strips a UTF-8 BOM and preserves physical row numbers", () => {
  const result = parseTable("\\uFEFFname,phone\\nAye,09123\\n,09124", "customers");
  assert.match(result.error, /Row 3: customer name is required/);
});

test("supports quoted CSV commas and escaped quotes", () => {
  assert.deepEqual(splitDelimitedLine('"Aye, Mg","said ""hello"""', ","), ["Aye, Mg", 'said "hello"']);
});

test("rejects duplicate headers and malformed column counts", () => {
  assert.match(parseTable("name,name\\nAye,Mg", "customers").error, /Duplicate column/);
  assert.match(parseTable("name,phone\\nAye", "customers").error, /expected 2 columns/);
});

test("rejects unclosed quotes and text after a closing quote", () => {
  assert.match(parseTable('name\\n"Aye', "customers").error, /Unclosed quoted field/);
  assert.throws(() => splitDelimitedLine('"Aye"x,09123', ","), /after a closing quote/);
});

test("validates real calendar dates rather than format only", () => {
  assert.equal(validDate("2026-12-08"), "2026-12-08");
  assert.throws(() => validDate("2026-02-30"), /Invalid calendar date/);
  assert.throws(() => validDate("08-12-2026"), /Use YYYY-MM-DD/);
});

test("rejects invalid sale and purchase numeric values", () => {
  const sale = parseTable("date,customer_name,product_name,quantity,unit_price\\n2026-12-08,Aye,Case,1,0", "sales");
  assert.match(sale.error, /unit price must be greater than 0/);
  const purchase = parseTable("ordered_at,supplier_name,product_name,quantity,unit_cost\\n2026-12-08,Supplier,Case,1,-10", "purchases");
  assert.match(purchase.error, /unit cost must be greater than 0/);
});

test("rejects duplicate customer phones within the import batch", () => {
  const result = parseTable("name,phone\\nAye,09-123\\nMg,09123", "customers");
  assert.match(result.error, /duplicate phone number 09123/);
});
