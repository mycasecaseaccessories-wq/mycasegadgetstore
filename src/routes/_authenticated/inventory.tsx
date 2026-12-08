import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Boxes,
  History,
  Package,
  Search,
  Warehouse,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { formatKS } from "@/lib/format";
import { StorageImage } from "@/components/StorageImage";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/inventory")({ component: InventoryPage });

type Product = {
  id: string;
  name: string;
  image_url: string | null;
  price: number;
  stock_in: number;
  sold_qty: number;
  reserved_qty: number;
  low_stock_threshold: number;
  category: string | null;
  status: string;
};

type Variant = {
  id: string;
  product_id: string;
  name: string;
  size: string | null;
  color: string | null;
  image_url: string | null;
  price: number;
  stock_in: number;
  sold_qty: number;
  reserved_qty: number;
  status: string;
};

type InventoryRow = {
  id: string;
  type: "product" | "variant";
  productId: string;
  name: string;
  detail: string;
  imageUrl: string | null;
  category: string;
  price: number;
  stockIn: number;
  sold: number;
  reserved: number;
  available: number;
  threshold: number;
  state: "ok" | "low" | "out";
};

type AdjustmentTarget = Pick<
  InventoryRow,
  "id" | "type" | "name" | "detail" | "stockIn" | "sold" | "reserved" | "available"
>;

function InventoryPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "low" | "out" | "reserved">("all");
  const [adjustTarget, setAdjustTarget] = useState<AdjustmentTarget | null>(null);
  const [adjustType, setAdjustType] = useState<"in" | "out">("in");
  const [quantity, setQuantity] = useState("1");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const { data: products = [], isLoading: productsLoading, error: productsError } = useQuery({
    queryKey: ["inventory-products"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("products")
        .select("id, name, image_url, price, stock_in, sold_qty, reserved_qty, low_stock_threshold, category, status")
        .order("name");
      if (error) throw error;
      return data as Product[];
    },
  });

  const { data: variants = [], isLoading: variantsLoading, error: variantsError } = useQuery({
    queryKey: ["inventory-variants"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("product_variants")
        .select("id, product_id, name, size, color, image_url, price, stock_in, sold_qty, reserved_qty, status")
        .order("name");
      if (error) throw error;
      return data as Variant[];
    },
  });

  const { data: history = [], isLoading: historyLoading, error: historyError } = useQuery({
    queryKey: ["inventory-history"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("activity_logs")
        .select("id, action, entity_id, summary, metadata, user_name, created_at")
        .eq("entity_type", "inventory")
        .order("created_at", { ascending: false })
        .limit(30);
      if (error) throw error;
      return data ?? [];
    },
  });

  const rows = useMemo<InventoryRow[]>(() => {
    const productById = new Map(products.map((product) => [product.id, product]));
    const toRow = (
      source: Product | Variant,
      type: "product" | "variant",
      product: Product,
    ): InventoryRow => {
      const stockIn = Math.max(0, Number(source.stock_in ?? 0));
      const sold = Math.max(0, Number(source.sold_qty ?? 0));
      const reserved = Math.max(0, Number(source.reserved_qty ?? 0));
      const onHand = stockIn - sold;
      const available = onHand - reserved;
      const threshold = Math.max(0, Number(product.low_stock_threshold ?? 5));
      const state = available <= 0 ? "out" : available <= threshold ? "low" : "ok";
      const detail = type === "variant"
        ? [((source as Variant).size ?? ""), ((source as Variant).color ?? "")].filter(Boolean).join(" · ") || (source as Variant).name
        : "Main product stock";
      return {
        id: source.id,
        type,
        productId: product.id,
        name: product.name,
        detail,
        imageUrl: source.image_url ?? product.image_url,
        category: product.category ?? "Uncategorised",
        price: Number(source.price ?? product.price ?? 0),
        stockIn,
        sold,
        reserved,
        available,
        threshold,
        state,
      };
    };

    const productRows = products.map((product) => toRow(product, "product", product));
    const variantRows = variants.flatMap((variant) => {
      const product = productById.get(variant.product_id);
      return product ? [toRow(variant, "variant", product)] : [];
    });
    return [...productRows, ...variantRows];
  }, [products, variants]);

  const filtered = rows.filter((row) => {
    if (filter === "low" && row.state !== "low") return false;
    if (filter === "out" && row.state !== "out") return false;
    if (filter === "reserved" && row.reserved <= 0) return false;
    const haystack = [row.name, row.detail, row.category, row.type].join(" ").toLowerCase();
    return !search || haystack.includes(search.toLowerCase());
  });

  const stats = useMemo(() => ({
    productCount: products.length,
    available: rows.reduce((sum, row) => sum + Math.max(0, row.available), 0),
    reserved: rows.reduce((sum, row) => sum + row.reserved, 0),
    low: rows.filter((row) => row.state === "low").length,
    out: rows.filter((row) => row.state === "out").length,
    stockValue: rows.reduce((sum, row) => sum + Math.max(0, row.stockIn - row.sold) * row.price, 0),
  }), [products.length, rows]);

  const openAdjustment = (row: InventoryRow, type: "in" | "out") => {
    setAdjustTarget(row);
    setAdjustType(type);
    setQuantity("1");
    setReason("");
  };

  const saveAdjustment = async () => {
    if (!adjustTarget) return;
    const qty = Number(quantity);
    if (!Number.isSafeInteger(qty) || qty <= 0) {
      toast.error("Enter a positive whole-number quantity.");
      return;
    }
    if (!reason.trim()) {
      toast.error("Please enter a reason for this stock adjustment.");
      return;
    }

    const delta = adjustType === "in" ? qty : -qty;
    const nextStock = adjustTarget.stockIn + delta;
    const committed = adjustTarget.sold + adjustTarget.reserved;
    if (nextStock < committed) {
      toast.error(`Cannot reduce stock below sold + reserved quantity (${committed}).`);
      return;
    }

    setSaving(true);
    try {
      let result: { id: string; stock_in: number } | null = null;
      if (adjustTarget.type === "product") {
        const { data, error } = await supabase
          .from("products")
          .update({ stock_in: nextStock })
          .eq("id", adjustTarget.id)
          .eq("stock_in", adjustTarget.stockIn)
          .select("id, stock_in")
          .maybeSingle();
        if (error) throw error;
        result = data;
      } else {
        const { data, error } = await (supabase.from("product_variants") as any)
          .update({ stock_in: nextStock })
          .eq("id", adjustTarget.id)
          .eq("stock_in", adjustTarget.stockIn)
          .select("id, stock_in")
          .maybeSingle();
        if (error) throw error;
        result = data;
      }

      if (!result) {
        throw new Error("Stock changed elsewhere. Refresh the inventory and try again.");
      }

      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      const user = authData.user;
      if (!user) throw new Error("Your session expired. Sign in again to record the adjustment.");

      const { error: logError } = await supabase.from("activity_logs").insert({
        user_id: user.id,
        user_name: typeof user.user_metadata?.full_name === "string" ? user.user_metadata.full_name : user.email ?? null,
        action: "inventory.adjust",
        entity_type: "inventory",
        entity_id: adjustTarget.id,
        summary: `${adjustType === "in" ? "Stock in" : "Stock out"} · ${adjustTarget.name} · ${qty} units`,
        metadata: {
          source: "manual_adjustment",
          target_type: adjustTarget.type,
          product_id: adjustTarget.type === "product" ? adjustTarget.id : adjustTarget.productId,
          variant_id: adjustTarget.type === "variant" ? adjustTarget.id : null,
          product_name: adjustTarget.name,
          variant_detail: adjustTarget.detail,
          direction: adjustType,
          quantity: qty,
          delta,
          stock_before: adjustTarget.stockIn,
          stock_after: nextStock,
          reason: reason.trim(),
        } as any,
      });
      if (logError) {
        toast.warning("Stock updated, but the audit log could not be saved. Please report this to an administrator.");
      } else {
        toast.success("Stock updated and adjustment recorded.");
      }

      await Promise.all([
        qc.invalidateQueries({ queryKey: ["inventory-products"] }),
        qc.invalidateQueries({ queryKey: ["inventory-variants"] }),
        qc.invalidateQueries({ queryKey: ["inventory-history"] }),
        qc.invalidateQueries({ queryKey: ["products"] }),
        qc.invalidateQueries({ queryKey: ["variants"] }),
      ]);
      setAdjustTarget(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update stock.");
    } finally {
      setSaving(false);
    }
  };

  const loading = productsLoading || variantsLoading;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <Stat label="Products" value={String(stats.productCount)} icon={<Package className="h-4 w-4" />} />
        <Stat label="Available" value={String(stats.available)} icon={<Boxes className="h-4 w-4" />} />
        <Stat label="Reserved" value={String(stats.reserved)} icon={<Warehouse className="h-4 w-4" />} />
        <Stat label="Low stock" value={String(stats.low)} accent="text-amber-600" icon={<AlertTriangle className="h-4 w-4" />} />
        <Stat label="Out of stock" value={String(stats.out)} accent="text-red-600" />
        <Stat label="Stock value" value={formatKS(stats.stockValue)} />
      </div>

      {(productsError || variantsError) && (
        <Card><CardContent className="space-y-1 p-4 text-sm text-destructive">
          {productsError && <p>Could not load products: {productsError.message}</p>}
          {variantsError && <p>Could not load variants: {variantsError.message}</p>}
        </CardContent></Card>
      )}

      <Card>
        <CardContent className="flex flex-wrap items-center gap-2 p-4">
          <div className="relative min-w-[200px] max-w-sm flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Search product, variant or category…" value={search} onChange={(event) => setSearch(event.target.value)} className="pl-9" />
          </div>
          <Select value={filter} onValueChange={(value) => setFilter(value as typeof filter)}>
            <SelectTrigger className="w-[160px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All stock</SelectItem>
              <SelectItem value="low">Low stock ({stats.low})</SelectItem>
              <SelectItem value="out">Out of stock ({stats.out})</SelectItem>
              <SelectItem value="reserved">Has reservations</SelectItem>
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Stock by product and variant</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[980px] text-sm">
            <thead className="bg-muted/40 text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Product / Variant</th>
                <th>Type</th>
                <th>On hand</th>
                <th>Sold</th>
                <th>Reserved</th>
                <th>Available</th>
                <th>Low threshold</th>
                <th>State</th>
                <th className="pr-4 text-right">Adjustment</th>
              </tr>
            </thead>
            <tbody>
              {!loading && filtered.length === 0 && (
                <tr><td colSpan={9} className="px-4 py-8 text-center text-muted-foreground">No inventory records found.</td></tr>
              )}
              {filtered.map((row) => (
                <tr key={`${row.type}:${row.id}`} className="border-t">
                  <td className="px-4 py-2">
                    <div className="flex items-center gap-3">
                      <StorageImage src={row.imageUrl} alt="" className="h-10 w-10 rounded object-cover" fallback={<div className="h-10 w-10 rounded bg-muted" />} />
                      <div className="min-w-0">
                        <p className="font-medium">{row.name}</p>
                        <p className="text-xs text-muted-foreground">{row.detail}</p>
                      </div>
                    </div>
                  </td>
                  <td><Badge variant="outline">{row.type === "variant" ? "Variant" : "Product"}</Badge></td>
                  <td>{Math.max(0, row.stockIn - row.sold)}</td>
                  <td>{row.sold}</td>
                  <td>{row.reserved}</td>
                  <td className="font-semibold">{row.available}</td>
                  <td className="text-muted-foreground">{row.threshold}</td>
                  <td>
                    {row.state === "ok" && <Badge variant="outline" className="bg-green-500/10 text-green-600">OK</Badge>}
                    {row.state === "low" && <Badge variant="outline" className="bg-amber-500/10 text-amber-600">Low</Badge>}
                    {row.state === "out" && <Badge variant="outline" className="bg-red-500/10 text-red-600">Out</Badge>}
                  </td>
                  <td className="px-4 text-right">
                    <Button size="sm" variant="outline" onClick={() => openAdjustment(row, "in")}><ArrowDownToLine className="mr-1 h-3.5 w-3.5" />In</Button>
                    <Button size="sm" variant="outline" className="ml-1" onClick={() => openAdjustment(row, "out")}><ArrowUpFromLine className="mr-1 h-3.5 w-3.5" />Out</Button>
                  </td>
                </tr>
              ))}
              {loading && <tr><td colSpan={9} className="px-4 py-8 text-center text-muted-foreground">Loading inventory…</td></tr>}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><History className="h-4 w-4" />Stock adjustment & receipt history</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {historyError && <p className="text-sm text-destructive">Could not load stock history: {historyError.message}</p>}
          {!historyLoading && history.length === 0 && !historyError && <p className="text-sm text-muted-foreground">No stock movement history yet.</p>}
          {history.map((entry: any) => {
            const metadata = (entry.metadata ?? {}) as Record<string, any>;
            const before = metadata.stock_before;
            const after = metadata.stock_after;
            return (
              <div key={entry.id} className="flex flex-wrap items-start justify-between gap-3 border-b pb-3 last:border-0 last:pb-0">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{entry.summary ?? entry.action}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {metadata.source === "purchase_receipt" ? "Purchase receipt" : "Manual adjustment"}
                    {metadata.reason ? ` · ${metadata.reason}` : ""}
                    {entry.user_name ? ` · ${entry.user_name}` : ""}
                  </p>
                  {before !== undefined && after !== undefined && <p className="mt-1 text-xs text-muted-foreground">Stock: {before} → {after}</p>}
                </div>
                <div className="text-right text-xs text-muted-foreground">
                  {new Date(entry.created_at).toLocaleString()}
                  {metadata.quantity !== undefined && <p className="mt-1 font-semibold text-foreground">{metadata.quantity} units</p>}
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Dialog open={!!adjustTarget} onOpenChange={(open) => { if (!open && !saving) setAdjustTarget(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{adjustType === "in" ? "Stock In" : "Stock Out"}</DialogTitle></DialogHeader>
          {adjustTarget && (
            <div className="space-y-4">
              <div className="rounded-lg bg-muted/50 p-3">
                <p className="font-medium">{adjustTarget.name}</p>
                <p className="text-xs text-muted-foreground">{adjustTarget.detail} · {adjustTarget.type}</p>
                <p className="mt-2 text-sm">On hand: {Math.max(0, adjustTarget.stockIn - adjustTarget.sold)} · Reserved: {adjustTarget.reserved} · Available: {adjustTarget.available}</p>
              </div>
              <div className="space-y-1.5">
                <Label>Quantity</Label>
                <Input type="number" min="1" step="1" value={quantity} onChange={(event) => setQuantity(event.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Reason / Note</Label>
                <Textarea value={reason} onChange={(event) => setReason(event.target.value)} placeholder="e.g. Physical count correction, damaged item, opening balance…" />
              </div>
              {adjustType === "out" && <p className="text-xs text-muted-foreground">Stock out cannot reduce on-hand stock below sold plus reserved quantities.</p>}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setAdjustTarget(null)} disabled={saving}>Cancel</Button>
            <Button onClick={saveAdjustment} disabled={saving || !adjustTarget}>{saving ? "Saving…" : "Confirm adjustment"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Stat({ label, value, icon, accent }: { label: string; value: string; icon?: React.ReactNode; accent?: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-center gap-2 text-muted-foreground">{icon}<span className="text-xs">{label}</span></div>
        <p className={`mt-1 text-lg font-semibold ${accent ?? ""}`}>{value}</p>
      </CardContent>
    </Card>
  );
}
