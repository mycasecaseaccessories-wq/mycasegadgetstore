export function splitDelimitedLine(line, delimiter) {
  const values = [];
  let value = "";
  let quoted = false;
  let quoteClosed = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        value += '"';
        i += 1;
      } else if (quoted) {
        quoted = false;
        quoteClosed = true;
      } else if (!quoteClosed && value.trim() === "") {
        value = "";
        quoted = true;
      } else {
        throw new Error("Unexpected quote in an unquoted field.");
      }
    } else if (char === delimiter && !quoted) {
      values.push(value.trim());
      value = "";
      quoteClosed = false;
    } else if (quoteClosed && !/\s/.test(char)) {
      throw new Error("Unexpected characters after a closing quote.");
    } else if (!quoteClosed) {
      value += char;
    }
  }
  if (quoted) throw new Error("Unclosed quoted field. Check the quotation marks.");
  values.push(value.trim());
  return values;
}

export function validDate(value) {
  const date = value?.trim() ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`Invalid or missing date: ${date || "(blank)"}. Use YYYY-MM-DD.`);
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new Error(`Invalid calendar date: ${date}`);
  }
  return date;
}

export function validateImportRows(rows, kind, rowNumbers = []) {
  const seenPhones = new Set();
  for (const [index, row] of rows.entries()) {
    const rowNumber = rowNumbers[index] ?? index + 2;
    if (kind === "customers") {
      if (!row.name?.trim()) return `Row ${rowNumber}: customer name is required.`;
      const phone = row.phone?.replace(/[\s-]/g, "") ?? "";
      if (phone && seenPhones.has(phone)) return `Row ${rowNumber}: duplicate phone number ${phone} appears more than once in this import.`;
      if (phone) seenPhones.add(phone);
      continue;
    }
    const dateField = kind === "sales" ? "date" : "ordered_at";
    try {
      validDate(row[dateField]);
    } catch (error) {
      return `Row ${rowNumber}: ${error instanceof Error ? error.message : "Invalid date"}`;
    }
    const quantity = Number(String(row.quantity ?? "").replace(/[, ]/g, ""));
    if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isInteger(quantity)) {
      return `Row ${rowNumber}: quantity must be a positive whole number.`;
    }
    if (kind === "sales") {
      const unitPrice = Number(String(row.unit_price ?? "").replace(/[, ]/g, ""));
      const deposit = row.deposit?.trim() ? Number(String(row.deposit).replace(/[, ]/g, "")) : 0;
      if (!row.customer_name?.trim() || !row.product_name?.trim()) return `Row ${rowNumber}: customer and product names are required.`;
      if (!Number.isFinite(unitPrice) || unitPrice <= 0) return `Row ${rowNumber}: sale unit price must be greater than 0.`;
      if (!Number.isFinite(deposit) || deposit < 0 || deposit > unitPrice * quantity) return `Row ${rowNumber}: deposit must be between 0 and the sale total.`;
      const status = (row.delivery_status || "PENDING").toUpperCase();
      if (!["PENDING", "PREPARING", "SHIPPED", "DELIVERED", "COMPLETED", "CANCELLED", "RETURNED"].includes(status)) return `Row ${rowNumber}: unsupported delivery status ${status}.`;
    } else {
      const unitCost = Number(String(row.unit_cost ?? "").replace(/[, ]/g, ""));
      if (!row.supplier_name?.trim() || !row.product_name?.trim()) return `Row ${rowNumber}: supplier and product names are required.`;
      if (!Number.isFinite(unitCost) || unitCost <= 0) return `Row ${rowNumber}: purchase unit cost must be greater than 0.`;
      const status = (row.cargo_status || "ordered").toLowerCase();
      if (!["ordered", "in_transit", "arrived"].includes(status)) return `Row ${rowNumber}: unsupported cargo status ${status}.`;
    }
  }
  return null;
}

export function parseTable(text, kind) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).map((line, index) => ({ line, lineNumber: index + 1 })).filter(({ line }) => line.trim().length > 0);
  if (lines.length < 2) return { rows: [], error: "Add a header row and at least one data row." };
  const delimiter = lines[0].line.includes("\t") ? "\t" : ",";
  let columns;
  try {
    columns = splitDelimitedLine(lines[0].line, delimiter).map((v) => v.trim().toLowerCase());
  } catch (error) {
    return { rows: [], error: `Header row: ${error instanceof Error ? error.message : "Invalid quoted field."}` };
  }
  const required = kind === "customers" ? ["name"] : kind === "sales" ? ["date", "customer_name", "product_name", "quantity", "unit_price"] : ["ordered_at", "supplier_name", "product_name", "quantity", "unit_cost"];
  const missing = required.filter((key) => !columns.includes(key));
  if (missing.length) return { rows: [], error: `Missing required columns: ${missing.join(", ")}` };
  if (columns.some((column) => !column)) return { rows: [], error: "Blank column header found. Give every column a name." };
  if (new Set(columns).size !== columns.length) return { rows: [], error: "Duplicate column names found. Keep each header only once." };
  const rows = [];
  const rowNumbers = [];
  for (let index = 1; index < lines.length; index += 1) {
    const { line, lineNumber } = lines[index];
    let values;
    try {
      values = splitDelimitedLine(line, delimiter);
    } catch (error) {
      return { rows: [], error: `Row ${lineNumber}: ${error instanceof Error ? error.message : "Invalid quoted field."}` };
    }
    if (values.length !== columns.length) return { rows: [], error: `Row ${lineNumber} has ${values.length} columns; expected ${columns.length}. Check missing or extra tab/comma separators.` };
    rows.push(Object.fromEntries(columns.map((column, valueIndex) => [column, values[valueIndex] ?? ""])));
    rowNumbers.push(lineNumber);
  }
  const validationError = validateImportRows(rows, kind, rowNumbers);
  if (validationError) return { rows: [], error: validationError };
  return { rows, error: null };
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

export async function insertParentWithChild({ createParent, createChild, rollbackParent, entityLabel }) {
  const parent = await createParent();
  try {
    await createChild(parent);
  } catch (itemError) {
    try {
      await rollbackParent(parent);
    } catch (rollbackError) {
      const label = entityLabel.toLowerCase();
      throw new Error(`${entityLabel} item save failed (${errorMessage(itemError)}); ${label} rollback also failed (${errorMessage(rollbackError)}). Please inspect ${label} ${parent.id ?? "record"}.`);
    }
    throw itemError;
  }
  return parent;
}

export function getUnknownProducts(rows, products) {
  const productNames = new Set(products.map((product) => product.name.trim().toLowerCase()));
  return [...new Set(rows.map((row) => row.product_name?.trim()).filter((name) => Boolean(name) && !productNames.has(name.toLowerCase())))];
}

export function mapDeliveryToOrderStatus(deliveryStatus) {
  const status = String(deliveryStatus ?? "PENDING").toUpperCase();
  if (status === "CANCELLED") return "cancelled";
  if (status === "COMPLETED") return "completed";
  if (status === "DELIVERED") return "processing";
  return "pending";
}
