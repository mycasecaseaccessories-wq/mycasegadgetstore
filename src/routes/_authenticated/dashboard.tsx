import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Boxes,
  CalendarDays,
  CheckCircle2,
  Clock3,
  Package,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
  AlertTriangle,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { formatKS, formatDateTime } from "@/lib/format";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Badge } from "@/components/ui/badge";
import { DashboardWidgets } from "@/components/DashboardWidgets";

export const Route = createFileRoute("/_authenticated/dashboard")({ component: Dashboard });

const statusColors: Record<string, string> = {
  pending: "border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  paid: "border-blue-500/20 bg-blue-500/10 text-blue-700 dark:text-blue-300",
  processing: "border-violet-500/20 bg-violet-500/10 text-violet-700 dark:text-violet-300",
  completed: "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  cancelled: "border-rose-500/20 bg-rose-500/10 text-rose-700 dark:text-rose-300",
};

function Dashboard() {
  const { data, isLoading } = useQuery({
    queryKey: ["dashboard"],
    queryFn: async () => {
      const monthStart = new Date();
      monthStart.setDate(1);
      monthStart.setHours(0, 0, 0, 0);
      const [orders, customers, items, products, expenses, poItems] = await Promise.all([
        supabase.from("orders").select("*").order("created_at", { ascending: false }),
        supabase.from("customers").select("id"),
        supabase.from("order_items").select("product_name, quantity, line_total, created_at"),
        supabase
          .from("products")
          .select("id, name, stock_in, sold_qty, low_stock_threshold, status")
          .eq("status", "ACTIVE"),
        supabase
          .from("expenses")
          .select("amount, spent_at")
          .gte("spent_at", monthStart.toISOString().slice(0, 10)),
        supabase
          .from("purchase_order_items")
          .select("unit_cost, quantity, product_id, created_at")
          .gte("created_at", monthStart.toISOString()),
      ]);
      if (orders.error) throw orders.error;
      return {
        orders: orders.data ?? [],
        customers: customers.data ?? [],
        items: items.data ?? [],
        products: products.data ?? [],
        expenses: expenses.data ?? [],
        poItems: poItems.data ?? [],
      };
    },
  });

  const orders = data?.orders ?? [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const totalRevenue = orders
    .filter((o) => o.status !== "cancelled")
    .reduce((s, o) => s + Number(o.total), 0);
  const todayRevenue = orders
    .filter((o) => o.status !== "cancelled" && new Date(o.created_at) >= today)
    .reduce((s, o) => s + Number(o.total), 0);
  const pending = orders.filter((o) => o.status === "pending").length;
  const completed = orders.filter((o) => o.status === "completed").length;

  const days: { date: string; total: number }[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    d.setHours(0, 0, 0, 0);
    const next = new Date(d);
    next.setDate(d.getDate() + 1);
    const total = orders
      .filter(
        (o) =>
          o.status !== "cancelled" && new Date(o.created_at) >= d && new Date(o.created_at) < next,
      )
      .reduce((s, o) => s + Number(o.total), 0);
    days.push({ date: d.toLocaleDateString("en-GB", { weekday: "short" }), total });
  }

  const productMap = new Map<string, number>();
  for (const it of data?.items ?? []) {
    productMap.set(it.product_name, (productMap.get(it.product_name) ?? 0) + Number(it.line_total));
  }
  const topProducts = Array.from(productMap.entries())
    .map(([name, total]) => ({ name, total }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 6);

  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const monthOrders = orders.filter(
    (o) => o.status !== "cancelled" && new Date(o.created_at) >= monthStart,
  );
  const monthRevenue = monthOrders.reduce((s, o) => s + Number(o.total), 0);
  const monthCOGS = (data?.poItems ?? []).reduce(
    (s, p) => s + Number(p.unit_cost) * Number(p.quantity),
    0,
  );
  const monthExpenses = (data?.expenses ?? []).reduce((s, e) => s + Number(e.amount), 0);
  const monthProfit = monthRevenue - monthCOGS - monthExpenses;

  const lowStock = (data?.products ?? [])
    .filter((p: any) => {
      const remaining = (p.stock_in ?? 0) - (p.sold_qty ?? 0);
      return remaining <= (p.low_stock_threshold ?? 5);
    })
    .map((p: any) => ({ ...p, remaining: (p.stock_in ?? 0) - (p.sold_qty ?? 0) }))
    .sort((a: any, b: any) => a.remaining - b.remaining);

  const stats = [
    {
      label: "Total revenue",
      value: formatKS(totalRevenue),
      icon: Wallet,
      note: "All non-cancelled orders",
      tone: "from-violet-500/15 to-indigo-500/5 text-violet-600 dark:text-violet-300",
    },
    {
      label: "Today's revenue",
      value: formatKS(todayRevenue),
      icon: TrendingUp,
      note: "Since start of today",
      tone: "from-blue-500/15 to-cyan-500/5 text-blue-600 dark:text-blue-300",
    },
    {
      label: "Total orders",
      value: orders.length.toLocaleString(),
      icon: ShoppingCart,
      note: "Across all order statuses",
      tone: "from-sky-500/15 to-blue-500/5 text-sky-600 dark:text-sky-300",
    },
    {
      label: "Awaiting action",
      value: pending.toLocaleString(),
      icon: Clock3,
      note: "Pending orders",
      tone: "from-amber-500/15 to-orange-500/5 text-amber-600 dark:text-amber-300",
    },
    {
      label: "Completed",
      value: completed.toLocaleString(),
      icon: CheckCircle2,
      note: "Successfully fulfilled",
      tone: "from-emerald-500/15 to-green-500/5 text-emerald-600 dark:text-emerald-300",
    },
    {
      label: "Customers",
      value: (data?.customers.length ?? 0).toLocaleString(),
      icon: Users,
      note: "Registered customers",
      tone: "from-fuchsia-500/15 to-pink-500/5 text-fuchsia-600 dark:text-fuchsia-300",
    },
  ];

  const dateLabel = new Intl.DateTimeFormat("en", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date());

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 pb-8">
      <section className="relative isolate overflow-hidden rounded-2xl bg-gradient-to-br from-slate-950 via-indigo-950 to-violet-950 px-5 py-6 text-white shadow-lg shadow-indigo-950/10 sm:px-7 sm:py-7">
        <div className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full bg-blue-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-28 right-1/3 h-56 w-56 rounded-full bg-violet-500/20 blur-3xl" />
        <div className="relative flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[11px] font-medium uppercase tracking-[0.18em] text-indigo-100">
              <Sparkles className="h-3.5 w-3.5" />
              MY CASE · Store overview
            </div>
            <div>
              <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">Good business starts with a clear view.</h2>
              <p className="mt-2 max-w-xl text-sm leading-6 text-indigo-100/80">
                Monitor sales, orders, customers and stock from one place. Here is what is happening across your store.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs text-indigo-100">
              <CalendarDays className="h-4 w-4" />
              {dateLabel}
            </div>
            <Link
              to="/orders"
              className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-slate-950 shadow-sm transition hover:bg-indigo-50"
            >
              View orders <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>

      <section aria-label="Store performance" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
        {stats.map((stat) => (
          <Card key={stat.label} className="group overflow-hidden rounded-2xl border-border/70 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-md">
            <CardContent className="relative p-4 sm:p-5">
              <div className={"absolute inset-x-0 top-0 h-1 bg-gradient-to-r " + stat.tone.split(" ").slice(0, 2).join(" ")} />
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-muted-foreground">{stat.label}</p>
                  <p className="mt-2 truncate text-xl font-semibold tracking-tight tabular-nums sm:text-2xl">
                    {isLoading ? "—" : stat.value}
                  </p>
                  <p className="mt-1 text-[11px] text-muted-foreground">{stat.note}</p>
                </div>
                <div className={"flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br " + stat.tone}>
                  <stat.icon className="h-[18px] w-[18px]" />
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </section>

      <section className="grid gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(320px,0.85fr)]">
        <Card className="overflow-hidden rounded-2xl border-border/70 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between gap-3 border-b border-border/60 px-5 py-4">
            <div>
              <CardTitle className="text-base font-semibold">Sales performance</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">Revenue from the last seven days</p>
            </div>
            <Badge variant="outline" className="rounded-full px-3 py-1 text-[10px] font-medium">7-day view</Badge>
          </CardHeader>
          <CardContent className="px-3 pb-4 pt-5 sm:px-5">
            <ResponsiveContainer width="100%" height={260}>
              <LineChart data={days} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 5" vertical={false} className="stroke-border/70" />
                <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fontSize: 11 }} dy={10} />
                <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10 }} width={48} />
                <Tooltip
                  formatter={(v: number) => formatKS(v)}
                  contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 12, boxShadow: "0 12px 32px rgba(15,23,42,.12)" }}
                  labelStyle={{ color: "var(--popover-foreground)", fontWeight: 600, marginBottom: 4 }}
                />
                <Line type="monotone" dataKey="total" stroke="var(--primary)" strokeWidth={3} dot={{ r: 3, fill: "var(--primary)", strokeWidth: 0 }} activeDot={{ r: 5, strokeWidth: 0 }} />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card className="overflow-hidden rounded-2xl border-border/70 shadow-sm">
          <CardHeader className="border-b border-border/60 px-5 py-4">
            <CardTitle className="text-base font-semibold">This month's snapshot</CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">Revenue and operating costs so far</p>
          </CardHeader>
          <CardContent className="space-y-4 p-5">
            <div className="rounded-xl bg-gradient-to-br from-primary/10 via-primary/5 to-accent/10 p-4">
              <p className="text-xs font-medium text-muted-foreground">Net profit · this month</p>
              <p className={"mt-2 text-2xl font-semibold tracking-tight tabular-nums " + (monthProfit >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>
                {isLoading ? "—" : formatKS(monthProfit)}
              </p>
              <div className="mt-2 inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                {monthProfit >= 0 ? <ArrowUpRight className="h-3.5 w-3.5 text-emerald-500" /> : <ArrowDownRight className="h-3.5 w-3.5 text-rose-500" />}
                Based on recorded sales, purchases and expenses
              </div>
            </div>
            <div className="space-y-3">
              <FinancialRow label="Revenue" value={formatKS(monthRevenue)} />
              <FinancialRow label="Cost of goods" value={"− " + formatKS(monthCOGS)} />
              <FinancialRow label="Expenses" value={"− " + formatKS(monthExpenses)} />
            </div>
            <Link to="/reports" className="inline-flex items-center gap-1 text-xs font-semibold text-primary transition hover:gap-2">
              Open financial reports <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-4 xl:grid-cols-2">
        <Card className="overflow-hidden rounded-2xl border-border/70 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between border-b border-border/60 px-5 py-4">
            <div>
              <CardTitle className="text-base font-semibold">Top products</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">Best performers by sales revenue</p>
            </div>
            <Link to="/products" className="text-xs font-semibold text-primary hover:underline">All products</Link>
          </CardHeader>
          <CardContent className="px-3 py-4 sm:px-5">
            {topProducts.length === 0 ? (
              <EmptyState icon={Package} title="No product sales yet" description="Product performance will appear here after orders are placed." />
            ) : (
              <ResponsiveContainer width="100%" height={230}>
                <BarChart data={topProducts} layout="vertical" margin={{ top: 2, right: 12, left: 8, bottom: 2 }}>
                  <CartesianGrid strokeDasharray="3 5" horizontal={false} className="stroke-border/70" />
                  <XAxis type="number" axisLine={false} tickLine={false} tick={{ fontSize: 10 }} />
                  <YAxis type="category" dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 10 }} width={100} />
                  <Tooltip
                    formatter={(v: number) => formatKS(v)}
                    contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 12 }}
                  />
                  <Bar dataKey="total" fill="var(--accent)" radius={[0, 6, 6, 0]} maxBarSize={22} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card className="overflow-hidden rounded-2xl border-border/70 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between border-b border-border/60 px-5 py-4">
            <div>
              <CardTitle className="text-base font-semibold">Stock attention</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">Products that may need replenishment</p>
            </div>
            <Badge variant={lowStock.length > 0 ? "destructive" : "outline"} className="rounded-full">{lowStock.length} alerts</Badge>
          </CardHeader>
          <CardContent className="p-4 sm:p-5">
            {lowStock.length === 0 ? (
              <EmptyState icon={Boxes} title="Stock levels look healthy" description="There are no products below their stock threshold." />
            ) : (
              <div className="space-y-2">
                {lowStock.slice(0, 6).map((product: any) => (
                  <div key={product.id} className="flex items-center justify-between gap-3 rounded-xl border border-border/60 px-3 py-2.5 transition hover:bg-muted/40">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-300">
                        <AlertTriangle className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{product.name}</p>
                        <p className="text-[11px] text-muted-foreground">Restock threshold: {product.low_stock_threshold ?? 5}</p>
                      </div>
                    </div>
                    <Badge variant="outline" className={product.remaining <= 0 ? "border-rose-500/20 bg-rose-500/10 text-rose-600" : "border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-300"}>
                      {product.remaining} left
                    </Badge>
                  </div>
                ))}
              </div>
            )}
            <Link to="/inventory" className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
              Manage inventory <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </CardContent>
        </Card>
      </section>

      <DashboardWidgets />

      <Card className="overflow-hidden rounded-2xl border-border/70 shadow-sm">
        <CardHeader className="flex flex-row items-center justify-between gap-3 border-b border-border/60 px-5 py-4">
          <div>
            <CardTitle className="text-base font-semibold">Recent orders</CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">The latest activity from your customers</p>
          </div>
          <Link to="/orders" className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
            View all <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-sm">
              <thead className="bg-muted/40 text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-5 py-3">Order</th>
                  <th className="px-5 py-3">Customer</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3">Date</th>
                  <th className="px-5 py-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {orders.slice(0, 8).map((order) => (
                  <tr key={order.id} className="border-t border-border/60 transition hover:bg-muted/30">
                    <td className="px-5 py-3.5 font-semibold">#{order.order_no}</td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[11px] font-semibold text-primary">
                          {(order.customer_name ?? "C").slice(0, 1).toUpperCase()}
                        </div>
                        <span className="max-w-[180px] truncate">{order.customer_name ?? "Guest customer"}</span>
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <Badge variant="outline" className={"rounded-full capitalize " + (statusColors[order.status] ?? "")}>{order.status}</Badge>
                    </td>
                    <td className="px-5 py-3.5 text-xs text-muted-foreground">{formatDateTime(order.created_at)}</td>
                    <td className="px-5 py-3.5 text-right font-semibold tabular-nums">{formatKS(Number(order.total))}</td>
                  </tr>
                ))}
                {!isLoading && orders.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-5 py-12">
                      <EmptyState icon={ShoppingBag} title="No orders to show" description="New customer orders will appear in this table." />
                    </td>
                  </tr>
                )}
                {isLoading && (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-sm text-muted-foreground">Loading recent orders…</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-3 sm:grid-cols-3">
        <QuickLink to="/products" icon={Package} title="Manage products" description="Catalog and variants" />
        <QuickLink to="/customers" icon={Users} title="Customer directory" description="Profiles and purchase history" />
        <QuickLink to="/activity" icon={Activity} title="Activity log" description="Track team actions" />
      </div>
    </div>
  );
}

function FinancialRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium tabular-nums">{value}</span>
    </div>
  );
}

function EmptyState({
  icon: Icon,
  title,
  description,
}: {
  icon: typeof Package;
  title: string;
  description: string;
}) {
  return (
    <div className="flex min-h-[150px] flex-col items-center justify-center px-4 py-6 text-center">
      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-muted text-muted-foreground">
        <Icon className="h-5 w-5" />
      </div>
      <p className="text-sm font-semibold">{title}</p>
      <p className="mt-1 max-w-xs text-xs leading-5 text-muted-foreground">{description}</p>
    </div>
  );
}

function QuickLink({
  to,
  icon: Icon,
  title,
  description,
}: {
  to: "/products" | "/customers" | "/activity";
  icon: typeof Package;
  title: string;
  description: string;
}) {
  return (
    <Link to={to} className="group flex items-center gap-3 rounded-2xl border border-border/70 bg-card p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary transition group-hover:bg-primary group-hover:text-primary-foreground">
        <Icon className="h-5 w-5" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{title}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
      </div>
      <ArrowUpRight className="h-4 w-4 text-muted-foreground transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary" />
    </Link>
  );
}
