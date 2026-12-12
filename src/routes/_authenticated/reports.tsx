import { createFileRoute } from "@tanstack/react-router";
import { RequireAdmin } from "@/components/RequireAdmin";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Download, Printer, TrendingUp, ShoppingBag, Package, CalendarDays, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { formatKS } from "@/lib/format";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/reports")({
  component: () => <RequireAdmin><ReportsPage /></RequireAdmin>,
});

type Row = Record<string, any>;
type Period = "day" | "month" | "year";
const PAGE_SIZE = 1000;

function localDate(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
function bounds(period: Period, date: string, month: string, year: string) {
  if (period === "day") return { from: date, to: date };
  if (period === "month") {
    const [y, m] = month.split("-").map(Number);
    return { from: `${month}-01`, to: localDate(new Date(y, m, 0)) };
  }
  return { from: `${year}-01-01`, to: `${year}-12-31` };
}
function reportDate(value: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Yangon",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(value));
  const year = parts.find((part) => part.type === "year")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  const day = parts.find((part) => part.type === "day")?.value ?? "";
  return `${year}-${month}-${day}`;
}
function inRange(value: string | null | undefined, from: string, to: string) {
  if (!value) return false;
  const day = reportDate(value);
  return day >= from && day <= to;
}
function orderOf(row: Row): Row {
  return Array.isArray(row.order) ? row.order[0] ?? {} : row.order ?? {};
}
function fulfillmentRows(row: Row): Row[] {
  const value = row.fulfillments ?? row.fulfillment ?? [];
  return Array.isArray(value) ? value : value ? [value] : [];
}
function isDelivered(order: Row, fulfillments: Row[]) {
  return fulfillments.some((f) => f.delivered_at || f.status === "delivered") ||
    ["DELIVERED", "COMPLETED"].includes(String(order.delivery_status ?? "").toUpperCase()) ||
    order.status === "completed";
}
function deliveredDate(order: Row, fulfillments: Row[]) {
  const dates = fulfillments.map((f) => f.delivered_at).filter(Boolean).sort();
  return reportDate(dates[0] ?? order.updated_at ?? order.created_at);
}
function keyFor(productId: string | null | undefined, name: string, variantId?: string | null) {
  return variantId || productId || name.trim().toLowerCase();
}
async function fetchAll(build: (from: number, to: number) => any) {
  const rows: Row[] = [];
  for (let offset = 0; offset < 50000; offset += PAGE_SIZE) {
    const { data, error } = await build(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    const page = (data ?? []) as Row[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return rows;
}
function csvCell(value: unknown) {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

function ReportsPage() {
  const now = new Date();
  const today = reportDate(now.toISOString());
  const [period, setPeriod] = useState<Period>("month");
  const [selectedDate, setSelectedDate] = useState(today);
  const [selectedMonth, setSelectedMonth] = useState(today.slice(0, 7));
  const [selectedYear, setSelectedYear] = useState(today.slice(0, 4));
  const range = bounds(period, selectedDate, selectedMonth, selectedYear);

  const { data, isLoading, error } = useQuery({
    queryKey: ["business-reports-v2"],
    queryFn: async () => {
      const [orders, items, purchases, expenses] = await Promise.all([
        fetchAll((from, to) => supabase.from("orders").select("id, order_no, total, status, payment_status, deposit_amount, deposit_paid, balance_amount, delivery_status, order_source, created_at, updated_at").order("created_at", { ascending: true }).range(from, to)),
        fetchAll((from, to) => (supabase.from("order_items" as any) as any).select("id, order_id, product_id, product_name, variant_id, quantity, unit_price, line_total, fulfillment_type, created_at, product:products(product_code), variant_detail:product_variants(variant_code), order:orders(id, order_no, status, delivery_status, order_source, created_at, updated_at), fulfillments:preorder_fulfillments(status, delivered_at)").order("created_at", { ascending: true }).range(from, to)),
        fetchAll((from, to) => (supabase.from("purchase_orders" as any) as any).select("id, po_no, supplier_name, status, total, ordered_at, received_at, items:purchase_order_items(id, product_id, product_name, variant, quantity, unit_cost, line_total, cargo_status, variant_id, product:products(product_code), variant_detail:product_variants(variant_code))").order("ordered_at", { ascending: true }).range(from, to)),
        fetchAll((from, to) => supabase.from("expenses").select("id, amount, category, spent_at").order("spent_at", { ascending: true }).range(from, to)),
      ]);
      return { orders, items, purchases, expenses };
    },
    staleTime: 30_000,
  });

  const report = useMemo(() => {
    const allOrders = data?.orders ?? [];
    const allItems = data?.items ?? [];
    const allPurchases = data?.purchases ?? [];
    const allExpenses = data?.expenses ?? [];
    const orders = allOrders.filter((o) => o.status !== "cancelled" && inRange(o.created_at, range.from, range.to));
    const orderIds = new Set(orders.map((o) => o.id));
    const salesItems = allItems.filter((item) => orderIds.has(item.order_id) && orderOf(item).status !== "cancelled");
    const purchases = allPurchases.filter((po) => inRange(po.ordered_at, range.from, range.to));
    const expenses = allExpenses.filter((e) => inRange(e.spent_at, range.from, range.to));

    const costHistory = new Map<string, { qty: number; unitCost: number; receivedAt: string }[]>();
    for (const po of allPurchases) {
      const poReceived = po.status === "received" || !!po.received_at;
      for (const item of po.items ?? []) {
        if (!poReceived && item.cargo_status !== "arrived") continue;
        const key = keyFor(item.product_id, item.product_name, item.variant_id);
        const qty = Number(item.quantity ?? 0);
        const unitCost = Number(item.unit_cost ?? 0);
        if (qty <= 0 || unitCost < 0) continue;
        const receivedAt = String(po.received_at ?? item.created_at ?? po.ordered_at ?? "");
        const history = costHistory.get(key) ?? [];
        history.push({ qty, unitCost, receivedAt });
        costHistory.set(key, history);
      }
    }

    const productMap = new Map<string, Row>();
    const ensureProduct = (productId: string | null, name: string, variantId?: string | null, productCode?: string | null) => {
      const key = keyFor(productId, name, variantId);
      const existing = productMap.get(key) ?? { key, productId, name, productCode: productCode || null, soldQty: 0, sales: 0, boughtQty: 0, purchases: 0, deliveredQty: 0, deliveredSales: 0, cogs: 0, profit: 0, missingCostQty: 0 };
      productMap.set(key, existing);
      return existing;
    };
    for (const item of salesItems) {
      const product = ensureProduct(item.product_id, item.product_name || "Unknown product", item.variant_id, item.variant_detail?.variant_code || item.product?.product_code);
      product.soldQty += Number(item.quantity ?? 0);
      product.sales += Number(item.line_total ?? 0);
    }
    for (const po of purchases) {
      for (const item of po.items ?? []) {
        const product = ensureProduct(item.product_id, item.product_name || "Unknown product", item.variant_id, item.variant_detail?.variant_code || item.product?.product_code);
        product.boughtQty += Number(item.quantity ?? 0);
        product.purchases += Number(item.line_total ?? (Number(item.quantity ?? 0) * Number(item.unit_cost ?? 0)));
      }
    }

    let deliveredRevenue = 0;
    let knownCogs = 0;
    let missingCostQty = 0;
    let deliveredQty = 0;
    const completedRows: Row[] = [];
    for (const item of allItems) {
      const order = orderOf(item);
      const fulfillments = fulfillmentRows(item);
      if (order.status === "cancelled" || !isDelivered(order, fulfillments)) continue;
      if (!inRange(deliveredDate(order, fulfillments), range.from, range.to)) continue;
      const qty = Number(item.quantity ?? 0);
      const revenue = Number(item.line_total ?? 0);
      const product = ensureProduct(item.product_id, item.product_name || "Unknown product", item.variant_id, item.variant_detail?.variant_code || item.product?.product_code);
      const deliveredOn = deliveredDate(order, fulfillments);
      const history = (costHistory.get(keyFor(item.product_id, item.product_name || "Unknown product", item.variant_id)) ?? [])
        .filter((line) => line.receivedAt && line.receivedAt.slice(0, 10) <= deliveredOn.slice(0, 10));
      const costQty = history.reduce((sum, line) => sum + line.qty, 0);
      const costTotal = history.reduce((sum, line) => sum + line.qty * line.unitCost, 0);
      const unitCostAtDelivery = costQty > 0 ? costTotal / costQty : null;
      const cogs = unitCostAtDelivery === null ? null : unitCostAtDelivery * qty;
      deliveredQty += qty;
      product.deliveredQty += qty;
      product.deliveredSales += revenue;
      deliveredRevenue += revenue;
      if (cogs !== null) {
        knownCogs += cogs;
        product.cogs += cogs;
        product.profit += revenue - cogs;
      } else {
        missingCostQty += qty;
        product.missingCostQty += qty;
      }
      completedRows.push({ name: item.product_name, quantity: qty, revenue, cost: cogs, date: deliveredOn, orderNo: order.order_no, fulfillmentType: item.fulfillment_type ?? "IN_STOCK" });
    }
    const salesTotal = orders.reduce((sum, o) => sum + Number(o.total ?? 0), 0);
    const preorderSales = salesItems.filter((item) => item.fulfillment_type === "PREORDER").reduce((sum, item) => sum + Number(item.line_total ?? 0), 0);
    const inStockSales = salesItems.filter((item) => item.fulfillment_type !== "PREORDER").reduce((sum, item) => sum + Number(item.line_total ?? 0), 0);
    const purchaseTotal = purchases.reduce((sum, po) => sum + Number(po.total ?? 0), 0);
    const collected = orders.reduce((sum, o) => sum + Number(o.deposit_paid ?? o.deposit_amount ?? 0), 0);
    const receivable = orders.reduce((sum, o) => sum + Number(o.balance_amount ?? 0), 0);
    const expenseTotal = expenses.reduce((sum, e) => sum + Number(e.amount ?? 0), 0);
    const grossProfit = deliveredRevenue - knownCogs;
    const netProfit = grossProfit - expenseTotal;

    const buckets = new Map<string, { label: string; sales: number; purchases: number; deliveredProfit: number }>();
    const bucketKey = (date: string) => period === "year" ? reportDate(date).slice(0, 7) : reportDate(date);
    for (const order of orders) {
      const key = bucketKey(order.created_at);
      const b = buckets.get(key) ?? { label: key, sales: 0, purchases: 0, deliveredProfit: 0 };
      b.sales += Number(order.total ?? 0);
      buckets.set(key, b);
    }
    for (const po of purchases) {
      const key = bucketKey(po.ordered_at);
      const b = buckets.get(key) ?? { label: key, sales: 0, purchases: 0, deliveredProfit: 0 };
      b.purchases += Number(po.total ?? 0);
      buckets.set(key, b);
    }
    for (const row of completedRows) {
      const key = bucketKey(row.date);
      const b = buckets.get(key) ?? { label: key, sales: 0, purchases: 0, deliveredProfit: 0 };
      if (row.cost !== null) b.deliveredProfit += row.revenue - row.cost;
      buckets.set(key, b);
    }

    const products = Array.from(productMap.values()).sort((a, b) => b.soldQty - a.soldQty);
    return {
      orders, salesItems, purchases, expenses, products, completedRows,
      salesTotal, preorderSales, inStockSales, purchaseTotal, collected, receivable, expenseTotal,
      deliveredRevenue, knownCogs, grossProfit, netProfit, missingCostQty, deliveredQty,
      buckets: Array.from(buckets.values()).sort((a, b) => a.label.localeCompare(b.label)),
      orderCount: orders.length,
      purchaseCount: purchases.length,
    };
  }, [data, range.from, range.to, period]);

  const exportCsv = () => {
    if (!report) return;
    const rows: unknown[][] = [
      ["MY CASE BUSINESS REPORT", period.toUpperCase(), range.from, range.to],
      [],
      ["SUMMARY", "AMOUNT"],
      ["Sales", report.salesTotal],
      ["Purchases", report.purchaseTotal],
      ["Delivered revenue", report.deliveredRevenue],
      ["COGS (weighted average)", report.knownCogs],
      ["Gross profit", report.grossProfit],
      ["Expenses", report.expenseTotal],
      ["Net profit", report.netProfit],
      ["Deposit recorded on orders", report.collected],
      ["Outstanding balance", report.receivable],
      ["Delivered quantity without recorded cost", report.missingCostQty],
      [],
      ["PRODUCT", "SOLD QTY", "SALES", "PURCHASE QTY", "PURCHASE COST", "DELIVERED QTY", "DELIVERED PROFIT", "MISSING COST QTY"],
      ...report.products.map((p) => [p.name, p.soldQty, p.sales, p.boughtQty, p.purchases, p.deliveredQty, p.profit, p.missingCostQty]),
      [],
      ["PURCHASE ORDERS", "SUPPLIER", "STATUS", "TOTAL", "ORDERED DATE"],
      ...report.purchases.map((p) => [p.po_no, p.supplier_name, p.status, p.total, p.ordered_at]),
      [],
      ["DELIVERED ITEMS", "ORDER", "TYPE", "QTY", "REVENUE", "COST", "DELIVERED DATE"],
      ...report.completedRows.map((r) => [r.name, r.orderNo, r.fulfillmentType, r.quantity, r.revenue, r.cost ?? "COST NOT RECORDED", r.date]),
    ];
    const blob = new Blob(["\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `my-case-${period}-report-${range.from}-to-${range.to}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
    toast.success("Report CSV exported");
  };

  const setQuickPeriod = (next: Period) => {
    setPeriod(next);
    const today = reportDate(new Date().toISOString());
    setSelectedDate(today);
    setSelectedMonth(today.slice(0, 7));
    setSelectedYear(today.slice(0, 4));
  };

  return <div className="space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">MY CASE · BUSINESS REPORTS</p><h2 className="mt-1 text-2xl font-bold">Daily / Monthly / Yearly Closing</h2><p className="text-sm text-muted-foreground">Preorder + In-stock · Sales, purchases, delivered profit and product performance.</p></div>
      <div className="flex gap-2"><Button variant="outline" onClick={() => window.print()}><Printer className="mr-2 h-4 w-4" />Print / PDF</Button><Button variant="outline" onClick={exportCsv} disabled={!report}><Download className="mr-2 h-4 w-4" />Export CSV</Button></div>
    </div>

    <Card><CardContent className="flex flex-wrap items-end gap-3 p-4">
      <div className="min-w-40 space-y-1.5"><Label>Closing type</Label><Select value={period} onValueChange={(v) => setQuickPeriod(v as Period)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="day">Daily closing</SelectItem><SelectItem value="month">Monthly closing</SelectItem><SelectItem value="year">Yearly closing</SelectItem></SelectContent></Select></div>
      {period === "day" && <div className="space-y-1.5"><Label>Date</Label><Input type="date" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} /></div>}
      {period === "month" && <div className="space-y-1.5"><Label>Month</Label><Input type="month" value={selectedMonth} onChange={(e) => setSelectedMonth(e.target.value)} /></div>}
      {period === "year" && <div className="space-y-1.5"><Label>Year</Label><Input type="number" min="2000" max="2100" value={selectedYear} onChange={(e) => setSelectedYear(e.target.value)} className="w-32" /></div>}
      <div className="flex items-center gap-2 text-xs text-muted-foreground"><CalendarDays className="h-4 w-4" />{range.from} → {range.to}</div>
    </CardContent></Card>

    {error && <Card><CardContent className="p-4 text-sm text-destructive">{error instanceof Error ? error.message : "Could not load reports"}</CardContent></Card>}
    {isLoading ? <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">Loading business records…</CardContent></Card> : report && <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Sales" value={formatKS(report.salesTotal)} />
        <Stat label="Purchases" value={formatKS(report.purchaseTotal)} />
        <Stat label="Delivered Gross Profit" value={formatKS(report.grossProfit)} positive={report.grossProfit >= 0} />
        <Stat label="Expenses" value={formatKS(report.expenseTotal)} />
        <Stat label="Net Profit" value={formatKS(report.netProfit)} positive={report.netProfit >= 0} />
        <Stat label="Deposit Recorded" value={formatKS(report.collected)} />
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Orders" value={String(report.orderCount)} />
        <Stat label="Purchase Orders" value={String(report.purchaseCount)} />
        <Stat label="Outstanding Balance" value={formatKS(report.receivable)} />
        <Stat label="Delivered Quantity" value={String(report.deliveredQty)} />
      </div>
      {report.missingCostQty > 0 && <Card className="border-amber-500/40"><CardContent className="flex gap-3 p-4 text-sm"><AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" /><div><p className="font-semibold">Purchase cost is missing for {report.missingCostQty} delivered item(s).</p><p className="text-muted-foreground">Those items are excluded from gross profit instead of guessing their cost. Add the matching product to a received Purchase Order to complete the calculation.</p></div></CardContent></Card>}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardHeader><CardTitle className="flex items-center gap-2 text-base"><TrendingUp className="h-4 w-4" />Sales / Purchase / Profit trend</CardTitle></CardHeader><CardContent className="space-y-3">{report.buckets.length ? report.buckets.map((b) => <div key={b.label} className="space-y-1"><div className="flex justify-between text-xs"><span>{b.label}</span><span>Sales {formatKS(b.sales)} · Purchase {formatKS(b.purchases)} · Profit {formatKS(b.deliveredProfit)}</span></div><div className="grid grid-cols-3 gap-1"><div className="h-2 rounded bg-primary/80" style={{ width: `${Math.max(2, b.sales / Math.max(1, ...report.buckets.map((x) => x.sales)) * 100)}%` }} /><div className="h-2 rounded bg-amber-500/80" style={{ width: `${Math.max(2, b.purchases / Math.max(1, ...report.buckets.map((x) => x.purchases)) * 100)}%` }} /><div className="h-2 rounded bg-emerald-500/80" style={{ width: `${Math.max(2, Math.max(0, b.deliveredProfit) / Math.max(1, ...report.buckets.map((x) => Math.max(0, x.deliveredProfit))) * 100)}%` }} /></div></div>) : <Empty text="No transactions in this period" />}</CardContent></Card>
        <Card><CardHeader><CardTitle className="flex items-center gap-2 text-base"><ShoppingBag className="h-4 w-4" />Sales & collection</CardTitle></CardHeader><CardContent className="space-y-3 text-sm"><Summary label="Sales orders" value={String(report.orderCount)} /><Summary label="Total sales value" value={formatKS(report.salesTotal)} /><Summary label="Preorder sales" value={formatKS(report.preorderSales)} /><Summary label="In-stock sales" value={formatKS(report.inStockSales)} /><Summary label="Deposit recorded on orders" value={formatKS(report.collected)} /><Summary label="Outstanding balance" value={formatKS(report.receivable)} /><Summary label="Delivered sales value" value={formatKS(report.deliveredRevenue)} /></CardContent></Card>
      </div>

      <Card><CardHeader><CardTitle className="flex items-center gap-2 text-base"><Package className="h-4 w-4" />Product sales & purchase performance</CardTitle><p className="text-xs text-muted-foreground">Sorted by quantity sold. Sales and purchases are shown separately; profit is based on delivered items.</p></CardHeader><CardContent className="overflow-x-auto p-0"><table className="w-full min-w-[900px] text-sm"><thead className="bg-muted/40 text-left text-xs uppercase text-muted-foreground"><tr><th className="px-4 py-3">Product / Code</th><th>Sold Qty</th><th>Sales</th><th>Purchased Qty</th><th>Purchase Cost</th><th>Delivered Qty</th><th>Delivered Profit</th><th className="pr-4">Cost Missing</th></tr></thead><tbody>{report.products.map((p) => <tr key={p.key} className="border-t"><td className="px-4 py-3 font-medium">{p.name}<span className="block text-xs text-muted-foreground">{p.productCode || "No product code"}</span></td><td>{p.soldQty}</td><td>{formatKS(p.sales)}</td><td>{p.boughtQty}</td><td>{formatKS(p.purchases)}</td><td>{p.deliveredQty}</td><td className={p.profit >= 0 ? "text-emerald-600" : "text-destructive"}>{formatKS(p.profit)}</td><td className="pr-4">{p.missingCostQty || "—"}</td></tr>)}{!report.products.length && <tr><td colSpan={8}><Empty text="No product sales or purchases in this period" /></td></tr>}</tbody></table></CardContent></Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardHeader><CardTitle className="text-base">Supplier purchase list</CardTitle></CardHeader><CardContent className="overflow-x-auto p-0"><table className="w-full min-w-[560px] text-sm"><thead className="bg-muted/40 text-left text-xs uppercase text-muted-foreground"><tr><th className="px-4 py-3">PO No.</th><th>Supplier</th><th>Status</th><th>Total</th><th className="pr-4">Date</th></tr></thead><tbody>{report.purchases.map((p) => <tr key={p.id} className="border-t"><td className="px-4 py-3">#{p.po_no}</td><td>{p.supplier_name || "—"}</td><td><Badge variant="outline">{p.status}</Badge></td><td>{formatKS(Number(p.total || 0))}</td><td className="pr-4">{p.ordered_at}</td></tr>)}{!report.purchases.length && <tr><td colSpan={5}><Empty text="No purchases in this period" /></td></tr>}</tbody></table></CardContent></Card>
        <Card><CardHeader><CardTitle className="text-base">Delivered product history</CardTitle></CardHeader><CardContent className="overflow-x-auto p-0"><table className="w-full min-w-[560px] text-sm"><thead className="bg-muted/40 text-left text-xs uppercase text-muted-foreground"><tr><th className="px-4 py-3">Product</th><th>Type</th><th>Qty</th><th>Revenue</th><th>Cost</th><th className="pr-4">Date</th></tr></thead><tbody>{report.completedRows.slice(0, 100).map((r, i) => <tr key={i} className="border-t"><td className="px-4 py-3">{r.name}<span className="block text-xs text-muted-foreground">Order #{r.orderNo}</span></td><td><Badge variant="outline">{r.fulfillmentType}</Badge></td><td>{r.quantity}</td><td>{formatKS(r.revenue)}</td><td>{r.cost === null ? <span className="text-amber-600">Not recorded</span> : formatKS(r.cost)}</td><td className="pr-4">{String(r.date).slice(0, 10)}</td></tr>)}{!report.completedRows.length && <tr><td colSpan={6}><Empty text="No delivered products in this period" /></td></tr>}</tbody></table></CardContent></Card>
      </div>
    </>}
  </div>;
}

function Stat({ label, value, positive }: { label: string; value: string; positive?: boolean }) {
  return <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">{label}</p><p className={`mt-1 text-lg font-semibold ${positive === false ? "text-destructive" : positive ? "text-emerald-600" : ""}`}>{value}</p></CardContent></Card>;
}
function Summary({ label, value }: { label: string; value: string }) {
  return <div className="flex items-center justify-between border-b pb-2 last:border-0"><span className="text-muted-foreground">{label}</span><span className="font-medium">{value}</span></div>;
}
function Empty({ text }: { text: string }) {
  return <p className="py-8 text-center text-sm text-muted-foreground">{text}</p>;
}
