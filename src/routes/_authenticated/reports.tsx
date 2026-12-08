import { createFileRoute } from "@tanstack/react-router";
import { RequireAdmin } from "@/components/RequireAdmin";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Download,
  Printer,
  TrendingUp,
  Wallet,
  Package,
  ReceiptText,
  CircleDollarSign,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { formatKS } from "@/lib/format";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/reports")({
  component: () => (
    <RequireAdmin>
      <ReportsPage />
    </RequireAdmin>
  ),
});

type Order = {
  id: string;
  order_no: number;
  customer_name: string | null;
  customer_phone: string | null;
  order_source: string;
  total: number;
  extra_fee: number;
  balance_amount: number;
  deposit_paid: number;
  status: string;
  payment_status: string;
  delivery_status: string;
  created_at: string;
  completed_at: string | null;
};

type Purchase = {
  id: string;
  po_no: number;
  supplier_name: string | null;
  status: string;
  total: number;
  currency: string;
  thb_total: number;
  paid_amount: number;
  payment_status: string;
  ordered_at: string;
  received_at: string | null;
};

type Expense = {
  id: string;
  amount: number;
  category: string;
  spent_at: string;
  note: string | null;
};

type SaleItem = {
  id: string;
  order_id: string;
  product_name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
};

type ItemCost = {
  order_item_id: string;
  unit_cost_mmk: number | null;
  costed_quantity: number;
  line_cost_mmk: number;
  cost_status: string;
};

type InventoryCostRow = {
  product_id: string | null;
  variant_id: string | null;
  average_cost_mmk: number | null;
  costed_stock_qty: number;
};

type CostSetupRow = {
  key: string;
  id: string;
  type: "product" | "variant";
  productName: string;
  detail: string;
  onHand: number;
  costedQty: number;
  uncostedQty: number;
  averageCost: number | null;
};

function localDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function myanmarDateString(value: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Yangon",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value));
}

function myanmarStart(date: string) {
  return new Date(`${date}T00:00:00+06:30`).toISOString();
}

function myanmarNextDay(date: string) {
  const value = new Date(`${date}T00:00:00+06:30`);
  value.setUTCDate(value.getUTCDate() + 1);
  return value.toISOString();
}

