import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { PackageCheck, Search, Truck, AlertTriangle, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { formatKS } from "@/lib/format";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/preorders")({ component: PreordersPage });
type Row = any;

function PreordersPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [shipmentItem, setShipmentItem] = useState<Row | null>(null);
  const [shortageItem, setShortageItem] = useState<Row | null>(null);
  const [carrier, setCarrier] = useState("");
  const [tracking, setTracking] = useState("");
  const [address, setAddress] = useState("");
  const [recipient, setRecipient] = useState("");
  const [phone, setPhone] = useState("");
  const [shippingFee, setShippingFee] = useState("0");
  const [shortageQty, setShortageQty] = useState("1");
  const [shortageType, setShortageType] = useState("refund");
  const [alternative, setAlternative] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const { data: rows = [], isLoading, error } = useQuery({
    queryKey: ["preorder-management"],
    queryFn: async () => {
      const { data, error } = await (supabase.from("order_items" as any) as any)
        .select("*, order:orders(id, order_no, customer_name, customer_phone, user_id, status), fulfillment:preorder_fulfillments(*)")
        .eq("fulfillment_type", "PREORDER")
        .order("id", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Row[];
    },
  });

  const filtered = useMemo(() => rows.filter((r: Row) =>
    [r.order?.order_no, r.order?.customer_name, r.order?.customer_phone, r.product_name]
      .filter(Boolean).join(" ").toLowerCase().includes(search.toLowerCase())
  ), [rows, search]);

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ["preorder-management"] });
    await qc.invalidateQueries({ queryKey: ["orders"] });
  };

  const updateStatus = async (row: Row, status: string) => {
    const current = row.fulfillment?.[0] ?? row.fulfillment ?? null;
    if (current?.id) {
      const { error } = await (supabase.from("preorder_fulfillments" as any) as any)
        .update({ status, updated_at: new Date().toISOString() }).eq("id", current.id);
      if (error) return toast.error(error.message);
    } else {
      const { error } = await (supabase.from("preorder_fulfillments" as any) as any)
        .insert({ order_item_id: row.id, status });
      if (error) return toast.error(error.message);
    }
    toast.success("Fulfillment status updated");
    await refresh();
  };

  const saveShipment = async () => {
    if (!shipmentItem) return;
    setSaving(true);
    try {
      const current = shipmentItem.fulfillment?.[0] ?? shipmentItem.fulfillment ?? null;
      const payload = {
        recipient_name: recipient.trim() || shipmentItem.order?.customer_name || null,
        recipient_phone: phone.trim() || shipmentItem.order?.customer_phone || null,
        shipping_address: address.trim() || null,
        shipping_provider: carrier.trim() || null,
        tracking_number: tracking.trim() || null,
        shipping_fee: Math.max(0, Number(shippingFee) || 0),
        status: "shipped",
        shipped_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      const result = current?.id
        ? await (supabase.from("preorder_fulfillments" as any) as any).update(payload).eq("id", current.id)
        : await (supabase.from("preorder_fulfillments" as any) as any).insert({ ...payload, order_item_id: shipmentItem.id });
      if (result.error) throw result.error;
      toast.success("Individual shipment saved");
      setShipmentItem(null);
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save shipment");
    } finally {
      setSaving(false);
    }
  };

  const saveShortage = async () => {
    if (!shortageItem) return;
    const qty = Number(shortageQty);
    if (!Number.isInteger(qty) || qty < 1 || qty > Number(shortageItem.quantity)) {
      return toast.error("Enter a valid shortage quantity");
    }
    if (shortageType === "alternative" && !alternative.trim()) {
      return toast.error("Enter the alternative product name");
    }
    setSaving(true);
    const { error } = await (supabase.from("preorder_shortage_resolutions" as any) as any).insert({
      order_item_id: shortageItem.id,
      shortage_quantity: qty,
      resolution_type: shortageType,
      status: shortageType === "refund" ? "refund_pending" : "alternative_offered",
      alternative_product_name: shortageType === "alternative" ? alternative.trim() : null,
      admin_note: note.trim() || null,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success("Supplier shortage case recorded");
    setShortageItem(null);
    setAlternative("");
    setNote("");
    await refresh();
  };

  const counts = {
    total: rows.length,
    shipped: rows.filter((r: Row) => ["shipped", "delivered"].includes((r.fulfillment?.[0] ?? r.fulfillment)?.status)).length,
    waiting: rows.filter((r: Row) => !((r.fulfillment?.[0] ?? r.fulfillment)?.status === "delivered")).length,
  };

  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm text-muted-foreground">Manage preorder items independently — payment, supplier shortage and shipping.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Preorder items</p><p className="text-2xl font-semibold">{counts.total}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Shipped / delivered</p><p className="text-2xl font-semibold">{counts.shipped}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Still in progress</p><p className="text-2xl font-semibold">{counts.waiting}</p></CardContent></Card>
      </div>
      <div className="flex items-center gap-2">
        <div className="relative w-full max-w-sm">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input className="pl-9" placeholder="Search order, customer or product…" value={search} onChange={e => setSearch(e.target.value)} />
        </div>
      </div>
      <Card><CardContent className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-left text-xs uppercase text-muted-foreground"><tr>
            <th className="px-4 py-3">Order / Customer</th><th>Product</th><th>Qty</th><th>Total</th><th>Deposit</th><th>Shipping</th><th className="px-4">Actions</th>
          </tr></thead>
          <tbody>
            {isLoading && <tr><td colSpan={7} className="p-8 text-center text-muted-foreground">Loading preorders…</td></tr>}
            {error && <tr><td colSpan={7} className="p-8 text-center text-destructive">{(error as Error).message}</td></tr>}
            {!isLoading && filtered.length === 0 && <tr><td colSpan={7} className="p-8 text-center text-muted-foreground">No preorder items found</td></tr>}
            {filtered.map((r: Row) => {
              const f = r.fulfillment?.[0] ?? r.fulfillment ?? null;
              return <tr key={r.id} className="border-t align-top">
                <td className="px-4 py-3"><p className="font-medium">#{r.order?.order_no ?? "—"}</p><p>{r.order?.customer_name ?? "Customer"}</p><p className="text-xs text-muted-foreground">{r.order?.customer_phone ?? ""}</p></td>
                <td className="py-3"><p className="font-medium">{r.product_name}</p><p className="text-xs text-muted-foreground">{r.estimated_arrival || "ETA not set"}</p></td>
                <td className="py-3">{r.quantity}</td>
                <td className="py-3">{formatKS(r.line_total)}</td>
                <td className="py-3"><p>{formatKS(r.deposit_paid ?? 0)} / {formatKS(r.deposit_required ?? 0)}</p><Badge variant="outline">{Number(r.deposit_required ?? 0) <= Number(r.deposit_paid ?? 0) ? "Deposit paid" : "Deposit pending"}</Badge></td>
                <td className="py-3"><Badge variant="outline">{f?.status ?? "pending"}</Badge>{f?.tracking_number && <p className="mt-1 text-xs text-muted-foreground">{f.shipping_provider}: {f.tracking_number}</p>}</td>
                <td className="px-4 py-3"><div className="flex flex-wrap gap-1">
                  <Button size="sm" variant="outline" onClick={() => { setShipmentItem(r); setRecipient(r.order?.customer_name ?? ""); setPhone(r.order?.customer_phone ?? ""); setAddress(f?.shipping_address ?? ""); setCarrier(f?.shipping_provider ?? ""); setTracking(f?.tracking_number ?? ""); setShippingFee(String(f?.shipping_fee ?? 0)); }}><Truck className="mr-1 h-3.5 w-3.5" /> Ship</Button>
                  <Select value={f?.status ?? "pending"} onValueChange={v => updateStatus(r, v)}>
                    <SelectTrigger className="h-9 w-32"><SelectValue /></SelectTrigger><SelectContent>
                      {["pending","preparing","shipped","delivered","cancelled","returned"].map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Button size="sm" variant="ghost" onClick={() => { setShortageItem(r); setShortageQty("1"); setShortageType("refund"); }}><AlertTriangle className="mr-1 h-3.5 w-3.5" /> Shortage</Button>
                </div></td>
              </tr>;
            })}
          </tbody>
        </table>
      </CardContent></Card>

      <Dialog open={!!shipmentItem} onOpenChange={v => !v && setShipmentItem(null)}>
        <DialogContent className="max-w-lg"><DialogHeader><DialogTitle>Individual shipment · #{shipmentItem?.order?.order_no}</DialogTitle></DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1"><Label>Recipient</Label><Input value={recipient} onChange={e => setRecipient(e.target.value)} /></div>
            <div className="space-y-1"><Label>Phone</Label><Input value={phone} onChange={e => setPhone(e.target.value)} /></div>
            <div className="space-y-1"><Label>Shipping provider</Label><Input value={carrier} onChange={e => setCarrier(e.target.value)} placeholder="Carrier name" /></div>
            <div className="space-y-1"><Label>Tracking number</Label><Input value={tracking} onChange={e => setTracking(e.target.value)} /></div>
            <div className="space-y-1 sm:col-span-2"><Label>Shipping address</Label><Textarea value={address} onChange={e => setAddress(e.target.value)} /></div>
            <div className="space-y-1"><Label>Shipping fee (Ks)</Label><Input type="number" min="0" value={shippingFee} onChange={e => setShippingFee(e.target.value)} /></div>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setShipmentItem(null)}>Cancel</Button><Button onClick={saveShipment} disabled={saving}><Save className="mr-2 h-4 w-4" />Save shipment</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!shortageItem} onOpenChange={v => !v && setShortageItem(null)}>
        <DialogContent className="max-w-lg"><DialogHeader><DialogTitle>Supplier shortage · {shortageItem?.product_name}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1"><Label>Shortage quantity (ordered: {shortageItem?.quantity})</Label><Input type="number" min="1" max={shortageItem?.quantity} value={shortageQty} onChange={e => setShortageQty(e.target.value)} /></div>
            <div className="space-y-1"><Label>Customer resolution</Label><Select value={shortageType} onValueChange={setShortageType}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="refund">Refund</SelectItem><SelectItem value="alternative">Offer alternative product</SelectItem></SelectContent></Select></div>
            {shortageType === "alternative" && <div className="space-y-1"><Label>Alternative product</Label><Input value={alternative} onChange={e => setAlternative(e.target.value)} placeholder="Product / variant offered" /></div>}
            <div className="space-y-1"><Label>Internal note</Label><Textarea value={note} onChange={e => setNote(e.target.value)} /></div>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setShortageItem(null)}>Cancel</Button><Button onClick={saveShortage} disabled={saving}>Create shortage case</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
