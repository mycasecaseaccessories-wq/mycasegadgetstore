import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, RefreshCw, Truck, CheckCircle2, Clock3, AlertTriangle, RotateCcw, Wallet } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useRoles } from "@/lib/roles";
import { formatKS } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/_authenticated/delivery-reports")({
  component: DeliveryReportsPage,
});

type Shipment = {
  id: string;
  status: string;
  created_at: string;
  delivered_at: string | null;
  shipping_fee: number | string;
  cod_amount: number | string;
  courier: { name: string } | null;
  branch: { name: string } | null;
};

type Row = any;

type Settlement = {
  shipment_id: string;
  amount: number | string;
  status: string;
  remitted_amount: number | string | null;
  variance_amount: number | string | null;
  courier_fee_deducted?: number | string;
  other_approved_deductions?: number | string;
  created_at: string;
  collected_at: string | null;
};

const csvCell = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;

function DeliveryReportsPage() {
  const { isAdmin, isStaff, loading } = useRoles();
  const allowed = isAdmin || isStaff;
  const today = new Date();
  const [from, setFrom] = useState(new Date(today.getFullYear(), today.getMonth(), 1).toISOString().slice(0, 10));
  const [to, setTo] = useState(today.toISOString().slice(0, 10));

  const { data: shipments = [], isLoading, error, refetch } = useQuery<Shipment[]>({
    queryKey: ["delivery-reports-shipments", from, to],
    enabled: allowed && !loading && Boolean(from && to && from <= to),
    queryFn: async () => {
      const { data, error } = await (supabase.from("delivery_shipments" as any) as any)
        .select("id,status,created_at,delivered_at,shipping_fee,cod_amount,courier:delivery_couriers(name),branch:delivery_branches!delivery_shipments_destination_branch_id_fkey(name)")
        .gte("created_at", `${from}T00:00:00`)
        .lte("created_at", `${to}T23:59:59.999`)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Shipment[];
    },
  });

  const { data: settlements = [] } = useQuery<Settlement[]>({
    queryKey: ["delivery-reports-cod", from, to],
    enabled: allowed && !loading && Boolean(from && to && from <= to),
    queryFn: async () => {
      const { data, error } = await (supabase.from("delivery_cod_settlements" as any) as any)
        .select("shipment_id,amount,status,remitted_amount,variance_amount,courier_fee_deducted,other_approved_deductions,created_at,collected_at")
        .gte("collected_at", `${from}T00:00:00`)
        .lte("collected_at", `${to}T23:59:59.999`);
      if (error) throw error;
      return (data ?? []) as Settlement[];
    },
  });

  const { data: royalTransfers = [] } = useQuery<Row[]>({
    queryKey: ["delivery-reports-royal-transfers", from, to],
    enabled: allowed && !loading && Boolean(from && to && from <= to),
    queryFn: async () => {
      const { data, error } = await (supabase.from("courier_remittance_reconciliation" as any) as any)
        .select("*").gte("transfer_date", from).lte("transfer_date", to);
      if (error) throw error; return data ?? [];
    },
  });
  const { data: bankReceipts = [] } = useQuery<Row[]>({
    queryKey: ["delivery-reports-bank-receipts", from, to],
    enabled: allowed && !loading && Boolean(from && to && from <= to),
    queryFn: async () => {
      const { data, error } = await (supabase.from("courier_bank_receipts" as any) as any)
        .select("amount,status,received_at").gte("received_at", `${from}T00:00:00`).lte("received_at", `${to}T23:59:59.999`);
      if (error) throw error; return data ?? [];
    },
  });

  const metrics = useMemo(() => {
    const delivered = shipments.filter(s => s.status === "delivered");
    const failed = shipments.filter(s => s.status === "delivery_failed");
    const returned = shipments.filter(s => s.status === "returned");
    const durations = delivered.filter(s => s.delivered_at).map(s =>
      Math.max(0, new Date(s.delivered_at!).getTime() - new Date(s.created_at).getTime()) / 3600000
    );
    const codCollected = settlements.filter(s => ["collected", "remitted", "reconciled"].includes(s.status))
      .reduce((sum, s) => sum + Number(s.amount || 0), 0);
    const codVariance = settlements.filter(s => s.status === "reconciled")
      .reduce((sum, s) => sum + Number(s.variance_amount || 0), 0);
    return {
      total: shipments.length, delivered: delivered.length, failed: failed.length, returned: returned.length,
      avgHours: durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : null,
      codCollected, codVariance,
      deliveryFees: settlements.reduce((sum,s)=>sum+Number(s.courier_fee_deducted||0),0),
      otherDeductions: settlements.reduce((sum,s)=>sum+Number(s.other_approved_deductions||0),0),
      shippingFees: shipments.reduce((sum, s) => sum + Number(s.shipping_fee || 0), 0),
      royalReported: royalTransfers.filter((r: Row)=>r.status==="recorded").reduce((sum: number,r: Row)=>sum+Number(r.amount||0),0),
      bankReceived: bankReceipts.filter((r: Row)=>r.status==="verified").reduce((sum: number,r: Row)=>sum+Number(r.amount||0),0),
      bankOutstanding: royalTransfers.filter((r: Row)=>r.status==="recorded").reduce((sum: number,r: Row)=>sum+Number(r.bank_outstanding||0),0),
      deliveryRate: shipments.length ? delivered.length / shipments.length * 100 : 0,
      returnRate: shipments.length ? returned.length / shipments.length * 100 : 0,
    };
  }, [shipments, settlements, royalTransfers, bankReceipts]);

  const courierRows = useMemo(() => {
    const map = new Map<string, { name: string; total: number; delivered: number; failed: number; returned: number }>();
    for (const s of shipments) {
      const name = s.courier?.name || "Unassigned";
      const row = map.get(name) ?? { name, total: 0, delivered: 0, failed: 0, returned: 0 };
      row.total++;
      if (s.status === "delivered") row.delivered++;
      if (s.status === "delivery_failed") row.failed++;
      if (s.status === "returned") row.returned++;
      map.set(name, row);
    }
    return [...map.values()].sort((a, b) => b.total - a.total);
  }, [shipments]);

  const branchRows = useMemo(() => {
    const map = new Map<string, { name: string; total: number; delivered: number; failed: number }>();
    for (const s of shipments) {
      const name = s.branch?.name || "No destination branch";
      const row = map.get(name) ?? { name, total: 0, delivered: 0, failed: 0 };
      row.total++;
      if (s.status === "delivered") row.delivered++;
      if (s.status === "delivery_failed") row.failed++;
      map.set(name, row);
    }
    return [...map.values()].sort((a, b) => b.total - a.total);
  }, [shipments]);

  const exportCsv = () => {
    const rows = [
      ["Tracking ID", "Status", "Courier", "Destination Branch", "Created At", "Delivered At", "Shipping Fee", "COD Amount"],
      ...shipments.map(s => [s.id, s.status, s.courier?.name, s.branch?.name, s.created_at, s.delivered_at, s.shipping_fee, s.cod_amount]),
    ];
    const csv = "\uFEFF" + rows.map(row => row.map(csvCell).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `mycase-delivery-report-${from}-to-${to}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) return <div className="p-8 text-center text-muted-foreground">Checking access…</div>;
  if (!allowed) return <div className="p-8 text-center text-destructive">Admin or staff permission required.</div>;

  return <div className="space-y-5">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">Delivery Management</p><h2 className="mt-1 text-2xl font-bold">Delivery Reports</h2><p className="text-sm text-muted-foreground">Delivery performance and COD collection use their own dates; Royal transfer and bank receipt totals use their respective transfer and received dates.</p></div>
      <div className="flex gap-2"><Button variant="outline" onClick={() => void refetch()}><RefreshCw className="mr-2 h-4 w-4"/>Refresh</Button><Button onClick={exportCsv} disabled={!shipments.length}><Download className="mr-2 h-4 w-4"/>Export CSV</Button></div>
    </div>
    <Card><CardContent className="flex flex-wrap items-end gap-3 p-4">
      <div className="space-y-1"><label className="text-xs text-muted-foreground">From</label><Input type="date" value={from} onChange={e => setFrom(e.target.value)}/></div>
      <div className="space-y-1"><label className="text-xs text-muted-foreground">To</label><Input type="date" value={to} onChange={e => setTo(e.target.value)}/></div>
      <Button size="sm" variant="secondary" onClick={() => { const d = new Date(); setFrom(new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0,10)); setTo(d.toISOString().slice(0,10)); }}>This month</Button>
      <Button size="sm" variant="secondary" onClick={() => { const d = new Date(); const start = new Date(d); start.setDate(d.getDate()-29); setFrom(start.toISOString().slice(0,10)); setTo(d.toISOString().slice(0,10)); }}>Last 30 days</Button>
      {from > to && <p className="text-xs text-destructive">Start date must be before end date.</p>}
    </CardContent></Card>
    {error && <Card><CardContent className="p-4 text-sm text-destructive">{(error as Error).message}</CardContent></Card>}
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
      <Metric icon={Truck} label="Total shipments" value={String(metrics.total)} />
      <Metric icon={CheckCircle2} label="Delivered" value={String(metrics.delivered)} />
      <Metric icon={AlertTriangle} label="Failed delivery" value={String(metrics.failed)} />
      <Metric icon={RotateCcw} label="Returned" value={String(metrics.returned)} />
      <Metric icon={Clock3} label="Average delivery time" value={metrics.avgHours === null ? "—" : `${metrics.avgHours.toFixed(1)} hrs`} />
      <Metric icon={CheckCircle2} label="Delivery success rate" value={`${metrics.deliveryRate.toFixed(1)}%`} />
      <Metric icon={RotateCcw} label="Return rate" value={`${metrics.returnRate.toFixed(1)}%`} />
      <Metric icon={Wallet} label="COD collected" value={formatKS(metrics.codCollected)} />
      <Metric icon={Wallet} label="Delivery fees deducted" value={formatKS(metrics.deliveryFees)} />
      <Metric icon={Wallet} label="Other approved deductions" value={formatKS(metrics.otherDeductions)} />
      <Metric icon={Wallet} label="Royal transfers reported" value={formatKS(metrics.royalReported)} />
      <Metric icon={Wallet} label="Verified bank received" value={formatKS(metrics.bankReceived)} />
      <Metric icon={AlertTriangle} label="Royal bank outstanding" value={formatKS(metrics.bankOutstanding)} />
      <Metric icon={Wallet} label="Shipping fees" value={formatKS(metrics.shippingFees)} />
    </div>
    <div className="grid gap-4 lg:grid-cols-2">
      <Card><CardHeader><CardTitle className="text-base">Courier performance</CardTitle></CardHeader><CardContent className="overflow-x-auto p-0"><table className="w-full min-w-[480px] text-sm"><thead className="bg-muted/40 text-left text-xs uppercase text-muted-foreground"><tr><th className="p-3">Courier</th><th>Total</th><th>Delivered</th><th>Failed</th><th>Returned</th><th>Success</th></tr></thead><tbody>{courierRows.map(r=><tr key={r.name} className="border-t"><td className="p-3 font-medium">{r.name}</td><td>{r.total}</td><td>{r.delivered}</td><td>{r.failed}</td><td>{r.returned}</td><td>{r.total ? `${(r.delivered/r.total*100).toFixed(0)}%` : "—"}</td></tr>)}{!courierRows.length&&<tr><td colSpan={6} className="p-6 text-center text-muted-foreground">{isLoading?"Loading…":"No shipment data in this period."}</td></tr>}</tbody></table></CardContent></Card>
      <Card><CardHeader><CardTitle className="text-base">Branch performance</CardTitle></CardHeader><CardContent className="overflow-x-auto p-0"><table className="w-full min-w-[420px] text-sm"><thead className="bg-muted/40 text-left text-xs uppercase text-muted-foreground"><tr><th className="p-3">Branch</th><th>Total</th><th>Delivered</th><th>Failed</th><th>Success</th></tr></thead><tbody>{branchRows.map(r=><tr key={r.name} className="border-t"><td className="p-3 font-medium">{r.name}</td><td>{r.total}</td><td>{r.delivered}</td><td>{r.failed}</td><td>{r.total ? `${(r.delivered/r.total*100).toFixed(0)}%` : "—"}</td></tr>)}{!branchRows.length&&<tr><td colSpan={5} className="p-6 text-center text-muted-foreground">No branch data in this period.</td></tr>}</tbody></table></CardContent></Card>
    </div>
    <Card><CardHeader><CardTitle className="text-base">COD reconciliation overview</CardTitle></CardHeader><CardContent className="grid gap-3 sm:grid-cols-2"><div><p className="text-xs text-muted-foreground">Collected COD</p><p className="text-xl font-semibold">{formatKS(metrics.codCollected)}</p></div><div><p className="text-xs text-muted-foreground">Reconciliation variance</p><p className="text-xl font-semibold">{formatKS(metrics.codVariance)}</p></div><p className="text-xs text-muted-foreground sm:col-span-2">COD totals are calculated from delivery settlement records and kept separate from customer order payments.</p></CardContent></Card>
    {isLoading && <Badge variant="secondary">Loading report data…</Badge>}
  </div>;
}

function Metric({ icon: Icon, label, value }: { icon: typeof Truck; label: string; value: string }) {
  return <Card><CardContent className="flex items-center gap-3 p-4"><div className="rounded-lg bg-primary/10 p-2"><Icon className="h-4 w-4 text-primary"/></div><div className="min-w-0"><p className="text-xs text-muted-foreground">{label}</p><p className="truncate text-lg font-semibold">{value}</p></div></CardContent></Card>;
}