function csvValue(value: unknown) {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

function ReportsPage() {
  const qc = useQueryClient();
  const today = new Date();
  const [from, setFrom] = useState(localDate(new Date(today.getFullYear(), today.getMonth(), 1)));
  const [to, setTo] = useState(localDate(today));
  const [openingCosts, setOpeningCosts] = useState<Record<string, string>>({});
  const [savingCostKey, setSavingCostKey] = useState<string | null>(null);

  const validRange = Boolean(from && to && from <= to);
  const rangeStart = validRange ? myanmarStart(from) : "";
  const rangeEnd = validRange ? myanmarNextDay(to) : "";
  const queryEnabled = validRange;

  const { data: orders = [], isLoading: ordersLoading, error: ordersError } = useQuery({
    queryKey: ["accounting-orders", from, to],
    enabled: queryEnabled,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("orders")
        .select("id, order_no, customer_name, customer_phone, order_source, total, extra_fee, balance_amount, deposit_paid, status, payment_status, delivery_status, created_at, completed_at")
        .gte("created_at", rangeStart)
        .lt("created_at", rangeEnd)
        .neq("status", "cancelled")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Order[];
    },
  });

  const { data: recognizedSales = [], isLoading: recognizedSalesLoading, error: recognizedSalesError } = useQuery({
    queryKey: ["accounting-recognized-sales", from, to],
    enabled: queryEnabled,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("orders")
        .select("id, order_no, customer_name, customer_phone, order_source, total, extra_fee, balance_amount, deposit_paid, status, payment_status, delivery_status, created_at, completed_at")
        .eq("status", "completed")
        .gte("completed_at", rangeStart)
        .lt("completed_at", rangeEnd)
        .order("completed_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Order[];
    },
  });

  const { data: purchases = [], isLoading: purchasesLoading, error: purchasesError } = useQuery({
    queryKey: ["accounting-purchases", from, to],
    enabled: queryEnabled,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("purchase_orders")
        .select("id, po_no, supplier_name, status, total, currency, thb_total, paid_amount, payment_status, ordered_at, received_at")
        .gte("ordered_at", from)
        .lte("ordered_at", to)
        .order("ordered_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Purchase[];
    },
  });

  const { data: expenses = [], isLoading: expensesLoading, error: expensesError } = useQuery({
    queryKey: ["accounting-expenses", from, to],
    enabled: queryEnabled,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("expenses")
        .select("id, amount, category, spent_at, note")
        .gte("spent_at", from)
        .lte("spent_at", to)
        .order("spent_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Expense[];
    },
  });

  const { data: payments = [], isLoading: paymentsLoading, error: paymentsError } = useQuery({
    queryKey: ["accounting-payment-transactions", from, to],
    enabled: queryEnabled,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("order_payment_transactions")
        .select("id, payment_kind, amount, created_at")
        .gte("created_at", rangeStart)
        .lt("created_at", rangeEnd)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: receivableOrders = [], error: receivableError } = useQuery({
    queryKey: ["accounting-current-receivables"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("orders")
        .select("order_no, customer_name, customer_phone, balance_amount, created_at")
        .neq("status", "cancelled")
        .gt("balance_amount", 0);
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: payableOrders = [], error: payableError } = useQuery({
    queryKey: ["accounting-current-payables"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("purchase_orders")
        .select("supplier_name, total, paid_amount, ordered_at, po_no")
        .neq("payment_status", "paid");
      if (error) throw error;
      return data ?? [];
    },
  });

  const completedOrderIds = useMemo(
    () => recognizedSales.map((order) => order.id),
    [recognizedSales],
  );

  const { data: saleItems = [], isLoading: saleItemsLoading, error: saleItemsError } = useQuery({
    queryKey: ["accounting-completed-order-items", completedOrderIds],
    enabled: completedOrderIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("order_items")
        .select("id, order_id, product_name, quantity, unit_price, line_total")
        .in("order_id", completedOrderIds);
      if (error) throw error;
      return (data ?? []) as SaleItem[];
    },
  });

  const saleItemIds = useMemo(() => saleItems.map((item) => item.id), [saleItems]);

  const { data: itemCosts = [], isLoading: itemCostsLoading, error: itemCostsError } = useQuery({
    queryKey: ["accounting-order-item-costs", saleItemIds],
    enabled: saleItemIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("order_item_costs")
        .select("order_item_id, unit_cost_mmk, costed_quantity, line_cost_mmk, cost_status")
        .in("order_item_id", saleItemIds);
      if (error) throw error;
      return (data ?? []) as ItemCost[];
    },
  });

  const { data: stockProducts = [], error: stockProductsError } = useQuery({
    queryKey: ["accounting-cost-setup-products"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("products")
        .select("id, name, stock_in, sold_qty")
        .order("name");
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: stockVariants = [], error: stockVariantsError } = useQuery({
    queryKey: ["accounting-cost-setup-variants"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("product_variants")
        .select("id, product_id, name, size, color, stock_in, sold_qty")
        .order("name");
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: inventoryCosts = [], error: inventoryCostsError } = useQuery({
    queryKey: ["accounting-inventory-costs"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("inventory_costs")
        .select("product_id, variant_id, average_cost_mmk, costed_stock_qty");
      if (error) throw error;
      return (data ?? []) as InventoryCostRow[];
    },
  });

  const costSetupRows = useMemo<CostSetupRow[]>(() => {
    const costByProduct = new Map<string, InventoryCostRow>();
    const costByVariant = new Map<string, InventoryCostRow>();
    inventoryCosts.forEach((row) => {
      if (row.product_id) costByProduct.set(row.product_id, row);
      if (row.variant_id) costByVariant.set(row.variant_id, row);
    });
    const productById = new Map(stockProducts.map((product) => [product.id, product]));
    const variantProductIds = new Set(stockVariants.map((variant) => variant.product_id));
    const rows: CostSetupRow[] = [];

    stockProducts.forEach((product) => {
      const onHand = Math.max(0, Number(product.stock_in ?? 0) - Number(product.sold_qty ?? 0));
      const cost = costByProduct.get(product.id);
      const costedQty = Math.max(0, Number(cost?.costed_stock_qty ?? 0));
      const uncostedQty = Math.max(0, onHand - costedQty);
      if (uncostedQty > 0 && (!variantProductIds.has(product.id) || onHand > 0)) {
        rows.push({
          key: `product:${product.id}`,
          id: product.id,
          type: "product",
          productName: product.name,
          detail: "Main product stock",
          onHand,
          costedQty,
          uncostedQty,
          averageCost: cost?.average_cost_mmk ?? null,
        });
      }
    });

    stockVariants.forEach((variant) => {
      const product = productById.get(variant.product_id);
      const onHand = Math.max(0, Number(variant.stock_in ?? 0) - Number(variant.sold_qty ?? 0));
      const cost = costByVariant.get(variant.id);
      const costedQty = Math.max(0, Number(cost?.costed_stock_qty ?? 0));
      const uncostedQty = Math.max(0, onHand - costedQty);
      if (uncostedQty > 0) {
        rows.push({
          key: `variant:${variant.id}`,
          id: variant.id,
          type: "variant",
          productName: product?.name ?? "Unknown product",
          detail: [variant.color, variant.size, variant.name].filter(Boolean).join(" · "),
          onHand,
          costedQty,
          uncostedQty,
          averageCost: cost?.average_cost_mmk ?? null,
        });
      }
    });
    return rows.sort((a, b) => a.productName.localeCompare(b.productName) || a.detail.localeCompare(b.detail));
  }, [inventoryCosts, stockProducts, stockVariants]);

  const costByItemId = useMemo(
    () => new Map(itemCosts.map((cost) => [cost.order_item_id, cost])),
    [itemCosts],
  );

  const metrics = useMemo(() => {
    const completedOrders = recognizedSales;
    const bookedSales = orders.reduce((sum, order) => sum + Number(order.total ?? 0), 0);
    const sales = completedOrders.reduce((sum, order) => sum + Number(order.total ?? 0), 0);
    const cogs = itemCosts.reduce((sum, cost) => sum + Number(cost.line_cost_mmk ?? 0), 0);
    const expenseCost = expenses.reduce((sum, row) => sum + Number(row.amount ?? 0), 0);
    const purchaseCost = purchases.reduce((sum, row) => sum + Number(row.total ?? 0), 0);
    const collected = payments.reduce(
      (sum, row) => sum + (row.payment_kind === "refund" ? -Number(row.amount ?? 0) : Number(row.amount ?? 0)),
      0,
    );
    const receivable = receivableOrders.reduce((sum, row) => sum + Number(row.balance_amount ?? 0), 0);
    const payable = payableOrders.reduce(
      (sum, row) => sum + Math.max(0, Number(row.total ?? 0) - Number(row.paid_amount ?? 0)),
      0,
    );
    const inventoryValue = inventoryCosts.reduce(
      (sum, row) => sum + Number(row.average_cost_mmk ?? 0) * Number(row.costed_stock_qty ?? 0),
      0,
    );
    const uncostedStockUnits = costSetupRows.reduce((sum, row) => sum + row.uncostedQty, 0);
    const costedLines = saleItems.filter((item) => costByItemId.get(item.id)?.cost_status === "costed").length;
    const incompleteLines = saleItems.filter((item) => costByItemId.get(item.id)?.cost_status !== "costed").length;
    const grossProfit = sales - cogs;
    return {
      bookedSales,
      sales,
      cogs,
      expenseCost,
      purchaseCost,
      collected,
      receivable,
      payable,
      inventoryValue,
      uncostedStockUnits,
      grossProfit,
      netProfit: grossProfit - expenseCost,
      completedOrders: completedOrders.length,
      costedLines,
      incompleteLines,
      costComplete: incompleteLines === 0,
    };
  }, [orders, recognizedSales, itemCosts, expenses, purchases, payments, receivableOrders, payableOrders, inventoryCosts, costSetupRows, saleItems, costByItemId]);

  const customerHistory = useMemo(() => {
    const map = new Map<string, { name: string; phone: string; orders: number; total: number; paid: number; balance: number }>();
    orders.forEach((order) => {
      const key = order.customer_phone || order.customer_name || order.id;
      const current = map.get(key) ?? {
        name: order.customer_name || "Guest customer",
        phone: order.customer_phone || "",
        orders: 0,
        total: 0,
        paid: 0,
        balance: 0,
      };
      current.orders += 1;
      current.total += Number(order.total ?? 0);
      current.paid += Math.max(0, Number(order.total ?? 0) - Number(order.balance_amount ?? 0));
      current.balance += Number(order.balance_amount ?? 0);
      map.set(key, current);
    });
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [orders]);

  const supplierDebts = useMemo(() => {
    const map = new Map<string, number>();
    payableOrders.forEach((row) => {
      const name = row.supplier_name || "Unassigned supplier";
      map.set(name, (map.get(name) ?? 0) + Math.max(0, Number(row.total ?? 0) - Number(row.paid_amount ?? 0)));
    });
    return Array.from(map.entries()).map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount);
  }, [payableOrders]);

  const expenseCategories = useMemo(() => {
    const map = new Map<string, number>();
    expenses.forEach((row) => map.set(row.category, (map.get(row.category) ?? 0) + Number(row.amount ?? 0)));
    return Array.from(map.entries()).map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount);
  }, [expenses]);

  const groupSalesByMonth = Boolean(from && to && (new Date(to).getTime() - new Date(from).getTime()) > 60 * 24 * 60 * 60 * 1000);
  const byDay = useMemo(() => {
    const map = new Map<string, number>();
    recognizedSales.forEach((order) => {
      const localDate = myanmarDateString(order.completed_at ?? order.created_at);
      const period = groupSalesByMonth ? localDate.slice(0, 7) : localDate;
      map.set(period, (map.get(period) ?? 0) + Number(order.total ?? 0));
    });
    return Array.from(map.entries()).sort().map(([date, total]) => ({ date, total }));
  }, [recognizedSales, groupSalesByMonth]);

  const reportLoading = ordersLoading || recognizedSalesLoading || purchasesLoading || expensesLoading || paymentsLoading || saleItemsLoading || itemCostsLoading;
  const reportError = ordersError || recognizedSalesError || purchasesError || expensesError || paymentsError || saleItemsError || itemCostsError;
  const costSetupError = stockProductsError || stockVariantsError || inventoryCostsError;

  const setPeriod = (period: "today" | "month" | "year" | "30days") => {
    const now = new Date();
    const end = localDate(now);
    let start = end;
    if (period === "month") start = localDate(new Date(now.getFullYear(), now.getMonth(), 1));
    if (period === "year") start = localDate(new Date(now.getFullYear(), 0, 1));
    if (period === "30days") {
      const d = new Date(now);
      d.setDate(d.getDate() - 29);
      start = localDate(d);
    }
    setFrom(start);
    setTo(end);
  };

  const saveOpeningCost = async (row: CostSetupRow) => {
    const value = Number(openingCosts[row.key]);
    if (!Number.isFinite(value) || value <= 0) {
      toast.error("Enter an opening unit cost greater than zero.");
      return;
    }
    setSavingCostKey(row.key);
    try {
      const { data, error } = await supabase.rpc("set_opening_inventory_cost", {
        p_product_id: row.type === "product" ? row.id : null,
        p_variant_id: row.type === "variant" ? row.id : null,
        p_unit_cost_mmk: value,
      });
      if (error) throw error;
      toast.success(`Opening cost saved for ${data} units.`);
      setOpeningCosts((current) => ({ ...current, [row.key]: "" }));
      await qc.invalidateQueries({ queryKey: ["accounting-inventory-costs"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save opening stock cost.");
    } finally {
      setSavingCostKey(null);
    }
  };

  const exportCsv = () => {
    const rows: unknown[][] = [
      ["Section", "Reference", "Party", "Status", "Amount (MMK)", "COGS (MMK)", "Date"],
      ...recognizedSales.map((order) => {
        const relatedItems = saleItems.filter((item) => item.order_id === order.id);
        const cogs = relatedItems.reduce((sum, item) => sum + Number(costByItemId.get(item.id)?.line_cost_mmk ?? 0), 0);
        return ["RECOGNIZED SALE", order.order_no, order.customer_name, order.status, order.total, cogs, order.completed_at ?? order.created_at];
      }),
      ...orders.map((order) => ["ORDER BOOKING", order.order_no, order.customer_name, order.status, order.total, "", order.created_at]),
      ...purchases.map((purchase) => ["PURCHASE", purchase.po_no, purchase.supplier_name, purchase.payment_status, purchase.total, "", purchase.ordered_at]),
      ...expenses.map((expense) => ["EXPENSE", expense.category, expense.note, "paid", expense.amount, "", expense.spent_at]),
      ["SUMMARY", "", "", metrics.costComplete ? "Complete COGS" : "Incomplete COGS", metrics.sales, metrics.cogs, `${from} to ${to}`],
      ["SUMMARY", "", "", "Gross profit", metrics.grossProfit, "", ""],
      ["SUMMARY", "", "", "Net profit", metrics.netProfit, "", ""],
    ];
    const blob = new Blob(["\uFEFF" + rows.map((row) => row.map(csvValue).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `my-case-accounting-${from}-to-${to}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
    toast.success("Accounting report exported.");
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">Phase C · Accounting</p>
          <h2 className="mt-1 text-2xl font-bold">Profit & Loss Reports</h2>
          <p className="text-sm text-muted-foreground">Sales revenue, weighted-average COGS, expenses, cash collections and outstanding balances</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => window.print()}><Printer className="mr-2 h-4 w-4" />Print / PDF</Button>
          <Button variant="outline" onClick={exportCsv} disabled={reportLoading}><Download className="mr-2 h-4 w-4" />Export CSV</Button>
        </div>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 p-4">
          <div className="space-y-1.5"><Label>From</Label><Input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></div>
          <div className="space-y-1.5"><Label>To</Label><Input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => setPeriod("today")}>Today</Button>
            <Button size="sm" variant="secondary" onClick={() => setPeriod("month")}>This month</Button>
            <Button size="sm" variant="secondary" onClick={() => setPeriod("year")}>This year</Button>
            <Button size="sm" variant="secondary" onClick={() => setPeriod("30days")}>Last 30 days</Button>
          </div>
        </CardContent>
      </Card>

      {!validRange && <p className="text-sm text-destructive">Please choose a valid date range. The start date must not be after the end date.</p>}
      {reportError && <Card><CardContent className="p-4 text-sm text-destructive">Could not load accounting data: {reportError.message}</CardContent></Card>}
      {costSetupError && <Card><CardContent className="p-4 text-sm text-destructive">Could not load opening stock cost setup: {costSetupError.message}</CardContent></Card>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Completed sales" value={formatKS(metrics.sales)} icon={<TrendingUp className="h-4 w-4" />} />
        <Stat label="Cost of goods sold" value={formatKS(metrics.cogs)} icon={<Package className="h-4 w-4" />} />
        <Stat label="Gross profit" value={metrics.costComplete ? formatKS(metrics.grossProfit) : "Incomplete"} positive={metrics.grossProfit >= 0} />
        <Stat label="Operating expenses" value={formatKS(metrics.expenseCost)} icon={<ReceiptText className="h-4 w-4" />} />
        <Stat label="Net profit" value={metrics.costComplete ? formatKS(metrics.netProfit) : "Incomplete"} positive={metrics.netProfit >= 0} />
        <Stat label="Cash collected" value={formatKS(metrics.collected)} icon={<Wallet className="h-4 w-4" />} />
      </div>

      {!metrics.costComplete && metrics.completedOrders > 0 && (
        <Card className="border-amber-500/40">
          <CardContent className="flex items-start gap-3 p-4">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div className="space-y-1">
              <p className="font-medium">Profit is incomplete because some completed sales do not have a verified inventory cost.</p>
              <p className="text-sm text-muted-foreground">
                Known COGS: {formatKS(metrics.cogs)} · Costed lines: {metrics.costedLines} · Missing or partial lines: {metrics.incompleteLines}.
                Set opening stock costs below, then future purchases will update weighted-average costs automatically.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        <Stat label="Open order receivables" value={formatKS(metrics.receivable)} icon={<CircleDollarSign className="h-4 w-4" />} />
        <Stat label="Supplier payables" value={formatKS(metrics.payable)} icon={<Wallet className="h-4 w-4" />} />
        <Stat label="Purchase orders (period)" value={formatKS(metrics.purchaseCost)} icon={<Package className="h-4 w-4" />} />
        <Stat label="Order bookings (period)" value={formatKS(metrics.bookedSales)} />
        <Stat label="Inventory at cost" value={formatKS(metrics.inventoryValue)} />
        <Stat label="Uncosted stock units" value={String(metrics.uncostedStockUnits)} positive={metrics.uncostedStockUnits === 0} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">{groupSalesByMonth ? "Monthly recognized sales" : "Daily recognized sales"}</CardTitle></CardHeader>
          <CardContent>
            {byDay.length ? (
              <div className="space-y-3">
                {byDay.map((row) => {
                  const max = Math.max(...byDay.map((item) => item.total), 1);
                  return (
                    <div key={row.date} className="flex items-center gap-3 text-sm">
                      <span className="w-24 shrink-0 text-muted-foreground">{row.date}</span>
                      <div className="h-2 flex-1 rounded-full bg-muted"><div className="h-2 rounded-full bg-primary" style={{ width: `${Math.max(3, Math.round((row.total / max) * 100))}%` }} /></div>
                      <span className="w-28 text-right font-medium">{formatKS(row.total)}</span>
                    </div>
                  );
                })}
              </div>
            ) : <Empty text={reportLoading ? "Loading…" : "No completed sales in this range"} />}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Profit & loss breakdown</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <Summary label="Completed sales revenue" value={formatKS(metrics.sales)} />
            <Summary label="Less: Cost of goods sold" value={formatKS(metrics.cogs)} />
            <Summary label="Gross profit (known cost)" value={formatKS(metrics.grossProfit)} />
            <Summary label="Less: Operating expenses" value={formatKS(metrics.expenseCost)} />
            <div className="border-t pt-3"><Summary label="Net profit (known cost)" value={formatKS(metrics.netProfit)} /></div>
            <p className="text-xs text-muted-foreground">Purchase orders are inventory acquisitions, not immediate expenses. Their value is recognized in profit and loss as COGS when the related goods are sold and the order is completed.</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">Customer receivables</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            <Summary label="Outstanding customer balance" value={formatKS(metrics.receivable)} />
            {receivableError && <p className="text-sm text-destructive">{receivableError.message}</p>}
            {receivableOrders.slice(0, 8).map((row, index) => (
              <div key={`${row.order_no}-${index}`} className="flex items-center justify-between gap-3 border-b pb-2 text-sm last:border-0">
                <div className="min-w-0"><p className="truncate font-medium">{row.customer_name || "Guest customer"}</p><p className="text-xs text-muted-foreground">#{row.order_no} · {myanmarDateString(row.created_at)}</p></div>
                <span className="shrink-0 font-semibold text-amber-600">{formatKS(Number(row.balance_amount))}</span>
              </div>
            ))}
            {!receivableOrders.length && <Empty text="No outstanding customer balances" />}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Supplier payables</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            <Summary label="Outstanding supplier balance" value={formatKS(metrics.payable)} />
            {payableError && <p className="text-sm text-destructive">{payableError.message}</p>}
            {supplierDebts.slice(0, 8).map((row) => (
              <div key={row.name} className="flex items-center justify-between gap-3 border-b pb-2 text-sm last:border-0">
                <span className="truncate font-medium">{row.name}</span>
                <span className="shrink-0 font-semibold text-amber-600">{formatKS(row.amount)}</span>
              </div>
            ))}
            {!supplierDebts.length && <Empty text="No outstanding supplier balances" />}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">Operating expenses by category</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {expenseCategories.map((row) => <Summary key={row.category} label={row.category} value={formatKS(row.amount)} />)}
          {!expenseCategories.length && <Empty text={expensesLoading ? "Loading…" : "No expenses in this range"} />}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><CircleDollarSign className="h-4 w-4" />Opening stock cost setup</CardTitle>
          <p className="text-sm text-muted-foreground">Enter the current purchase cost per unit for existing stock that has no recorded cost. This values only the uncosted units currently on hand.</p>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="bg-muted/40 text-left text-xs uppercase text-muted-foreground">
              <tr><th className="px-4 py-3">Product / Variant</th><th>On hand</th><th>Costed units</th><th>Uncosted units</th><th>Current average</th><th className="pr-4">Opening unit cost (MMK)</th></tr>
            </thead>
            <tbody>
              {costSetupRows.map((row) => (
                <tr key={row.key} className="border-t">
                  <td className="px-4 py-3"><p className="font-medium">{row.productName}</p><p className="text-xs text-muted-foreground">{row.detail}</p></td>
                  <td>{row.onHand}</td>
                  <td>{row.costedQty}</td>
                  <td className="font-semibold text-amber-600">{row.uncostedQty}</td>
                  <td>{row.averageCost === null ? "—" : formatKS(row.averageCost)}</td>
                  <td className="pr-4">
                    <div className="flex items-center gap-2">
                      <Input className="w-32" type="number" min="0.01" step="0.01" placeholder="MMK / unit" value={openingCosts[row.key] ?? ""} onChange={(event) => setOpeningCosts((current) => ({ ...current, [row.key]: event.target.value }))} />
                      <Button size="sm" onClick={() => saveOpeningCost(row)} disabled={savingCostKey === row.key}>{savingCostKey === row.key ? "Saving…" : "Save"}</Button>
                    </div>
                  </td>
                </tr>
              ))}
              {!costSetupRows.length && <tr><td colSpan={6}><Empty text={costSetupError ? "Cost setup unavailable" : "All on-hand stock has a recorded cost"} /></td></tr>}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Customer sales history</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[680px] text-sm">
            <thead className="bg-muted/40 text-left text-xs uppercase text-muted-foreground"><tr><th className="px-4 py-3">Customer</th><th>Phone</th><th>Orders</th><th>Total</th><th>Paid</th><th className="pr-4">Balance</th></tr></thead>
            <tbody>
              {customerHistory.map((row) => <tr key={`${row.name}-${row.phone}`} className="border-t"><td className="px-4 py-3 font-medium">{row.name}</td><td>{row.phone || "—"}</td><td>{row.orders}</td><td>{formatKS(row.total)}</td><td className="text-emerald-600">{formatKS(row.paid)}</td><td className="pr-4 text-amber-600">{formatKS(row.balance)}</td></tr>)}
              {!customerHistory.length && <tr><td colSpan={6}><Empty text="No customer orders in this range" /></td></tr>}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Recent period transactions</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[800px] text-sm">
            <thead className="bg-muted/40 text-left text-xs uppercase text-muted-foreground"><tr><th className="px-4 py-3">Type</th><th>Reference</th><th>Party</th><th>Status</th><th>Amount</th><th className="pr-4">Date</th></tr></thead>
            <tbody>
              {orders.slice(0, 20).map((order) => <tr key={order.id} className="border-t"><td className="px-4 py-3"><Badge variant="outline">SALE</Badge></td><td>#{order.order_no}</td><td>{order.customer_name || "Guest customer"}</td><td>{order.status} · {order.payment_status}</td><td>{formatKS(order.total)}</td><td className="pr-4">{order.created_at.slice(0, 10)}</td></tr>)}
              {purchases.slice(0, 20).map((purchase) => <tr key={purchase.id} className="border-t"><td className="px-4 py-3"><Badge variant="outline">PURCHASE</Badge></td><td>PO-{purchase.po_no}</td><td>{purchase.supplier_name || "Unassigned supplier"}</td><td>{purchase.status} · {purchase.payment_status}</td><td>{formatKS(purchase.total)}</td><td className="pr-4">{purchase.ordered_at}</td></tr>)}
              {expenses.slice(0, 20).map((expense) => <tr key={expense.id} className="border-t"><td className="px-4 py-3"><Badge variant="outline">EXPENSE</Badge></td><td>{expense.category}</td><td>{expense.note || "—"}</td><td>Recorded</td><td>{formatKS(expense.amount)}</td><td className="pr-4">{expense.spent_at}</td></tr>)}
              {!orders.length && !purchases.length && !expenses.length && <tr><td colSpan={6}><Empty text={reportLoading ? "Loading…" : "No transactions in this range"} /></td></tr>}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}

function Stat({ label, value, icon, positive }: { label: string; value: string; icon?: React.ReactNode; positive?: boolean }) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-center gap-2 text-muted-foreground">{icon}<span className="text-xs">{label}</span></div>
        <p className={`mt-1 text-lg font-semibold ${positive === false ? "text-destructive" : positive ? "text-emerald-600" : ""}`}>{value}</p>
      </CardContent>
    </Card>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return <div className="flex items-center justify-between gap-3 border-b pb-2 last:border-0"><span className="text-muted-foreground">{label}</span><span className="text-right font-medium">{value}</span></div>;
}

function Empty({ text }: { text: string }) {
  return <p className="py-8 text-center text-sm text-muted-foreground">{text}</p>;
}
