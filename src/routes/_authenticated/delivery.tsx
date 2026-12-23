import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Search, Truck, PackageCheck, Wallet, RefreshCw, Users, ScanLine } from "lucide-react";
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
import { BarcodeScanner } from "@/components/BarcodeScanner";

export const Route = createFileRoute("/_authenticated/delivery")({ component: DeliveryPage });

type Row = any;
const statuses = ["pending", "preparing", "ready_for_pickup", "picked_up", "in_transit", "out_for_delivery", "delivered", "delivery_failed", "returned", "cancelled"];
const statusLabel: Record<string, string> = {
  pending: "Pending", preparing: "Preparing", ready_for_pickup: "Ready for pickup",
  picked_up: "Picked up", in_transit: "In transit", out_for_delivery: "Out for delivery",
  delivered: "Delivered", delivery_failed: "Delivery failed", returned: "Returned", cancelled: "Cancelled",
};
const nextStatuses: Record<string, string[]> = {
  pending: ["preparing", "cancelled"], preparing: ["ready_for_pickup", "cancelled"],
  ready_for_pickup: ["picked_up", "cancelled"], picked_up: ["in_transit", "delivery_failed", "returned"],
  in_transit: ["out_for_delivery", "delivery_failed", "returned"], out_for_delivery: ["delivered", "delivery_failed", "returned"],
  delivery_failed: ["preparing", "picked_up", "in_transit", "out_for_delivery", "returned", "cancelled"], delivered: ["returned"],
};
const badgeClass: Record<string, string> = {
  delivered: "bg-emerald-500/15 text-emerald-700", in_transit: "bg-blue-500/15 text-blue-700",
  out_for_delivery: "bg-blue-500/15 text-blue-700", delivery_failed: "bg-red-500/15 text-red-700",
  returned: "bg-orange-500/15 text-orange-700", cancelled: "bg-muted text-muted-foreground",
};

