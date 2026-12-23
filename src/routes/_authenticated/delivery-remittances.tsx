import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw, Plus, Banknote, ArrowLeftRight, CheckCircle2, Download } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useRoles } from "@/lib/roles";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/delivery-remittances")({ component: RoyalExpressFinancePage });
type Row = any;
const money = (n: unknown) => Number(n ?? 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
const dateLabel = (v: string | null) => v ? new Date(v).toLocaleDateString() : "—";

function RoyalExpressFinancePage() {
  const { isAdmin, isStaff, loading } = useRoles();
  const allowed = isAdmin || isStaff;
  const qc = useQueryClient();
  const [courierId, setCourierId] = useState("");
  const [remittanceRef, setRemittanceRef] = useState("");
  const [transferRef, setTransferRef] = useState("");
  const [transferDate, setTransferDate] = useState(new Date().toISOString().slice(0, 10));
  const [remittanceAmount, setRemittanceAmount] = useState("");
  const [remittanceNote, setRemittanceNote] = useState("");
  const [bankAccount, setBankAccount] = useState("");
  const [bankRef, setBankRef] = useState("");
  const [bankDate, setBankDate] = useState(new Date().toISOString().slice(0, 10));
  const [bankAmount, setBankAmount] = useState("");
  const [bankNote, setBankNote] = useState("");
  const [remittanceEvidence, setRemittanceEvidence] = useState<File | null>(null);
  const [bankEvidence, setBankEvidence] = useState<File | null>(null);
  const [selectedRemittance, setSelectedRemittance] = useState("");
  const [selectedShipment, setSelectedShipment] = useState("");
  const [shipmentAllocationAmount, setShipmentAllocationAmount] = useState("");
  const [selectedReceipt, setSelectedReceipt] = useState("");
  const [selectedRemittanceAllocation, setSelectedRemittanceAllocation] = useState("");
  const [bankAllocationAmount, setBankAllocationAmount] = useState("");
  const [busy, setBusy] = useState(false);

  const { data: couriers = [] } = useQuery({
    queryKey: ["royal-finance-couriers"], enabled: allowed && !loading,
    queryFn: async () => {
      const { data, error } = await (supabase.from("delivery_couriers" as any) as any)
        .select("id,name,is_active").eq("is_active", true).order("name");
      if (error) throw error; return data ?? [];
    },
  });
  const { data: remittances = [], isLoading: remittancesLoading } = useQuery({
    queryKey: ["royal-remittances"], enabled: allowed && !loading,
    queryFn: async () => {
      const { data, error } = await (supabase.from("courier_remittance_reconciliation" as any) as any)
        .select("*").order("transfer_date", { ascending: false });
      if (error) throw error; return data ?? [];
    },
  });
  const { data: receipts = [] } = useQuery({
    queryKey: ["royal-bank-receipts"], enabled: allowed && !loading,
    queryFn: async () => {
      const { data, error } = await (supabase.from("courier_bank_receipt_reconciliation" as any) as any)
        .select("*").order("received_at", { ascending: false });
      if (error) throw error; return data ?? [];
    },
  });
  const { data: shipmentBalances = [] } = useQuery({
    queryKey: ["royal-shipment-reconciliation"], enabled: allowed && !loading,
    queryFn: async () => {
      const { data, error } = await (supabase.from("courier_shipment_reconciliation" as any) as any)
        .select("*").order("tracking_number");
      if (error) throw error; return data ?? [];
    },
  });
  const { data: allocations = [] } = useQuery({
    queryKey: ["royal-remittance-allocations"], enabled: allowed && !loading,
    queryFn: async () => {
      const { data, error } = await (supabase.from("courier_remittance_allocations" as any) as any)
        .select("id,amount,status,shipment_id,remittance_id,shipment:delivery_shipments(tracking_number),remittance:courier_remittances(remittance_reference,transfer_reference)")
        .eq("status", "active").order("created_at", { ascending: false });
      if (error) throw error; return data ?? [];
    },
  });
  const refresh = async () => {
    await Promise.all([
      "royal-remittances", "royal-bank-receipts", "royal-shipment-reconciliation",
      "royal-remittance-allocations",
    ].map(key => qc.invalidateQueries({ queryKey: [key] })));
  };

  const uploadEvidence = async (file: File | null) => {
    if (!file) return null;
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `${Date.now()}-${crypto.randomUUID()}-${safeName}`;
    const { error } = await supabase.storage.from("courier-financial-evidence").upload(path, file, { upsert: false });
    if (error) throw error;
    return path;
  };
  const openEvidence = async (path: string | null) => {
    if (!path) return;
    const { data, error } = await supabase.storage.from("courier-financial-evidence").createSignedUrl(path, 300);
    if (error) return toast.error(error.message);
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  };
  const saveRemittance = async () => {
    const amount = Number(remittanceAmount);
    if (!courierId || !Number.isFinite(amount) || amount <= 0) return toast.error("Courier and a positive transfer amount are required");
    setBusy(true);
    let evidencePath: string | null = null;
    try { evidencePath = await uploadEvidence(remittanceEvidence); } catch (error) { setBusy(false); return toast.error(error instanceof Error ? error.message : "Evidence upload failed"); }
    const { error } = await (supabase.from("courier_remittances" as any) as any).insert({
      courier_id: courierId, remittance_reference: remittanceRef.trim() || null,
      transfer_reference: transferRef.trim() || null, transfer_date: transferDate,
      amount, currency_code: "MMK", status: "recorded", notes: remittanceNote.trim() || null, evidence_path: evidencePath,
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Royal Express remittance recorded");
    setRemittanceRef(""); setTransferRef(""); setRemittanceAmount(""); setRemittanceNote(""); setRemittanceEvidence(null); await refresh();
  };
  const saveReceipt = async () => {
    const amount = Number(bankAmount);
    if (!Number.isFinite(amount) || amount <= 0) return toast.error("Enter a valid bank received amount");
    setBusy(true);
    let evidencePath: string | null = null;
    try { evidencePath = await uploadEvidence(bankEvidence); } catch (error) { setBusy(false); return toast.error(error instanceof Error ? error.message : "Evidence upload failed"); }
    const { error } = await (supabase.from("courier_bank_receipts" as any) as any).insert({
      bank_account_name: bankAccount.trim() || null, transaction_reference: bankRef.trim() || null,
      received_at: new Date(bankDate + "T12:00:00").toISOString(), amount, currency_code: "MMK",
      status: "unverified", notes: bankNote.trim() || null, evidence_path: evidencePath,
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Bank receipt saved as unverified");
    setBankAccount(""); setBankRef(""); setBankAmount(""); setBankNote(""); setBankEvidence(null); await refresh();
  };
  const allocateRemittance = async () => {
    const amount = Number(shipmentAllocationAmount);
    if (!selectedRemittance || !selectedShipment || !Number.isFinite(amount) || amount <= 0) return toast.error("Choose a remittance, shipment and positive amount");
    setBusy(true);
    const { error } = await (supabase.rpc as any)("allocate_courier_remittance", {
      p_remittance_id: selectedRemittance, p_shipment_id: selectedShipment,
      p_amount: amount, p_note: "Royal Express shipment remittance allocation",
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Remittance allocated to shipment"); setShipmentAllocationAmount(""); await refresh();
  };
  const verifyReceipt = async (id: string) => {
    setBusy(true);
    const { error } = await (supabase.rpc as any)("verify_courier_bank_receipt", { p_receipt_id: id });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Bank receipt verified"); await refresh();
  };
  const allocateBank = async () => {
    const amount = Number(bankAllocationAmount);
    if (!selectedReceipt || !selectedRemittanceAllocation || !Number.isFinite(amount) || amount <= 0) return toast.error("Choose a verified receipt, shipment allocation and amount");
    setBusy(true);
    const { error } = await (supabase.rpc as any)("allocate_courier_bank_receipt_to_shipment", {
      p_bank_receipt_id: selectedReceipt, p_remittance_allocation_id: selectedRemittanceAllocation,
      p_amount: amount, p_note: "Verified bank receipt allocation",
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Bank receipt allocated to shipment remittance"); setBankAllocationAmount(""); await refresh();
  };
  const exportCsv = () => {
    const rows = [
      ["Tracking","Delivery Status","COD Collected","Delivery Fee","Other Deductions","Expected Net","Royal Remitted","Bank Received","Remittance Outstanding","Bank Outstanding","Financial Status"],
      ...shipmentBalances.map((s: Row) => [s.tracking_number,s.delivery_status,s.cod_collected,s.delivery_fee_deducted,s.other_approved_deductions,s.expected_net_remittance,s.royal_reported_remittance,s.verified_bank_received,s.remittance_outstanding,s.bank_outstanding,s.financial_status]),
    ];
    const csv = "\uFEFF" + rows.map(row => row.map((v: unknown) => '"' + String(v ?? "").replaceAll('"','""') + '"').join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    const a = document.createElement("a"); a.href = url; a.download = "mycase-royal-express-reconciliation.csv"; a.click(); URL.revokeObjectURL(url);
  };

  if (loading) return <div className="p-8 text-center text-muted-foreground">Checking access…</div>;
  if (!allowed) return <div className="p-8 text-center text-destructive">Admin or staff permission required.</div>;

  const selectedCourierId = remittances.find((r: Row) => r.remittance_id === selectedRemittance)?.courier_id;
  const eligibleShipments = shipmentBalances.filter((s: Row) =>
    s.courier_id === selectedCourierId && s.cod_settlement_id && s.financial_status !== "fully_reconciled"
  );

  return <div className="space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-2xl font-semibold">Royal Express Finance</h1>
        <p className="text-sm text-muted-foreground">Courier-reported remittances and verified bank receipts are tracked separately.</p></div>
      <Button variant="outline" onClick={() => void refresh()}><RefreshCw className="mr-2 h-4 w-4" />Refresh</Button>
    </div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Royal Transfers</CardTitle></CardHeader><CardContent className="text-xl font-semibold">{money(remittances.reduce((n: number,r: Row)=>n+Number(r.amount||0),0))} Ks</CardContent></Card>
      <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Allocated to Shipments</CardTitle></CardHeader><CardContent className="text-xl font-semibold">{money(remittances.reduce((n: number,r: Row)=>n+Number(r.allocated_to_shipments||0),0))} Ks</CardContent></Card>
      <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Verified Bank Received</CardTitle></CardHeader><CardContent className="text-xl font-semibold">{money(receipts.filter((r: Row)=>r.status==="verified").reduce((n: number,r: Row)=>n+Number(r.amount||0),0))} Ks</CardContent></Card>
      <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Bank Outstanding</CardTitle></CardHeader><CardContent className="text-xl font-semibold">{money(remittances.reduce((n: number,r: Row)=>n+Number(r.bank_outstanding||0),0))} Ks</CardContent></Card>
    </div>
    <Tabs defaultValue="remittances" className="space-y-4">
      <TabsList className="flex h-auto flex-wrap"><TabsTrigger value="remittances">Royal Remittances</TabsTrigger><TabsTrigger value="bank">Bank Received</TabsTrigger><TabsTrigger value="reconciliation">Shipment Reconciliation</TabsTrigger></TabsList>
      <TabsContent value="remittances" className="space-y-4">
        <Card><CardHeader><CardTitle className="flex items-center gap-2"><Plus className="h-4 w-4" />Record Royal Express Transfer</CardTitle></CardHeader><CardContent className="grid gap-3 md:grid-cols-3">
          <div><Label>Courier</Label><Select value={courierId} onValueChange={setCourierId}><SelectTrigger><SelectValue placeholder="Select courier" /></SelectTrigger><SelectContent>{couriers.map((c: Row)=><SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent></Select></div>
          <div><Label>Remittance Reference</Label><Input value={remittanceRef} onChange={e=>setRemittanceRef(e.target.value)} placeholder="Batch / statement reference" /></div>
          <div><Label>Transfer Reference</Label><Input value={transferRef} onChange={e=>setTransferRef(e.target.value)} placeholder="Royal transfer reference" /></div>
          <div><Label>Transfer Date</Label><Input type="date" value={transferDate} onChange={e=>setTransferDate(e.target.value)} /></div>
          <div><Label>Amount (MMK)</Label><Input type="number" min="0" step="0.01" value={remittanceAmount} onChange={e=>setRemittanceAmount(e.target.value)} /></div>
          <div><Label>Notes</Label><Input value={remittanceNote} onChange={e=>setRemittanceNote(e.target.value)} /></div>
          <div><Label>Transfer Evidence (optional)</Label><Input type="file" accept="image/*,.pdf" onChange={e=>setRemittanceEvidence(e.target.files?.[0] ?? null)} /></div>
          <div className="md:col-span-3"><Button onClick={()=>void saveRemittance()} disabled={busy}><Plus className="mr-2 h-4 w-4" />Save Transfer</Button></div>
        </CardContent></Card>
        <Card><CardHeader><CardTitle>Allocate Royal Transfers to Shipments</CardTitle></CardHeader><CardContent className="grid gap-3 md:grid-cols-4">
          <div><Label>Royal Transfer</Label><Select value={selectedRemittance} onValueChange={setSelectedRemittance}><SelectTrigger><SelectValue placeholder="Select transfer" /></SelectTrigger><SelectContent>{remittances.filter((r: Row)=>r.status==="recorded").map((r: Row)=><SelectItem key={r.remittance_id} value={r.remittance_id}>{r.remittance_reference || r.transfer_reference || r.remittance_id.slice(0,8)} · {money(r.amount)} Ks</SelectItem>)}</SelectContent></Select></div>
          <div><Label>Shipment</Label><Select value={selectedShipment} onValueChange={setSelectedShipment}><SelectTrigger><SelectValue placeholder="Select shipment" /></SelectTrigger><SelectContent>{eligibleShipments.map((s: Row)=><SelectItem key={s.shipment_id} value={s.shipment_id}>{s.tracking_number || s.shipment_id.slice(0,8)} · {money(s.expected_net_remittance)} Ks</SelectItem>)}</SelectContent></Select></div>
          <div><Label>Allocated Amount (MMK)</Label><Input type="number" min="0" step="0.01" value={shipmentAllocationAmount} onChange={e=>setShipmentAllocationAmount(e.target.value)} /></div>
          <div className="flex items-end"><Button onClick={()=>void allocateRemittance()} disabled={busy}><ArrowLeftRight className="mr-2 h-4 w-4" />Allocate</Button></div>
        </CardContent></Card>
        <Card><CardHeader><CardTitle>Remittance Ledger</CardTitle></CardHeader><CardContent className="overflow-x-auto"><table className="w-full min-w-[780px] text-sm"><thead><tr className="border-b text-left"><th className="p-2">Date</th><th className="p-2">Reference</th><th className="p-2">Transfer</th><th className="p-2 text-right">Amount</th><th className="p-2 text-right">Allocated</th><th className="p-2 text-right">Bank Received</th><th className="p-2">Status</th></tr></thead><tbody>{remittances.map((r: Row)=><tr key={r.remittance_id} className="border-b"><td className="p-2">{dateLabel(r.transfer_date)}</td><td className="p-2">{r.remittance_reference || "—"}</td><td className="p-2">{r.transfer_reference || "—"}</td><td className="p-2 text-right">{money(r.amount)}</td><td className="p-2 text-right">{money(r.allocated_to_shipments)}</td><td className="p-2 text-right">{money(r.verified_bank_received)}</td><td className="p-2"><Badge variant="outline">{r.allocation_status?.replaceAll("_"," ")} · {r.bank_status?.replaceAll("_"," ")}</Badge></td></tr>)}</tbody></table>{remittancesLoading && <p className="p-3 text-muted-foreground">Loading…</p>}</CardContent></Card>
      </TabsContent>
      <TabsContent value="bank" className="space-y-4">
        <Card><CardHeader><CardTitle className="flex items-center gap-2"><Banknote className="h-4 w-4" />Record Actual Bank Receipt</CardTitle></CardHeader><CardContent className="grid gap-3 md:grid-cols-3">
          <div><Label>Bank / Account</Label><Input value={bankAccount} onChange={e=>setBankAccount(e.target.value)} placeholder="Bank account name" /></div>
          <div><Label>Bank Transaction Reference</Label><Input value={bankRef} onChange={e=>setBankRef(e.target.value)} placeholder="Unique bank reference" /></div>
          <div><Label>Received Date</Label><Input type="date" value={bankDate} onChange={e=>setBankDate(e.target.value)} /></div>
          <div><Label>Actual Amount Received (MMK)</Label><Input type="number" min="0" step="0.01" value={bankAmount} onChange={e=>setBankAmount(e.target.value)} /></div>
          <div><Label>Notes</Label><Input value={bankNote} onChange={e=>setBankNote(e.target.value)} /></div>
          <div><Label>Bank Evidence (optional)</Label><Input type="file" accept="image/*,.pdf" onChange={e=>setBankEvidence(e.target.files?.[0] ?? null)} /></div>
          <div className="md:col-span-3"><Button onClick={()=>void saveReceipt()} disabled={busy}><Plus className="mr-2 h-4 w-4" />Save as Unverified</Button></div>
        </CardContent></Card>
        <Card><CardHeader><CardTitle>Bank Receipts</CardTitle></CardHeader><CardContent className="overflow-x-auto"><table className="w-full min-w-[720px] text-sm"><thead><tr className="border-b text-left"><th className="p-2">Received</th><th className="p-2">Bank / Account</th><th className="p-2">Transaction Ref</th><th className="p-2 text-right">Amount</th><th className="p-2 text-right">Allocated</th><th className="p-2 text-right">Unmatched</th><th className="p-2">Status</th><th className="p-2">Action</th></tr></thead><tbody>{receipts.map((r: Row)=><tr key={r.id} className="border-b"><td className="p-2">{dateLabel(r.received_at)}</td><td className="p-2">{r.bank_account_name || "—"}</td><td className="p-2">{r.transaction_reference || "—"}</td><td className="p-2 text-right">{money(r.amount)} Ks</td><td className="p-2 text-right">{money(r.allocated_amount)} Ks</td><td className="p-2 text-right">{money(r.unmatched_amount)} Ks</td><td className="p-2"><Badge variant="outline">{r.reconciliation_status?.replaceAll("_"," ")}</Badge></td><td className="p-2 flex gap-2">{r.evidence_path ? <Button size="sm" variant="ghost" onClick={()=>void openEvidence(r.evidence_path)}>Evidence</Button> : null}{r.status==="unverified" ? <Button size="sm" variant="outline" disabled={busy} onClick={()=>void verifyReceipt(r.id)}><CheckCircle2 className="mr-1 h-3 w-3" />Verify</Button> : "—"}</td></tr>)}</tbody></table></CardContent></Card>
        <Card><CardHeader><CardTitle>Allocate Verified Bank Receipt to Shipment</CardTitle></CardHeader><CardContent className="grid gap-3 md:grid-cols-4">
          <div><Label>Verified Receipt</Label><Select value={selectedReceipt} onValueChange={setSelectedReceipt}><SelectTrigger><SelectValue placeholder="Select receipt" /></SelectTrigger><SelectContent>{receipts.filter((r: Row)=>r.status==="verified").map((r: Row)=><SelectItem key={r.id} value={r.id}>{r.transaction_reference || r.id.slice(0,8)} · {money(r.amount)} Ks</SelectItem>)}</SelectContent></Select></div>
          <div><Label>Shipment Remittance Allocation</Label><Select value={selectedRemittanceAllocation} onValueChange={setSelectedRemittanceAllocation}><SelectTrigger><SelectValue placeholder="Select shipment allocation" /></SelectTrigger><SelectContent>{allocations.map((a: Row)=><SelectItem key={a.id} value={a.id}>{a.shipment?.tracking_number || a.id.slice(0,8)} · {money(a.amount)} Ks</SelectItem>)}</SelectContent></Select></div>
          <div><Label>Bank Amount Allocated (MMK)</Label><Input type="number" min="0" step="0.01" value={bankAllocationAmount} onChange={e=>setBankAllocationAmount(e.target.value)} /></div>
          <div className="flex items-end"><Button onClick={()=>void allocateBank()} disabled={busy}><ArrowLeftRight className="mr-2 h-4 w-4" />Allocate</Button></div>
        </CardContent></Card>
      </TabsContent>
      <TabsContent value="reconciliation" className="space-y-4">
        <div className="flex justify-end"><Button variant="outline" onClick={exportCsv}><Download className="mr-2 h-4 w-4" />Export CSV</Button></div>
        <Card><CardHeader><CardTitle>Shipment-level Financial Reconciliation</CardTitle></CardHeader><CardContent className="overflow-x-auto"><table className="w-full min-w-[980px] text-sm"><thead><tr className="border-b text-left">{["Tracking","COD Collected","Delivery Fee","Other Deduction","Expected Net","Royal Remitted","Bank Received","Remit Outstanding","Bank Outstanding","Status"].map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead><tbody>{shipmentBalances.map((s: Row)=><tr key={s.shipment_id} className="border-b"><td className="p-2">{s.tracking_number || s.shipment_id.slice(0,8)}</td><td className="p-2 text-right">{money(s.cod_collected)}</td><td className="p-2 text-right">{money(s.delivery_fee_deducted)}</td><td className="p-2 text-right">{money(s.other_approved_deductions)}</td><td className="p-2 text-right">{money(s.expected_net_remittance)}</td><td className="p-2 text-right">{money(s.royal_reported_remittance)}</td><td className="p-2 text-right">{money(s.verified_bank_received)}</td><td className="p-2 text-right">{money(s.remittance_outstanding)}</td><td className="p-2 text-right">{money(s.bank_outstanding)}</td><td className="p-2"><Badge variant="outline">{s.financial_status?.replaceAll("_"," ")}</Badge></td></tr>)}</tbody></table></CardContent></Card>
      </TabsContent>
    </Tabs>
  </div>;
}
