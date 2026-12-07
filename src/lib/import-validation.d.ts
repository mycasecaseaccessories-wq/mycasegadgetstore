export type ImportKind = "customers" | "sales" | "purchases";
export type ParsedRow = Record<string, string>;
export function splitDelimitedLine(line: string, delimiter: string): string[];
export function validDate(value: string | undefined): string;
export function validateImportRows(rows: ParsedRow[], kind: ImportKind, rowNumbers?: number[]): string | null;
export function parseTable(text: string, kind: ImportKind): { rows: ParsedRow[]; error: string | null };

export function insertParentWithChild<T extends { id?: string }> (args: {
  createParent: () => Promise<T>;
  createChild: (parent: T) => Promise<void>;
  rollbackParent: (parent: T) => Promise<void>;
  entityLabel: string;
}): Promise<T>;

export function getUnknownProducts(rows: ParsedRow[], products: { id: string; name: string }[]): string[];

export function mapDeliveryToOrderStatus(deliveryStatus: string | undefined): "pending" | "processing" | "completed" | "cancelled";