function DeliveryPage() {
  const qc = useQueryClient();
  const { isAdmin, isStaff, loading: rolesLoading } = useRoles();
  const allowed = isAdmin || isStaff;
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [scannerOpen, setScannerOpen] = useState(false);
  const [shipmentOpen, setShipmentOpen] = useState(false);
  const [courierOpen, setCourierOpen] = useState(false);
  const [selected, setSelected] = useState<Row | null>(null);
  const [eventNote, setEventNote] = useState("");
  const [courierName, setCourierName] = useState("");
  const [courierPhone, setCourierPhone] = useState("");
  const [courierArea, setCourierArea] = useState("");
  const [orderId, setOrderId] = useState("");
  const [courierId, setCourierId] = useState("none");
  const [originWarehouseId, setOriginWarehouseId] = useState("none");
  const [destinationWarehouseId, setDestinationWarehouseId] = useState("none");
  const [tracking, setTracking] = useState("");
  const [recipient, setRecipient] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [region, setRegion] = useState("");
  const [fee, setFee] = useState("0");
  const [cod, setCod] = useState("0");
  const [instructions, setInstructions] = useState("");
  const [saving, setSaving] = useState(false);

  const { data: shipments = [], isLoading, error } = useQuery({
    queryKey: ["delivery-shipments"],
    enabled: allowed && !rolesLoading,
    queryFn: async () => {
      const { data, error } = await (supabase.from("delivery_shipments" as any) as any)
        .select("*, courier:delivery_couriers(id,name,phone), order:orders(id,order_no,customer_name,customer_phone), origin:delivery_warehouses!delivery_shipments_origin_warehouse_id_fkey(name), destination_warehouse:delivery_warehouses!delivery_shipments_destination_warehouse_id_fkey(name), destination_branch:delivery_branches(name)")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: couriers = [] } = useQuery({
    queryKey: ["delivery-couriers"],
    enabled: allowed && !rolesLoading,
    queryFn: async () => {
      const { data, error } = await (supabase.from("delivery_couriers" as any) as any).select("*").order("name");
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: warehouses = [] } = useQuery({
    queryKey: ["delivery-shipment-warehouses"],
    enabled: allowed && !rolesLoading,
    queryFn: async () => {
      const { data, error } = await (supabase.from("delivery_warehouses" as any) as any)
        .select("id,name,code,branch_id,branch:delivery_branches(name,code)").eq("is_active", true).order("name");
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: orders = [] } = useQuery({
    queryKey: ["delivery-orders-select"],
    enabled: allowed && !rolesLoading,
    queryFn: async () => {
      const { data, error } = await supabase.from("orders").select("id,order_no,customer_id,customer_name,customer_phone,total,balance_amount,payment_status,status,customer:customers(address,city,region)").order("created_at", { ascending: false }).limit(300);
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: events = [] } = useQuery({
    queryKey: ["delivery-events", selected?.id],
    enabled: !!selected?.id,
    queryFn: async () => {
      const { data, error } = await (supabase.from("delivery_status_events" as any) as any).select("*").eq("shipment_id", selected.id).order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: codRows = [] } = useQuery({
    queryKey: ["delivery-cod"],
    enabled: allowed && !rolesLoading,
    queryFn: async () => {
      const { data, error } = await (supabase.from("delivery_cod_settlements" as any) as any).select("*, shipment:delivery_shipments(tracking_number,order:orders(order_no,customer_name))").order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  const filtered = useMemo(() => shipments.filter((s: Row) => {
    const text = [s.tracking_number, s.order?.order_no, s.recipient_name, s.recipient_phone, s.address_line, s.city].filter(Boolean).join(" ").toLowerCase();
    return (!search || text.includes(search.toLowerCase())) && (statusFilter === "all" || s.status === statusFilter);
  }), [shipments, search, statusFilter]);
  const handleWaybillScan = useCallback((rawCode: string) => {
    const value = rawCode.trim();
    let trackingCode = value;
    try {
      const parsed = new URL(value);
      trackingCode =
        parsed.searchParams.get("tracking") ||
        parsed.searchParams.get("tracking_number") ||
        parsed.searchParams.get("waybill") ||
        decodeURIComponent(parsed.pathname.split("/").filter(Boolean).pop() || value);
    } catch {
      // A plain QR/barcode value is treated as the tracking number.
    }
    const normalized = trackingCode.trim();
    setSearch(normalized);
    setStatusFilter("all");
    const match = shipments.find((shipment: Row) =>
      String(shipment.tracking_number ?? "").trim().toLowerCase() === normalized.toLowerCase()
    );
    if (match) {
      setSelected(match);
      setEventNote("");
      toast.success("Waybill found");
    } else {
      toast.info("No matching waybill. Check the scanned code or enter the tracking number manually.");
    }
  }, [shipments]);

  const refresh = async () => {
    await Promise.all(["delivery-shipments", "delivery-couriers", "delivery-cod", "delivery-events", "orders"].map(queryKey => qc.invalidateQueries({ queryKey: [queryKey] })));
  };
  const openShipment = (order?: Row) => {
    setOrderId(order?.id ?? "");
    setRecipient(order?.customer_name ?? "");
    setPhone(order?.customer_phone ?? "");
    setAddress(order?.customer?.address ?? "");
    setCity(order?.customer?.city ?? "");
    setRegion(order?.customer?.region ?? "");
    setCourierId("none"); setOriginWarehouseId("none"); setDestinationWarehouseId("none"); setTracking(""); setFee("0"); setCod(order?.payment_status === "paid" ? "0" : String(order?.balance_amount ?? order?.total ?? 0));
    setInstructions(""); setShipmentOpen(true);
  };
  const createShipment = async () => {
    const order = orders.find((o: Row) => o.id === orderId);
    if (!orderId || !recipient.trim() || !phone.trim() || !address.trim()) return toast.error("Order, recipient, phone and address are required");
    const shippingFee = Number(fee), codAmount = Number(cod);
    if (![shippingFee, codAmount].every(n => Number.isFinite(n) && n >= 0)) return toast.error("Enter valid fee and COD amounts");
    setSaving(true);
    try {
      const { data, error } = await (supabase.from("delivery_shipments" as any) as any).insert({
        order_id: orderId, courier_id: courierId === "none" ? null : courierId,
        origin_warehouse_id: originWarehouseId === "none" ? null : originWarehouseId,
        destination_warehouse_id: destinationWarehouseId === "none" ? null : destinationWarehouseId,
        destination_branch_id: destinationWarehouseId === "none" ? null : (warehouses.find((w: Row) => w.id === destinationWarehouseId)?.branch_id ?? null),
        tracking_number: tracking.trim() || null, recipient_name: recipient.trim(), recipient_phone: phone.trim(),
        address_line: address.trim(), city: city.trim() || null, region: region.trim() || null,
        shipping_fee: shippingFee, cod_amount: codAmount, cod_status: codAmount > 0 ? "pending" : "not_required",
        delivery_instructions: instructions.trim() || null, status: "pending",
      }).select("id").single();
      if (error) throw error;
      await (supabase.from("delivery_status_events" as any) as any).insert({ shipment_id: data.id, new_status: "pending", note: "Shipment created" });
      toast.success(`Shipment created for order #${order?.order_no ?? ""}`);
      setShipmentOpen(false); await refresh();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not create shipment"); }
    finally { setSaving(false); }
  };
  const saveCourier = async () => {
    if (!courierName.trim()) return toast.error("Courier name is required");
    setSaving(true);
    const { error } = await (supabase.from("delivery_couriers" as any) as any).insert({ name: courierName.trim(), phone: courierPhone.trim() || null, service_area: courierArea.trim() || null });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success("Courier added"); setCourierOpen(false); setCourierName(""); setCourierPhone(""); setCourierArea(""); await refresh();
  };
  const updateStatus = async (shipment: Row, next: string) => {
    const { error } = await (supabase.rpc as any)("transition_delivery_shipment", {
      p_shipment_id: shipment.id, p_new_status: next, p_note: eventNote.trim() || null,
    });
    if (error) return toast.error(error.message);
    setEventNote(""); toast.success("Delivery status updated"); await refresh();
    if (selected?.id === shipment.id) setSelected({ ...shipment, status: next });
  };
  const recordCod = async (shipment: Row) => {
    const amount = Number(shipment.cod_amount ?? 0);
    if (amount <= 0) return;
    const { error } = await (supabase.rpc as any)("record_delivery_cod_collection", {
      p_shipment_id: shipment.id, p_amount: amount,
      p_payment_reference: null, p_note: "COD collected on delivery",
    });
    if (error) return toast.error(error.message);
    toast.success("COD collection recorded"); await refresh();
  };
  const stats = {
    total: shipments.length,
    active: shipments.filter((s: Row) => !["delivered", "returned", "cancelled"].includes(s.status)).length,
    delivered: shipments.filter((s: Row) => s.status === "delivered").length,
    cod: codRows.filter((c: Row) => ["pending", "collected", "remitted"].includes(c.status)).reduce((sum: number, c: Row) => sum + Number(c.amount), 0),
  };
  if (rolesLoading) return <div className="p-8 text-center text-muted-foreground">Checking access…</div>;
  if (!allowed) return <div className="p-8 text-center text-destructive">Admin or staff permission required.</div>;

  return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><p className="text-sm text-muted-foreground">Manage parcels, couriers, delivery progress and cash on delivery.</p></div>
      <div className="flex gap-2"><Button variant="outline" onClick={() => setCourierOpen(true)}><Users className="mr-2 h-4 w-4" />Add courier</Button><Button onClick={() => openShipment()}><Plus className="mr-2 h-4 w-4" />Create shipment</Button></div>
    </div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">All shipments</p><p className="text-2xl font-semibold">{stats.total}</p></CardContent></Card>
      <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">In progress</p><p className="text-2xl font-semibold">{stats.active}</p></CardContent></Card>
      <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Delivered</p><p className="text-2xl font-semibold">{stats.delivered}</p></CardContent></Card>
      <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">COD awaiting reconciliation</p><p className="text-2xl font-semibold">{formatKS(stats.cod)}</p></CardContent></Card>
    </div>
    <Tabs defaultValue="shipments" className="space-y-4">
      <TabsList className="flex h-auto flex-wrap"><TabsTrigger value="shipments"><PackageCheck className="mr-2 h-4 w-4" />Shipments</TabsTrigger><TabsTrigger value="couriers"><Truck className="mr-2 h-4 w-4" />Couriers</TabsTrigger><TabsTrigger value="cod"><Wallet className="mr-2 h-4 w-4" />COD ledger</TabsTrigger></TabsList>
      <TabsContent value="shipments" className="space-y-3">
        <div className="flex flex-wrap gap-2"><div className="relative min-w-52 flex-1"><Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" /><Input className="pl-9" placeholder="Search order, tracking, recipient…" value={search} onChange={e => setSearch(e.target.value)} /></div><Button type="button" variant="outline" onClick={() => setScannerOpen(true)}><ScanLine className="mr-2 h-4 w-4" />Scan Waybill</Button><Select value={statusFilter} onValueChange={setStatusFilter}><SelectTrigger className="w-48"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All statuses</SelectItem>{statuses.map(s => <SelectItem key={s} value={s}>{statusLabel[s]}</SelectItem>)}</SelectContent></Select><Button variant="outline" size="icon" onClick={() => void refresh()}><RefreshCw className="h-4 w-4" /></Button></div>
        <Card><CardContent className="overflow-x-auto p-0"><table className="w-full min-w-[1050px] text-sm"><thead className="bg-muted/40 text-left text-xs uppercase text-muted-foreground"><tr><th className="px-4 py-3">Order / Recipient</th><th>Tracking</th><th>Courier</th><th>Destination</th><th>Warehouse route</th><th>Fee / COD</th><th>Status</th><th>Updated</th><th className="px-4">Action</th></tr></thead><tbody>
          {isLoading && <tr><td colSpan={9} className="p-8 text-center">Loading shipments…</td></tr>}
          {error && <tr><td colSpan={8} className="p-8 text-center text-destructive">{(error as Error).message}</td></tr>}
          {!isLoading && filtered.length === 0 && <tr><td colSpan={8} className="p-8 text-center text-muted-foreground">No shipments yet. Create one from an order.</td></tr>}
          {filtered.map((s: Row) => <tr key={s.id} className="border-t align-top"><td className="px-4 py-3"><p className="font-medium">#{s.order?.order_no ?? "—"}</p><p>{s.recipient_name}</p><p className="text-xs text-muted-foreground">{s.recipient_phone}</p></td><td className="py-3">{s.tracking_number ?? "—"}</td><td className="py-3">{s.courier?.name ?? "Unassigned"}</td><td className="py-3">{[s.address_line,s.city,s.region].filter(Boolean).join(", ")}</td><td className="py-3 text-xs">{s.origin?.name ?? "—"} → {s.destination_warehouse?.name ?? s.destination_branch?.name ?? "—"}</td><td className="py-3"><p>{formatKS(s.shipping_fee)}</p><p className="text-xs text-muted-foreground">COD {formatKS(s.cod_amount)}</p></td><td className="py-3"><Badge variant="outline" className={badgeClass[s.status] ?? ""}>{statusLabel[s.status] ?? s.status}</Badge></td><td className="py-3 text-xs text-muted-foreground">{formatDateTime(s.updated_at)}</td><td className="px-4 py-3"><div className="flex flex-wrap gap-1"><Button size="sm" variant="outline" onClick={() => { setSelected(s); setEventNote(""); }}>Details</Button>{!["delivered","returned","cancelled"].includes(s.status) && <Select value="" onValueChange={v => void updateStatus(s,v)}><SelectTrigger className="h-8 w-32"><SelectValue placeholder="Update" /></SelectTrigger><SelectContent>{(nextStatuses[s.status] ?? []).map(v => <SelectItem key={v} value={v}>{statusLabel[v]}</SelectItem>)}</SelectContent></Select>}</div></td></tr>)}
        </tbody></table></CardContent></Card>
      </TabsContent>
      <TabsContent value="couriers"><Card><CardContent className="overflow-x-auto p-0"><table className="w-full text-sm"><thead className="bg-muted/40 text-left text-xs uppercase text-muted-foreground"><tr><th className="px-4 py-3">Courier</th><th>Phone</th><th>Service area</th><th>Status</th></tr></thead><tbody>{couriers.map((c: Row) => <tr key={c.id} className="border-t"><td className="px-4 py-3 font-medium">{c.name}</td><td>{c.phone ?? "—"}</td><td>{c.service_area ?? "—"}</td><td><Badge variant="outline">{c.is_active ? "Active" : "Inactive"}</Badge></td></tr>)}{!couriers.length && <tr><td colSpan={4} className="p-8 text-center text-muted-foreground">No couriers added</td></tr>}</tbody></table></CardContent></Card></TabsContent>
      <TabsContent value="cod"><Card><CardContent className="overflow-x-auto p-0"><table className="w-full text-sm"><thead className="bg-muted/40 text-left text-xs uppercase text-muted-foreground"><tr><th className="px-4 py-3">Order / Tracking</th><th>Amount</th><th>Status</th><th>Recorded</th></tr></thead><tbody>{codRows.map((c: Row) => <tr key={c.id} className="border-t"><td className="px-4 py-3">#{c.shipment?.order?.order_no ?? "—"}<p className="text-xs text-muted-foreground">{c.shipment?.tracking_number ?? "No tracking"}</p></td><td>{formatKS(c.amount)}</td><td><Badge variant="outline">{c.status}</Badge></td><td>{formatDateTime(c.created_at)}</td></tr>)}{!codRows.length && <tr><td colSpan={4} className="p-8 text-center text-muted-foreground">No COD records</td></tr>}</tbody></table></CardContent></Card></TabsContent>
    </Tabs>
    <Dialog open={shipmentOpen} onOpenChange={setShipmentOpen}><DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"><DialogHeader><DialogTitle>Create delivery shipment</DialogTitle></DialogHeader><div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1"><Label>Order</Label><Select value={orderId} onValueChange={v => { const o=orders.find((x:Row)=>x.id===v); setOrderId(v); setRecipient(o?.customer_name??""); setPhone(o?.customer_phone??""); setAddress(o?.customer?.address??""); setCity(o?.customer?.city??""); setRegion(o?.customer?.region??""); setCod(o?.payment_status==="paid"?"0":String(o?.balance_amount??o?.total??0)); }}><SelectTrigger><SelectValue placeholder="Select order" /></SelectTrigger><SelectContent>{orders.map((o:Row)=><SelectItem key={o.id} value={o.id}>#{o.order_no} · {o.customer_name ?? "Customer"}</SelectItem>)}</SelectContent></Select></div>
      <div className="space-y-1"><Label>Courier</Label><Select value={courierId} onValueChange={setCourierId}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">Unassigned</SelectItem>{couriers.filter((c:Row)=>c.is_active).map((c:Row)=><SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent></Select></div>
      <div className="space-y-1"><Label>Origin warehouse (optional)</Label><Select value={originWarehouseId} onValueChange={setOriginWarehouseId}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">Not assigned</SelectItem>{warehouses.map((w:Row)=><SelectItem key={w.id} value={w.id}>{w.branch?.name ?? "Branch"} · {w.name}</SelectItem>)}</SelectContent></Select></div>
      <div className="space-y-1"><Label>Destination warehouse (optional)</Label><Select value={destinationWarehouseId} onValueChange={setDestinationWarehouseId}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">Not assigned</SelectItem>{warehouses.map((w:Row)=><SelectItem key={w.id} value={w.id}>{w.branch?.name ?? "Branch"} · {w.name}</SelectItem>)}</SelectContent></Select></div>
      <div className="space-y-1"><Label>Recipient</Label><Input value={recipient} onChange={e=>setRecipient(e.target.value)} /></div><div className="space-y-1"><Label>Phone</Label><Input value={phone} onChange={e=>setPhone(e.target.value)} /></div>
      <div className="space-y-1 sm:col-span-2"><Label>Address</Label><Textarea value={address} onChange={e=>setAddress(e.target.value)} /></div>
      <div className="space-y-1"><Label>City / Township</Label><Input value={city} onChange={e=>setCity(e.target.value)} /></div><div className="space-y-1"><Label>Region / State</Label><Input value={region} onChange={e=>setRegion(e.target.value)} /></div>
      <div className="space-y-1"><Label>Tracking number (optional)</Label><Input value={tracking} onChange={e=>setTracking(e.target.value)} /></div><div className="space-y-1"><Label>Shipping fee</Label><Input type="number" min="0" value={fee} onChange={e=>setFee(e.target.value)} /></div>
      <div className="space-y-1"><Label>COD amount</Label><Input type="number" min="0" value={cod} onChange={e=>setCod(e.target.value)} /></div><div className="space-y-1 sm:col-span-2"><Label>Delivery instructions</Label><Textarea value={instructions} onChange={e=>setInstructions(e.target.value)} /></div>
    </div><DialogFooter><Button variant="outline" onClick={()=>setShipmentOpen(false)}>Cancel</Button><Button disabled={saving} onClick={()=>void createShipment()}>{saving?"Saving…":"Create shipment"}</Button></DialogFooter></DialogContent></Dialog>
    <Dialog open={courierOpen} onOpenChange={setCourierOpen}><DialogContent><DialogHeader><DialogTitle>Add courier</DialogTitle></DialogHeader><div className="space-y-3"><div className="space-y-1"><Label>Name</Label><Input value={courierName} onChange={e=>setCourierName(e.target.value)} /></div><div className="space-y-1"><Label>Phone</Label><Input value={courierPhone} onChange={e=>setCourierPhone(e.target.value)} /></div><div className="space-y-1"><Label>Service area</Label><Input value={courierArea} onChange={e=>setCourierArea(e.target.value)} /></div></div><DialogFooter><Button variant="outline" onClick={()=>setCourierOpen(false)}>Cancel</Button><Button disabled={saving} onClick={()=>void saveCourier()}>Save courier</Button></DialogFooter></DialogContent></Dialog>
    <Dialog open={!!selected} onOpenChange={v=>!v&&setSelected(null)}><DialogContent className="max-h-[85vh] overflow-y-auto"><DialogHeader><DialogTitle>Shipment details · #{selected?.order?.order_no ?? "—"}</DialogTitle></DialogHeader>{selected && <div className="space-y-4"><div className="grid grid-cols-2 gap-3 text-sm"><div><p className="text-muted-foreground">Recipient</p><p className="font-medium">{selected.recipient_name}</p></div><div><p className="text-muted-foreground">Phone</p><p>{selected.recipient_phone}</p></div><div className="col-span-2"><p className="text-muted-foreground">Address</p><p>{[selected.address_line,selected.city,selected.region].filter(Boolean).join(", ")}</p></div><div><p className="text-muted-foreground">Tracking</p><p>{selected.tracking_number ?? "—"}</p></div><div><p className="text-muted-foreground">Status</p><Badge>{statusLabel[selected.status] ?? selected.status}</Badge></div></div><div className="space-y-2"><Label>Update note</Label><Textarea value={eventNote} onChange={e=>setEventNote(e.target.value)} placeholder="Optional status update note" /><div className="flex flex-wrap gap-2">{(nextStatuses[selected.status] ?? []).map(s=><Button key={s} size="sm" variant="outline" onClick={()=>void updateStatus(selected,s)}>{statusLabel[s]}</Button>)}</div></div>{Number(selected.cod_amount)>0 && selected.cod_status==="pending" && <Button variant="outline" onClick={()=>void recordCod(selected)}><Wallet className="mr-2 h-4 w-4" />Record COD collected · {formatKS(selected.cod_amount)}</Button>}<div><h3 className="mb-2 text-sm font-semibold">Status timeline</h3>{events.map((ev:Row)=><div key={ev.id} className="border-l-2 border-primary/30 py-1 pl-3 text-sm"><p className="font-medium">{statusLabel[ev.new_status] ?? ev.new_status}</p>{ev.note && <p className="text-muted-foreground">{ev.note}</p>}<p className="text-xs text-muted-foreground">{formatDateTime(ev.created_at)}</p></div>)}{!events.length&&<p className="text-sm text-muted-foreground">No timeline events yet.</p>}</div></div>}</DialogContent></Dialog>
    <BarcodeScanner open={scannerOpen} onOpenChange={setScannerOpen} onDetected={handleWaybillScan} formats={["qr_code", "code_128", "code_39", "ean_13", "ean_8", "upc_a", "upc_e"]} />
  </div>;
}
