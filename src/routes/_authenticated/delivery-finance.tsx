import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Plus, RefreshCw, Wallet, Banknote, CircleDollarSign, BadgeCheck, History as HistoryIcon } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useRoles } from "@/lib/roles";
import { formatKS, formatDateTime } from "@/lib/format";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/delivery-finance")({ component: DeliveryFinancePage });
type Row = any;
const label = (value: string) => value.replaceAll("_", " ").replace(/\b\w/g, c => c.toUpperCase());
const csvCell = (value: unknown) => `"${String(value ?? "").replaceAll('"','""')}"`;

function DeliveryFinancePage() {
  const { isAdmin, isStaff, loading: rolesLoading } = useRoles();
  const allowed = isAdmin || isStaff;
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [selected, setSelected] = useState<Row | null>(null);
  const [historySettlement, setHistorySettlement] = useState<Row | null>(null);
  const [nextStatus, setNextStatus] = useState<"remitted" | "reconciled" | "">("");
  const [remittedAmount, setRemittedAmount] = useState("");
  const [courierFee, setCourierFee] = useState("0");
  const [reconciledAmount, setReconciledAmount] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [payoutOpen, setPayoutOpen] = useState(false);
  const [payoutCourier, setPayoutCourier] = useState("");
  const [payoutAmount, setPayoutAmount] = useState("");
  const [payoutReference, setPayoutReference] = useState("");
  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const [payoutNote, setPayoutNote] = useState("");

  const { data: settlements = [], isLoading: settlementsLoading } = useQuery({
    queryKey: ["delivery-finance-cod"],
    enabled: allowed && !rolesLoading,
    queryFn: async () => {
      const { data, error } = await (supabase.from("delivery_cod_settlements" as any) as any)
        .select("*,shipment:delivery_shipments(tracking_number,cod_amount,courier:delivery_couriers(name),order:orders(order_no,customer_name))")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: settlementEvents = [], isLoading: eventsLoading } = useQuery({
    queryKey: ["delivery-cod-events", historySettlement?.id],
    enabled: allowed && !rolesLoading && !!historySettlement?.id,
    queryFn: async () => {
      const { data, error } = await (supabase.from("delivery_cod_settlement_events" as any) as any)
        .select("*").eq("settlement_id", historySettlement.id).order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: payouts = [], isLoading: payoutsLoading } = useQuery({
    queryKey: ["delivery-courier-payouts"],
    enabled: allowed && !rolesLoading,
    queryFn: async () => {
      const { data, error } = await (supabase.from("delivery_courier_payouts" as any) as any)
        .select("*,courier:delivery_couriers(name,phone)")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: couriers = [] } = useQuery({
    queryKey: ["delivery-finance-couriers"],
    enabled: allowed && !rolesLoading,
    queryFn: async () => {
      const { data, error } = await (supabase.from("delivery_couriers" as any) as any).select("id,name,is_active").order("name");
      if (error) throw error;
      return data ?? [];
    },
  });
  const refresh = async () => {
    await Promise.all([
      "delivery-finance-cod","delivery-courier-payouts","delivery-cod","delivery-shipments",
    ].map(key => qc.invalidateQueries({ queryKey: [key] })));
  };
  const filteredSettlements = useMemo(() => settlements.filter((s: Row) => {
    const haystack = [s.shipment?.order?.order_no,s.shipment?.order?.customer_name,s.shipment?.tracking_number,s.payment_reference,s.status,s.note].filter(Boolean).join(" ").toLowerCase();
    const day = String(s.created_at ?? "").slice(0,10);
    return (!search || haystack.includes(search.toLowerCase()))
      && (statusFilter === "all" || s.status === statusFilter)
      && (!dateFrom || day >= dateFrom) && (!dateTo || day <= dateTo);
  }), [settlements,search,statusFilter,dateFrom,dateTo]);
  const filteredPayouts = useMemo(() => payouts.filter((p: Row) => {
    const haystack = [p.courier?.name,p.payment_reference,p.status,p.note].filter(Boolean).join(" ").toLowerCase();
    const day = String(p.created_at ?? "").slice(0,10);
    return (!search || haystack.includes(search.toLowerCase()))
      && (statusFilter === "all" || p.status === statusFilter)
      && (!dateFrom || day >= dateFrom) && (!dateTo || day <= dateTo);
  }), [payouts,search,statusFilter,dateFrom,dateTo]);

  const collected = filteredSettlements.filter((s: Row) => ["collected","remitted","reconciled"].includes(s.status)).reduce((sum: number,s: Row) => sum + Number(s.amount ?? 0),0);
  const remitted = filteredSettlements.filter((s: Row) => ["remitted","reconciled"].includes(s.status)).reduce((sum: number,s: Row) => sum + Number(s.remitted_amount ?? 0),0);
  const outstanding = filteredSettlements.reduce((sum: number,s: Row) => sum + (s.status === "collected" ? Number(s.amount ?? 0) : s.status === "remitted" ? Number(s.remitted_amount ?? 0) : 0),0);
  const variance = filteredSettlements.filter((s: Row) => s.status === "reconciled").reduce((sum: number,s: Row) => sum + Number(s.variance_amount ?? 0),0);
  const paidOut = filteredPayouts.filter((p: Row) => p.status === "paid").reduce((sum: number,p: Row) => sum + Number(p.amount ?? 0),0);

  const openSettlement = (row: Row, status: "remitted" | "reconciled") => {
    setSelected(row); setNextStatus(status); setReference(""); setNote("");
    setRemittedAmount(String(row.amount ?? 0)); setCourierFee(String(row.courier_fee_deducted ?? 0));
    setReconciledAmount(String(row.remitted_amount ?? 0));
  };
  const saveSettlement = async () => {
    if (!selected || !nextStatus) return;
    const remittedValue = Number(remittedAmount), feeValue = Number(courierFee), reconciledValue = Number(reconciledAmount);
    if (nextStatus === "remitted" && (![remittedValue,feeValue].every(n => Number.isFinite(n) && n >= 0) || remittedValue + feeValue > Number(selected.amount))) return toast.error("Remitted amount and courier fee must be valid and cannot exceed COD collected");
    if (nextStatus === "reconciled" && (!Number.isFinite(reconciledValue) || reconciledValue < 0)) return toast.error("Enter a valid reconciled amount");
    const expectedVariance = Number(selected.amount) - reconciledValue - Number(selected.courier_fee_deducted ?? 0);
    if (nextStatus === "reconciled" && Math.abs(expectedVariance) > 0.001 && !note.trim()) return toast.error("Add a note to explain the reconciliation variance");
    setSaving(true);
    const { error } = await (supabase.rpc as any)("transition_delivery_cod_settlement", {
      p_settlement_id: selected.id, p_new_status: nextStatus,
      p_remitted_amount: nextStatus === "remitted" ? remittedValue : null,
      p_courier_fee_deducted: nextStatus === "remitted" ? feeValue : Number(selected.courier_fee_deducted ?? 0),
      p_reconciled_amount: nextStatus === "reconciled" ? reconciledValue : null,
      p_payment_reference: reference.trim() || null, p_note: note.trim() || null,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(nextStatus === "remitted" ? "COD remittance recorded" : "COD reconciliation completed");
    setSelected(null); await refresh();
  };
  const createPayout = async () => {
    const amount = Number(payoutAmount);
    if (!payoutCourier || !Number.isFinite(amount) || amount <= 0) return toast.error("Select a courier and enter a payout amount greater than zero");
    if (periodStart && periodEnd && periodEnd < periodStart) return toast.error("Payout period end must not be earlier than start");
    setSaving(true);
    const { error } = await (supabase.from("delivery_courier_payouts" as any) as any).insert({
      courier_id: payoutCourier, amount, period_start: periodStart || null, period_end: periodEnd || null,
      note: payoutNote.trim() || null, payment_reference: payoutReference.trim() || null, status: "pending",
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success("Courier payout recorded as pending");
    setPayoutOpen(false); setPayoutCourier(""); setPayoutAmount(""); setPayoutReference(""); setPeriodStart(""); setPeriodEnd(""); setPayoutNote(""); await refresh();
  };
  const markCodException = async (settlement: Row, status: "refunded" | "void") => {
    const reason = window.prompt(status === "refunded" ? "Refund reason:" : "Void reason:");
    if (!reason?.trim()) return;
    const { error } = await (supabase.rpc as any)("transition_delivery_cod_settlement", {
      p_settlement_id: settlement.id, p_new_status: status,
      p_remitted_amount: null, p_courier_fee_deducted: Number(settlement.courier_fee_deducted ?? 0),
      p_reconciled_amount: null, p_payment_reference: settlement.payment_reference ?? null,
      p_note: reason.trim(),
    });
    if (error) return toast.error(error.message);
    toast.success(status === "refunded" ? "COD marked refunded" : "COD settlement voided"); await refresh();
  };
  const markPayout = async (payout: Row, status: "paid" | "void") => {
    const { error } = await (supabase.rpc as any)("transition_delivery_courier_payout", {
      p_payout_id: payout.id, p_new_status: status,
      p_payment_reference: payout.payment_reference ?? null,
      p_note: status === "void" ? "Payout voided by admin/staff" : payout.note ?? null,
    });
    if (error) return toast.error(error.message);
    toast.success(status === "paid" ? "Courier payout marked paid" : "Courier payout voided"); await refresh();
  };
  const exportCodCsv = () => {
    const rows = [
      ["Order","Tracking","Courier","COD Amount","Status","Remitted","Courier Fee Deducted","Reconciled","Variance","Reference","Collected At","Remitted At","Reconciled At","Note"],
      ...filteredSettlements.map((s: Row) => [
        s.shipment?.order?.order_no,s.shipment?.tracking_number,s.shipment?.courier?.name,
        s.amount,s.status,s.remitted_amount,s.courier_fee_deducted,s.reconciled_amount,s.variance_amount,
        s.payment_reference,s.collected_at,s.remitted_at,s.reconciled_at,s.reconciliation_note ?? s.note,
      ]),
    ];
    const csv = "\uFEFF" + rows.map(row => row.map(csvCell).join(",")).join("\r\n");
    const blob = new Blob([csv],{type:"text/csv;charset=utf-8;"});
    const url = URL.createObjectURL(blob); const a = document.createElement("a");
    a.href=url; a.download="mycase-delivery-cod-reconciliation.csv"; a.click(); URL.revokeObjectURL(url);
  };
  const exportPayoutCsv = () => {
    const rows = [
      ["Courier","Amount","Status","Period Start","Period End","Payment Reference","Paid At","Note"],
      ...filteredPayouts.map((p: Row) => [p.courier?.name,p.amount,p.status,p.period_start,p.period_end,p.payment_reference,p.paid_at,p.note]),
    ];
    const csv = "\uFEFF" + rows.map(row => row.map(csvCell).join(",")).join("\r\n");
    const blob = new Blob([csv],{type:"text/csv;charset=utf-8;"});
    const url = URL.createObjectURL(blob); const a = document.createElement("a");
    a.href=url; a.download="mycase-delivery-courier-payouts.csv"; a.click(); URL.revokeObjectURL(url);
  };

  if (rolesLoading) return <div className="p-8 text-center text-muted-foreground">Checking access…</div>;
  if (!allowed) return <div className="p-8 text-center text-destructive">Admin or staff permission required.</div>;

  return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-muted-foreground">COD remittance, reconciliation differences and courier payouts. All amounts use the store's current currency display.</p>
      <Button variant="outline" onClick={() => void refresh()}><RefreshCw className="mr-2 h-4 w-4" />Refresh</Button>
    </div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
      <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">COD collected</p><p className="text-xl font-semibold">{formatKS(collected)}</p></CardContent></Card>
      <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Net remitted</p><p className="text-xl font-semibold">{formatKS(remitted)}</p></CardContent></Card>
      <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">COD awaiting reconciliation</p><p className="text-xl font-semibold">{formatKS(outstanding)}</p></CardContent></Card>
      <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Reconciliation variance</p><p className="text-xl font-semibold">{formatKS(variance)}</p></CardContent></Card>
      <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Courier payouts paid</p><p className="text-xl font-semibold">{formatKS(paidOut)}</p></CardContent></Card>
    </div>
    <div className="flex flex-wrap items-end gap-2 rounded-lg border bg-card p-3">
      <div className="min-w-48 flex-1 space-y-1"><Label>Search</Label><Input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Order, tracking, courier, reference…" /></div>
      <div className="space-y-1"><Label>From</Label><Input type="date" value={dateFrom} onChange={e=>setDateFrom(e.target.value)} /></div>
      <div className="space-y-1"><Label>To</Label><Input type="date" value={dateTo} onChange={e=>setDateTo(e.target.value)} /></div>
      <div className="space-y-1"><Label>Status</Label><Select value={statusFilter} onValueChange={setStatusFilter}><SelectTrigger className="w-40"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All statuses</SelectItem>{["collected","remitted","reconciled","refunded","void","pending","paid"].map(s=><SelectItem key={s} value={s}>{label(s)}</SelectItem>)}</SelectContent></Select></div>
    </div>
    <Tabs defaultValue="cod" className="space-y-4">
      <TabsList><TabsTrigger value="cod"><Wallet className="mr-2 h-4 w-4" />COD reconciliation</TabsTrigger><TabsTrigger value="payouts"><Banknote className="mr-2 h-4 w-4" />Courier payouts</TabsTrigger></TabsList>
      <TabsContent value="cod" className="space-y-3">
        <div className="flex justify-end"><Button variant="outline" size="sm" onClick={exportCodCsv}><Download className="mr-2 h-4 w-4" />Export COD CSV</Button></div>
        <Card><CardContent className="overflow-x-auto p-0"><table className="w-full min-w-[1050px] text-sm">
          <thead className="bg-muted/40 text-left text-xs uppercase text-muted-foreground"><tr><th className="px-4 py-3">Order / Tracking</th><th>Courier</th><th>COD</th><th>Remitted</th><th>Fee</th><th>Reconciled</th><th>Variance</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>
            {settlementsLoading && <tr><td colSpan={9} className="p-8 text-center">Loading COD ledger…</td></tr>}
            {!settlementsLoading && filteredSettlements.length===0 && <tr><td colSpan={9} className="p-8 text-center text-muted-foreground">No COD settlements for this filter.</td></tr>}
            {filteredSettlements.map((s: Row)=><tr key={s.id} className="border-t align-top">
              <td className="px-4 py-3"><p className="font-medium">#{s.shipment?.order?.order_no ?? "—"}</p><p className="text-xs text-muted-foreground">{s.shipment?.tracking_number ?? "No tracking"} · {s.shipment?.order?.customer_name ?? ""}</p></td>
              <td className="py-3">{s.shipment?.courier?.name ?? "—"}</td><td className="py-3">{formatKS(s.amount)}</td>
              <td className="py-3">{s.remitted_amount == null ? "—" : formatKS(s.remitted_amount)}</td>
              <td className="py-3">{formatKS(s.courier_fee_deducted ?? 0)}</td>
              <td className="py-3">{s.reconciled_amount == null ? "—" : formatKS(s.reconciled_amount)}</td>
              <td className="py-3">{s.variance_amount == null ? "—" : formatKS(s.variance_amount)}</td>
              <td className="py-3"><Badge variant="outline">{label(s.status)}</Badge></td>
              <td className="py-3"><div className="flex flex-wrap gap-1"><Button size="sm" variant="ghost" onClick={()=>setHistorySettlement(s)}><HistoryIcon className="mr-1 h-3 w-3" />History</Button>
                {s.status==="collected" && <Button size="sm" variant="outline" onClick={()=>openSettlement(s,"remitted")}>Record remittance</Button>}
                {s.status==="remitted" && <Button size="sm" variant="outline" onClick={()=>openSettlement(s,"reconciled")}>Reconcile</Button>}
                {["collected","remitted"].includes(s.status) && <><Button size="sm" variant="outline" onClick={()=>void markCodException(s,"refunded")}>Refund</Button><Button size="sm" variant="outline" onClick={()=>void markCodException(s,"void")}>Void</Button></>}
              </div></td>
            </tr>)}
          </tbody>
        </table></CardContent></Card>
      </TabsContent>
      <TabsContent value="payouts" className="space-y-3">
        <div className="flex flex-wrap justify-between gap-2"><p className="text-sm text-muted-foreground">Courier payments are separate from customer COD cash.</p><div className="flex gap-2"><Button variant="outline" size="sm" onClick={exportPayoutCsv}><Download className="mr-2 h-4 w-4" />Export payouts CSV</Button><Button size="sm" onClick={()=>setPayoutOpen(true)}><Plus className="mr-2 h-4 w-4" />Add payout</Button></div></div>
        <Card><CardContent className="overflow-x-auto p-0"><table className="w-full min-w-[800px] text-sm">
          <thead className="bg-muted/40 text-left text-xs uppercase text-muted-foreground"><tr><th className="px-4 py-3">Courier</th><th>Amount</th><th>Period</th><th>Status</th><th>Reference</th><th>Created / Paid</th><th>Action</th></tr></thead>
          <tbody>
            {payoutsLoading && <tr><td colSpan={7} className="p-8 text-center">Loading payouts…</td></tr>}
            {!payoutsLoading && filteredPayouts.length===0 && <tr><td colSpan={7} className="p-8 text-center text-muted-foreground">No courier payouts for this filter.</td></tr>}
            {filteredPayouts.map((p: Row)=><tr key={p.id} className="border-t">
              <td className="px-4 py-3 font-medium">{p.courier?.name ?? "Courier"}</td><td>{formatKS(p.amount)}</td>
              <td>{p.period_start ?? "—"} – {p.period_end ?? "—"}</td><td><Badge variant="outline">{label(p.status)}</Badge></td>
              <td>{p.payment_reference ?? "—"}</td><td className="text-xs text-muted-foreground">{formatDateTime(p.paid_at ?? p.created_at)}</td>
              <td>{p.status==="pending" && <div className="flex gap-1"><Button size="sm" onClick={()=>void markPayout(p,"paid")}><BadgeCheck className="mr-1 h-3 w-3" />Mark paid</Button><Button size="sm" variant="outline" onClick={()=>void markPayout(p,"void")}>Void</Button></div>}</td>
            </tr>)}
          </tbody>
        </table></CardContent></Card>
      </TabsContent>
    </Tabs>
    <Dialog open={!!selected} onOpenChange={v=>!v&&setSelected(null)}><DialogContent className="sm:max-w-lg">
      <DialogHeader><DialogTitle>{nextStatus==="remitted"?"Record COD remittance":"Reconcile COD receipt"}</DialogTitle></DialogHeader>
      <div className="space-y-3">
        <div className="rounded-md bg-muted p-3 text-sm"><p>COD amount: <strong>{formatKS(selected?.amount ?? 0)}</strong></p><p>Order #{selected?.shipment?.order?.order_no ?? "—"} · {selected?.shipment?.tracking_number ?? "No tracking"}</p></div>
        {nextStatus==="remitted" ? <><div className="space-y-1"><Label>Amount remitted to MY CASE</Label><Input type="number" min="0" value={remittedAmount} onChange={e=>setRemittedAmount(e.target.value)} /></div><div className="space-y-1"><Label>Courier fee deducted</Label><Input type="number" min="0" value={courierFee} onChange={e=>setCourierFee(e.target.value)} /></div></> : <><div className="space-y-1"><Label>Actual amount received by MY CASE</Label><Input type="number" min="0" value={reconciledAmount} onChange={e=>setReconciledAmount(e.target.value)} /></div><p className="text-xs text-muted-foreground">Variance = COD amount − actual amount received − courier fee deducted.</p></>}
        <div className="space-y-1"><Label>Payment / bank reference</Label><Input value={reference} onChange={e=>setReference(e.target.value)} /></div>
        <div className="space-y-1"><Label>Note {nextStatus==="reconciled"?"(required if variance exists)":"(optional)"}</Label><Textarea value={note} onChange={e=>setNote(e.target.value)} /></div>
      </div>
      <DialogFooter><Button variant="outline" onClick={()=>setSelected(null)}>Cancel</Button><Button disabled={saving} onClick={()=>void saveSettlement()}>{saving?"Saving…":nextStatus==="remitted"?"Save remittance":"Complete reconciliation"}</Button></DialogFooter>
    </DialogContent></Dialog>
    <Dialog open={!!historySettlement} onOpenChange={v=>!v&&setHistorySettlement(null)}><DialogContent className="sm:max-w-xl">
      <DialogHeader><DialogTitle>COD settlement history · #{historySettlement?.shipment?.order?.order_no ?? "—"}</DialogTitle></DialogHeader>
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">{historySettlement?.shipment?.tracking_number ?? "No tracking"} · COD {formatKS(historySettlement?.amount ?? 0)}</p>
        {eventsLoading && <p className="py-4 text-center text-sm text-muted-foreground">Loading settlement history…</p>}
        {!eventsLoading && settlementEvents.length===0 && <p className="py-4 text-center text-sm text-muted-foreground">No settlement events found.</p>}
        {settlementEvents.map((event: Row)=><div key={event.id} className="rounded-md border p-3 text-sm">
          <div className="flex items-center justify-between gap-2"><Badge variant="outline">{label(event.new_status)}</Badge><span className="text-xs text-muted-foreground">{formatDateTime(event.created_at)}</span></div>
          {event.previous_status && <p className="mt-1 text-xs text-muted-foreground">{label(event.previous_status)} → {label(event.new_status)}</p>}
          {event.remitted_amount != null && <p className="mt-1">Remitted: {formatKS(event.remitted_amount)} · Courier fee: {formatKS(event.courier_fee_deducted ?? 0)}</p>}
          {event.reconciled_amount != null && <p>Actual received: {formatKS(event.reconciled_amount)} · Variance: {formatKS(event.variance_amount ?? 0)}</p>}
          {event.payment_reference && <p className="text-xs text-muted-foreground">Reference: {event.payment_reference}</p>}
          {event.note && <p className="mt-1 text-muted-foreground">{event.note}</p>}
        </div>)}
      </div>
      <DialogFooter><Button variant="outline" onClick={()=>setHistorySettlement(null)}>Close</Button></DialogFooter>
    </DialogContent></Dialog>
    <Dialog open={payoutOpen} onOpenChange={setPayoutOpen}><DialogContent className="sm:max-w-lg">
      <DialogHeader><DialogTitle>Record courier payout</DialogTitle></DialogHeader>
      <div className="space-y-3">
        <div className="space-y-1"><Label>Courier</Label><Select value={payoutCourier} onValueChange={setPayoutCourier}><SelectTrigger><SelectValue placeholder="Select courier" /></SelectTrigger><SelectContent>{couriers.filter((c:Row)=>c.is_active).map((c:Row)=><SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-1"><Label>Payout amount</Label><Input type="number" min="0.01" step="0.01" value={payoutAmount} onChange={e=>setPayoutAmount(e.target.value)} /></div>
        <div className="space-y-1"><Label>Payment reference (optional)</Label><Input value={payoutReference} onChange={e=>setPayoutReference(e.target.value)} placeholder="Transfer / receipt reference" /></div>
        <div className="grid grid-cols-2 gap-2"><div className="space-y-1"><Label>Period from</Label><Input type="date" value={periodStart} onChange={e=>setPeriodStart(e.target.value)} /></div><div className="space-y-1"><Label>Period to</Label><Input type="date" value={periodEnd} onChange={e=>setPeriodEnd(e.target.value)} /></div></div>
        <div className="space-y-1"><Label>Note</Label><Textarea value={payoutNote} onChange={e=>setPayoutNote(e.target.value)} /></div>
      </div>
      <DialogFooter><Button variant="outline" onClick={()=>setPayoutOpen(false)}>Cancel</Button><Button disabled={saving} onClick={()=>void createPayout()}>{saving?"Saving…":"Save pending payout"}</Button></DialogFooter>
    </DialogContent></Dialog>
  </div>;
}
