import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, ClipboardCheck, Plus, RefreshCw, Search, PackageCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useRoles } from "@/lib/roles";
import { formatDateTime } from "@/lib/format";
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

export const Route = createFileRoute("/_authenticated/delivery-returns")({ component: DeliveryReturnsPage });

type Row = any;
const nextReturnStatuses: Record<string, string[]> = {
  requested: ["approved", "rejected", "cancelled"],
  approved: ["pickup_scheduled", "picked_up", "received", "inspecting", "cancelled"],
  pickup_scheduled: ["picked_up", "cancelled"], picked_up: ["received", "cancelled"],
  received: ["inspecting"], inspecting: ["exchange_processing", "refund_pending", "completed", "rejected"],
  exchange_processing: ["exchanged", "completed"], exchanged: ["completed"],
  refund_pending: ["refunded", "cancelled"], refunded: ["completed"],
};
const label = (value: string) => value.replaceAll("_", " ").replace(/\b\w/g, c => c.toUpperCase());

function DeliveryReturnsPage() {
  const { isAdmin, isStaff, loading: rolesLoading } = useRoles();
  const allowed = isAdmin || isStaff;
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [returnOpen, setReturnOpen] = useState(false);
  const [podOpen, setPodOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [orderId, setOrderId] = useState("");
  const [orderItemId, setOrderItemId] = useState("");
  const [shipmentId, setShipmentId] = useState("none");
  const [requestType, setRequestType] = useState("return");
  const [reason, setReason] = useState("");
  const [customerNote, setCustomerNote] = useState("");
  const [resolutionNote, setResolutionNote] = useState("");
  const [podShipmentId, setPodShipmentId] = useState("");
  const [receivedBy, setReceivedBy] = useState("");
  const [relation, setRelation] = useState("");
  const [proofUrl, setProofUrl] = useState("");
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [signatureUrl, setSignatureUrl] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [podNote, setPodNote] = useState("");

  const { data: orders = [] } = useQuery({
    queryKey: ["delivery-returns-orders"],
    enabled: allowed && !rolesLoading,
    queryFn: async () => {
      const { data, error } = await supabase.from("orders").select("id,order_no,customer_name,customer_phone").order("created_at", { ascending: false }).limit(500);
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: orderItems = [] } = useQuery({
    queryKey: ["delivery-returns-order-items", orderId],
    enabled: allowed && !rolesLoading && !!orderId,
    queryFn: async () => {
      const { data, error } = await supabase.from("order_items").select("id,product_name,quantity,variant_id").eq("order_id", orderId);
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: shipments = [] } = useQuery({
    queryKey: ["delivery-returns-shipments"],
    enabled: allowed && !rolesLoading,
    queryFn: async () => {
      const { data, error } = await (supabase.from("delivery_shipments" as any) as any).select("id,order_id,tracking_number,recipient_name,status,order:orders(order_no,customer_name)").order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: returns = [], isLoading: returnsLoading } = useQuery({
    queryKey: ["delivery-return-requests"],
    enabled: allowed && !rolesLoading,
    queryFn: async () => {
      const { data, error } = await (supabase.from("delivery_return_requests" as any) as any).select("*,order:orders(order_no,customer_name),shipment:delivery_shipments(tracking_number)").order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: proofs = [], isLoading: proofsLoading } = useQuery({
    queryKey: ["delivery-proofs"],
    enabled: allowed && !rolesLoading,
    queryFn: async () => {
      const { data, error } = await (supabase.from("delivery_proofs" as any) as any).select("*,shipment:delivery_shipments(tracking_number,order:orders(order_no,customer_name))").order("delivered_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  const refresh = async () => {
    await Promise.all(["delivery-return-requests", "delivery-proofs", "delivery-returns-shipments", "delivery-shipments"].map(key => qc.invalidateQueries({ queryKey: [key] })));
  };
  const filteredReturns = useMemo(() => returns.filter((r: Row) => {
    const haystack = [r.order?.order_no, r.order?.customer_name, r.shipment?.tracking_number, r.reason, r.request_type, r.status].filter(Boolean).join(" ").toLowerCase();
    return !search || haystack.includes(search.toLowerCase());
  }), [returns, search]);

  const createReturn = async () => {
    if (!orderId || !reason.trim()) return toast.error("Order and return reason are required");
    setSaving(true);
    const { error } = await (supabase.from("delivery_return_requests" as any) as any).insert({
      order_id: orderId, order_item_id: orderItemId || null, shipment_id: shipmentId === "none" ? null : shipmentId,
      request_type: requestType, reason: reason.trim(), customer_note: customerNote.trim() || null,
      status: "requested",
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(requestType === "return" ? "Return request created" : "Exchange request created");
    setReturnOpen(false); setOrderId(""); setOrderItemId(""); setShipmentId("none"); setReason(""); setCustomerNote(""); await refresh();
  };
  const updateReturn = async (item: Row, status: string) => {
    const { error } = await (supabase.rpc as any)("transition_delivery_return", {
      p_request_id: item.id, p_new_status: status, p_resolution_note: resolutionNote.trim() || null,
    });
    if (error) return toast.error(error.message);
    toast.success("Return / exchange status updated"); setResolutionNote(""); await refresh();
  };
  const openPod = (shipment?: Row) => {
    setPodShipmentId(shipment?.id ?? ""); setReceivedBy(shipment?.recipient_name ?? "");
    setRelation(""); setProofUrl(""); setProofFile(null); setSignatureUrl(""); setLatitude(""); setLongitude(""); setPodNote(""); setPodOpen(true);
  };
  const savePod = async () => {
    if (!podShipmentId || !receivedBy.trim()) return toast.error("Shipment and receiver name are required");
    if ((latitude.trim() && !longitude.trim()) || (!latitude.trim() && longitude.trim())) return toast.error("Enter both GPS latitude and longitude, or leave both blank");
    const lat = latitude.trim() ? Number(latitude) : null;
    const lng = longitude.trim() ? Number(longitude) : null;
    if ((lat !== null && (!Number.isFinite(lat) || lat < -90 || lat > 90)) || (lng !== null && (!Number.isFinite(lng) || lng < -180 || lng > 180))) return toast.error("GPS coordinates are invalid");
    setSaving(true);
    let uploadedPath: string | null = null;
    try {
      if (proofFile) {
        const { data: authData } = await supabase.auth.getUser();
        const safeName = proofFile.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        uploadedPath = `${authData.user?.id ?? "staff"}/${crypto.randomUUID()}-${safeName}`;
        const { error: uploadError } = await supabase.storage.from("delivery-proofs").upload(uploadedPath, proofFile, {
          cacheControl: "3600", upsert: false, contentType: proofFile.type,
        });
        if (uploadError) throw uploadError;
      }
      const { error } = await (supabase.rpc as any)("record_delivery_proof", {
        p_shipment_id: podShipmentId, p_received_by: receivedBy.trim(),
        p_recipient_relation: relation.trim() || null, p_proof_image_url: uploadedPath || proofUrl.trim() || null,
        p_signature_image_url: signatureUrl.trim() || null, p_latitude: lat, p_longitude: lng,
        p_note: podNote.trim() || null, p_delivered_at: new Date().toISOString(),
      });
      if (error) {
        if (uploadedPath) await supabase.storage.from("delivery-proofs").remove([uploadedPath]);
        throw error;
      }
      toast.success("Proof of delivery saved; shipment marked delivered");
      setPodOpen(false); await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save proof of delivery");
    } finally {
      setSaving(false);
    }
  };

  const openEvidence = async (path: string) => {
    if (path.startsWith("https://") || path.startsWith("http://")) { window.open(path, "_blank", "noopener,noreferrer"); return; }
    const { data, error } = await supabase.storage.from("delivery-proofs").createSignedUrl(path, 60);
    if (error || !data?.signedUrl) return toast.error(error?.message ?? "Could not open evidence");
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  };

  if (rolesLoading) return <div className="p-8 text-center text-muted-foreground">Checking access…</div>;
  if (!allowed) return <div className="p-8 text-center text-destructive">Admin or staff permission required.</div>;

  return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-muted-foreground">Manage customer returns, exchanges and delivery confirmation records.</p>
      <div className="flex gap-2">
        <Button variant="outline" onClick={() => openPod()}><ClipboardCheck className="mr-2 h-4 w-4" />Record POD</Button>
        <Button onClick={() => setReturnOpen(true)}><Plus className="mr-2 h-4 w-4" />New return / exchange</Button>
      </div>
    </div>
    <div className="grid gap-3 sm:grid-cols-3">
      <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Open requests</p><p className="text-2xl font-semibold">{returns.filter((r: Row) => !["completed","exchanged","refunded","rejected","cancelled"].includes(r.status)).length}</p></CardContent></Card>
      <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Exchange requests</p><p className="text-2xl font-semibold">{returns.filter((r: Row) => r.request_type === "exchange").length}</p></CardContent></Card>
      <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">POD records</p><p className="text-2xl font-semibold">{proofs.length}</p></CardContent></Card>
    </div>
    <Tabs defaultValue="returns" className="space-y-4">
      <TabsList className="flex h-auto flex-wrap">
        <TabsTrigger value="returns"><ArrowLeftRight className="mr-2 h-4 w-4" />Returns & exchanges</TabsTrigger>
        <TabsTrigger value="pod"><ClipboardCheck className="mr-2 h-4 w-4" />Proof of delivery</TabsTrigger>
      </TabsList>
      <TabsContent value="returns" className="space-y-3">
        <div className="flex gap-2">
          <div className="relative min-w-52 flex-1"><Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" /><Input className="pl-9" placeholder="Search order, customer, reason…" value={search} onChange={e => setSearch(e.target.value)} /></div>
          <Button variant="outline" size="icon" onClick={() => void refresh()}><RefreshCw className="h-4 w-4" /></Button>
        </div>
        <Card><CardContent className="overflow-x-auto p-0"><table className="w-full min-w-[850px] text-sm">
          <thead className="bg-muted/40 text-left text-xs uppercase text-muted-foreground"><tr><th className="px-4 py-3">Order / Customer</th><th>Type</th><th>Reason</th><th>Shipment</th><th>Status</th><th>Created</th><th>Update</th></tr></thead>
          <tbody>
            {returnsLoading && <tr><td colSpan={7} className="p-8 text-center">Loading requests…</td></tr>}
            {!returnsLoading && filteredReturns.length === 0 && <tr><td colSpan={7} className="p-8 text-center text-muted-foreground">No return or exchange requests yet.</td></tr>}
            {filteredReturns.map((r: Row) => <tr key={r.id} className="border-t align-top">
              <td className="px-4 py-3"><p className="font-medium">#{r.order?.order_no ?? "—"}</p><p className="text-xs text-muted-foreground">{r.order?.customer_name ?? "Customer"}</p></td>
              <td className="py-3"><Badge variant="outline">{label(r.request_type)}</Badge></td>
              <td className="max-w-64 whitespace-normal py-3">{r.reason}{r.customer_note && <p className="text-xs text-muted-foreground">{r.customer_note}</p>}</td>
              <td className="py-3">{r.shipment?.tracking_number ?? "—"}</td>
              <td className="py-3"><Badge variant="outline">{label(r.status)}</Badge></td>
              <td className="py-3 text-xs text-muted-foreground">{formatDateTime(r.created_at)}</td>
              <td className="py-3"><Select value="" onValueChange={v => void updateReturn(r,v)}><SelectTrigger className="h-8 w-40"><SelectValue placeholder="Update status" /></SelectTrigger><SelectContent>{(nextReturnStatuses[r.status] ?? []).map(s => <SelectItem key={s} value={s}>{label(s)}</SelectItem>)}</SelectContent></Select></td>
            </tr>)}
          </tbody>
        </table></CardContent></Card>
        <div className="max-w-xl space-y-1"><Label>Resolution note (applies to next status update)</Label><Input value={resolutionNote} onChange={e => setResolutionNote(e.target.value)} placeholder="Inspection result, exchange details, refund reference…" /></div>
      </TabsContent>
      <TabsContent value="pod" className="space-y-3">
        <Card><CardContent className="overflow-x-auto p-0"><table className="w-full min-w-[800px] text-sm">
          <thead className="bg-muted/40 text-left text-xs uppercase text-muted-foreground"><tr><th className="px-4 py-3">Order / Tracking</th><th>Received by</th><th>Evidence</th><th>GPS</th><th>Delivered at</th></tr></thead>
          <tbody>
            {proofsLoading && <tr><td colSpan={5} className="p-8 text-center">Loading POD records…</td></tr>}
            {!proofsLoading && proofs.length === 0 && <tr><td colSpan={5} className="p-8 text-center text-muted-foreground">No proof-of-delivery records yet.</td></tr>}
            {proofs.map((p: Row) => <tr key={p.id} className="border-t align-top">
              <td className="px-4 py-3"><p className="font-medium">#{p.shipment?.order?.order_no ?? "—"}</p><p className="text-xs text-muted-foreground">{p.shipment?.tracking_number ?? "No tracking"}</p></td>
              <td className="py-3">{p.received_by}{p.recipient_relation && <p className="text-xs text-muted-foreground">{p.recipient_relation}</p>}</td>
              <td className="py-3">{p.proof_image_url ? <button className="text-primary underline" onClick={() => void openEvidence(p.proof_image_url)}>Photo</button> : "—"}{p.signature_image_url ? <a className="ml-2 text-primary underline" href={p.signature_image_url} target="_blank" rel="noreferrer">Signature</a> : null}</td>
              <td className="py-3">{p.latitude != null && p.longitude != null ? `${p.latitude}, ${p.longitude}` : "—"}</td>
              <td className="py-3 text-xs text-muted-foreground">{formatDateTime(p.delivered_at)}</td>
            </tr>)}
          </tbody>
        </table></CardContent></Card>
        <div className="flex flex-wrap gap-2">
          {shipments.filter((s: Row) => ["out_for_delivery", "delivery_failed"].includes(s.status) && !proofs.some((p: Row) => p.shipment_id === s.id)).slice(0,8).map((s: Row) => <Button key={s.id} size="sm" variant="outline" onClick={() => openPod(s)}><PackageCheck className="mr-2 h-4 w-4" />#{s.order?.order_no ?? "—"} · {s.tracking_number ?? s.recipient_name}</Button>)}
        </div>
      </TabsContent>
    </Tabs>
    <Dialog open={returnOpen} onOpenChange={setReturnOpen}><DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
      <DialogHeader><DialogTitle>Create return / exchange request</DialogTitle></DialogHeader>
      <div className="space-y-3">
        <div className="space-y-1"><Label>Request type</Label><Select value={requestType} onValueChange={setRequestType}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="return">Return</SelectItem><SelectItem value="exchange">Exchange</SelectItem></SelectContent></Select></div>
        <div className="space-y-1"><Label>Order</Label><Select value={orderId} onValueChange={v => { setOrderId(v); setOrderItemId(""); setShipmentId("none"); }}><SelectTrigger><SelectValue placeholder="Select order" /></SelectTrigger><SelectContent>{orders.map((o: Row) => <SelectItem key={o.id} value={o.id}>#{o.order_no} · {o.customer_name ?? "Customer"}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-1"><Label>Order item (optional)</Label><Select value={orderItemId || "none"} onValueChange={v => setOrderItemId(v === "none" ? "" : v)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">Whole order / not specified</SelectItem>{orderItems.map((item: Row) => <SelectItem key={item.id} value={item.id}>{item.product_name} · Qty {item.quantity}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-1"><Label>Related shipment (optional)</Label><Select value={shipmentId} onValueChange={setShipmentId}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">No shipment selected</SelectItem>{shipments.filter((s: Row) => s.order_id === orderId).map((s: Row) => <SelectItem key={s.id} value={s.id}>{s.tracking_number ?? s.recipient_name ?? s.id}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-1"><Label>Reason</Label><Textarea value={reason} onChange={e => setReason(e.target.value)} placeholder="Damaged, incorrect item, size / compatibility issue…" /></div>
        <div className="space-y-1"><Label>Customer note</Label><Textarea value={customerNote} onChange={e => setCustomerNote(e.target.value)} placeholder="Optional details" /></div>
      </div>
      <DialogFooter><Button variant="outline" onClick={() => setReturnOpen(false)}>Cancel</Button><Button disabled={saving} onClick={() => void createReturn()}>{saving ? "Saving…" : "Create request"}</Button></DialogFooter>
    </DialogContent></Dialog>
    <Dialog open={podOpen} onOpenChange={setPodOpen}><DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
      <DialogHeader><DialogTitle>Record proof of delivery</DialogTitle></DialogHeader>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1 sm:col-span-2"><Label>Shipment</Label><Select value={podShipmentId} onValueChange={v => { setPodShipmentId(v); const s = shipments.find((x: Row) => x.id === v); if (s?.recipient_name) setReceivedBy(s.recipient_name); }}><SelectTrigger><SelectValue placeholder="Select shipment" /></SelectTrigger><SelectContent>{shipments.filter((s: Row) => ["out_for_delivery", "delivery_failed"].includes(s.status) && !proofs.some((p: Row) => p.shipment_id === s.id)).map((s: Row) => <SelectItem key={s.id} value={s.id}>#{s.order?.order_no ?? "—"} · {s.tracking_number ?? s.recipient_name}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-1"><Label>Received by</Label><Input value={receivedBy} onChange={e => setReceivedBy(e.target.value)} /></div>
        <div className="space-y-1"><Label>Relationship</Label><Input value={relation} onChange={e => setRelation(e.target.value)} placeholder="Customer / family / staff" /></div>
        <div className="space-y-1 sm:col-span-2"><Label>Upload delivery photo / file (private)</Label><Input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={e => setProofFile(e.target.files?.[0] ?? null)} /><p className="text-xs text-muted-foreground">JPG, PNG, WEBP or PDF · Max 10 MB. Stored in private delivery evidence storage.</p></div>\n        <div className="space-y-1 sm:col-span-2"><Label>Or external photo URL (optional)</Label><Input value={proofUrl} onChange={e => setProofUrl(e.target.value)} placeholder="https://…" /></div>
        <div className="space-y-1 sm:col-span-2"><Label>Signature image URL (optional)</Label><Input value={signatureUrl} onChange={e => setSignatureUrl(e.target.value)} placeholder="https://…" /></div>
        <div className="space-y-1"><Label>GPS latitude (optional)</Label><Input value={latitude} onChange={e => setLatitude(e.target.value)} placeholder="16.8661" /></div>
        <div className="space-y-1"><Label>GPS longitude (optional)</Label><Input value={longitude} onChange={e => setLongitude(e.target.value)} placeholder="96.1951" /></div>
        <div className="space-y-1 sm:col-span-2"><Label>Delivery note</Label><Textarea value={podNote} onChange={e => setPodNote(e.target.value)} /></div>
      </div>
      <DialogFooter><Button variant="outline" onClick={() => setPodOpen(false)}>Cancel</Button><Button disabled={saving} onClick={() => void savePod()}>{saving ? "Saving…" : "Save POD & mark delivered"}</Button></DialogFooter>
    </DialogContent></Dialog>
  </div>;
}
