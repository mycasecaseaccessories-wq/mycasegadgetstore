import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useEffect, useMemo, useState } from "react";
import {
  Loader2,
  Plus,
  Trash2,
  PackageCheck,
  ChevronDown,
  ChevronRight,
  Wallet,
  TrendingUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { formatMoney, formatDate } from "@/lib/format";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/purchase-orders")({ component: POPage });

type CargoStatus = "ordered" | "in_transit" | "arrived";
type Item = {
  product_id?: string | null;
  variant_id?: string | null;
  product_name: string;
  variant?: string | null;
  quantity: number | undefined;
  thb_price?: number | null;
  unit_cost_ks?: number | null;
  tracking_code?: string | null;
  cargo_status: CargoStatus;
};

const fmtTHB = (n: number) => `${n.toLocaleString("en-US", { maximumFractionDigits: 2 })} ฿`;

function unitCostKS(it: Item, rate: number, currency: "THB" | "KS"): number {
  if (currency === "KS") return Number(it.unit_cost_ks ?? 0);
  return Number(it.thb_price ?? 0) * rate;
}

function CargoBadge({ s }: { s: string }) {
  const map: Record<string, string> = {
    ordered: "bg-amber-500/15 text-amber-600",
    in_transit: "bg-blue-500/15 text-blue-600",
    arrived: "bg-green-500/15 text-green-600",
  };
  return (
    <Badge variant="outline" className={map[s] ?? ""}>
      {s.replace("_", " ")}
    </Badge>
  );
}

function PayBadge({ s }: { s: string }) {
  const map: Record<string, string> = {
    unpaid: "bg-red-500/15 text-red-600",
    partial: "bg-amber-500/15 text-amber-600",
    paid: "bg-green-500/15 text-green-600",
  };
  return (
    <Badge variant="outline" className={map[s] ?? ""}>
      {s}
    </Badge>
  );
}

function POPage() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [supplierId, setSupplierId] = useState<string>("");
  const [orderedAt, setOrderedAt] = useState(new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState("");
  const [currency, setCurrency] = useState<"THB" | "KS">("THB");
  const [rate, setRate] = useState<number | undefined>(0);
  const [cargoFee, setCargoFee] = useState<number | undefined>(0);
  const [items, setItems] = useState<Item[]>([]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [monthFilter, setMonthFilter] = useState<string>(new Date().toISOString().slice(0, 7));
  const [viewMode, setViewMode] = useState<"month" | "year">("month");
  const [yearFilter, setYearFilter] = useState<string>(String(new Date().getFullYear()));
  const [payDialog, setPayDialog] = useState<{ id: string; total: number; paid: number } | null>(
    null,
  );
  const [payAmount, setPayAmount] = useState<number | undefined>(0);
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));
  const [payNote, setPayNote] = useState("");
  const [saving, setSaving] = useState(false);

  const { data: suppliers = [] } = useQuery({
    queryKey: ["suppliers"],
    queryFn: async () =>
      (await supabase.from("suppliers").select("id, name").order("name")).data ?? [],
  });
  const { data: products = [] } = useQuery({
    queryKey: ["products-min"],
    queryFn: async () =>
      (await supabase.from("products").select("id, name, final_sell_mmk").order("name")).data ?? [],
  });
  const { data: variants = [] } = useQuery({
    queryKey: ["purchase-variants"],
    queryFn: async () => {
      const { data, error } = await (supabase.from("product_variants" as any) as any)
        .select("id, product_id, name, color, size, status, final_sell_mmk, price")
        .eq("status", "ACTIVE")
        .order("name");
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: latestRate } = useQuery({
    queryKey: ["latest-rate"],
    queryFn: async () => {
      const { data } = await supabase
        .from("rates")
        .select("buy_rate, sell_gap")
        .order("date", { ascending: false })
        .limit(1)
        .maybeSingle();
      return data;
    },
  });
  const { data: pos = [] } = useQuery({
    queryKey: ["purchase_orders", viewMode, monthFilter, yearFilter],
    queryFn: async () => {
      let start: string, next: string;
      if (viewMode === "month") {
        start = `${monthFilter}-01`;
        const [y, m] = monthFilter.split("-").map(Number);
        next = new Date(y, m, 1).toISOString().slice(0, 10);
      } else {
        start = `${yearFilter}-01-01`;
        next = `${Number(yearFilter) + 1}-01-01`;
      }
      const { data } = await supabase
        .from("purchase_orders")
        .select("*, items:purchase_order_items(*)")
        .gte("ordered_at", start)
        .lt("ordered_at", next)
        .order("ordered_at", { ascending: false });
      return data ?? [];
    },
  });

  // Cargo arrival timeline (next 14 days of in_transit/ordered with tracking)
  const { data: timeline = [] } = useQuery({
    queryKey: ["cargo-timeline"],
    queryFn: async () => {
      const { data } = await supabase
        .from("purchase_order_items")
        .select(
          "id, product_name, quantity, tracking_code, cargo_status, variant, po:purchase_orders(po_no, supplier_name, ordered_at)",
        )
        .in("cargo_status", ["ordered", "in_transit"])
        .not("tracking_code", "is", null)
        .order("created_at", { ascending: false })
        .limit(20);
      return data ?? [];
    },
  });

  // Supplier debt totals
  const { data: debts = [] } = useQuery({
    queryKey: ["supplier-debts"],
    queryFn: async () => {
      const { data } = await supabase
        .from("purchase_orders")
        .select("supplier_name, total, paid_amount, payment_status")
        .neq("payment_status", "paid");
      const map = new Map<string, number>();
      for (const r of (data ?? []) as any[]) {
        const owed = Math.max(0, Number(r.total ?? 0) - Number(r.paid_amount ?? 0));
        const k = r.supplier_name ?? "—";
        map.set(k, (map.get(k) ?? 0) + owed);
      }
      return Array.from(map.entries())
        .map(([name, owed]) => ({ name, owed }))
        .sort((a, b) => b.owed - a.owed);
    },
  });

  const { data: poPayments = [] } = useQuery({
    queryKey: ["purchase-order-payments", payDialog?.id],
    enabled: !!payDialog,
    queryFn: async () => {
      if (!payDialog) return [];
      const { data, error } = await supabase
        .from("purchase_order_payments")
        .select("id, amount, paid_at, note, created_at")
        .eq("purchase_order_id", payDialog.id)
        .order("paid_at", { ascending: false })
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  useEffect(() => {
    if (open && rate === 0 && latestRate) {
      const r =
        Number((latestRate as any).buy_rate ?? 0) + Number((latestRate as any).sell_gap ?? 0);
      if (r > 0) setRate(r);
    }
  }, [open, latestRate, rate]);

  const totals = useMemo(() => {
    let ks = 0,
      thb = 0;
    for (const it of items) {
      const quantity = Number(it.quantity ?? 0);
      ks += quantity * unitCostKS(it, Number(rate ?? 0), currency);
      thb += quantity * Number(it.thb_price ?? 0);
    }
    return { ks: ks + Number(cargoFee || 0), thb, baseKs: ks };
  }, [items, rate, currency, cargoFee]);

  const monthly = useMemo(() => {
    let ksDirect = 0,
      thbBought = 0,
      thbInKs = 0,
      lines = 0,
      arrived = 0,
      pending = 0,
      owed = 0;
    for (const p of pos as any[]) {
      if (p.currency === "THB") {
        thbBought += Number(p.thb_total ?? 0);
        thbInKs += Number(p.total ?? 0);
      } else {
        ksDirect += Number(p.total ?? 0);
      }
      owed += Math.max(0, Number(p.total ?? 0) - Number(p.paid_amount ?? 0));
      for (const it of p.items ?? []) {
        lines += 1;
        if (it.cargo_status === "arrived") arrived += 1;
        else pending += 1;
      }
    }
    return {
      ksDirect,
      thbBought,
      thbInKs,
      grandKs: ksDirect + thbInKs,
      count: (pos as any[]).length,
      lines,
      arrived,
      pending,
      owed,
    };
  }, [pos]);

  const productMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of products as any[]) m.set(p.id, Number(p.final_sell_mmk ?? 0));
    return m;
  }, [products]);

  const variantSellMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const v of variants as any[]) m.set(v.id, Number(v.final_sell_mmk ?? v.price ?? 0));
    return m;
  }, [variants]);

  const reset = () => {
    setSupplierId("");
    setOrderedAt(new Date().toISOString().slice(0, 10));
    setNote("");
    setItems([]);
    setCurrency("THB");
    setRate(0);
    setCargoFee(0);
  };

  const save = async () => {
    if (items.length === 0) return toast.error("Add at least one item");
    if (currency === "THB" && Number(rate ?? 0) <= 0) return toast.error("Exchange rate required");
    if (items.some((item) => !item.product_name.trim() || !Number.isInteger(item.quantity) || Number(item.quantity) <= 0)) return toast.error("Every item needs a product and whole-number quantity");
    const supplier = suppliers.find((s) => s.id === supplierId);
    setSaving(true);
    try {
      const { data: po, error } = await Promise.race([
        supabase.from("purchase_orders").insert({ supplier_id: supplierId || null, supplier_name: supplier?.name ?? null, ordered_at: orderedAt, note: note.trim() || null, total: totals.ks, thb_total: totals.thb, currency, exchange_rate: currency === "THB" ? rate : null, cargo_fee: cargoFee || 0, status: "pending" } as any).select().single(),
        new Promise<never>((_, reject) => window.setTimeout(() => reject(new Error("Purchase order save timed out. Please try again.")), 15000)),
      ]);
      if (error || !po) throw error ?? new Error("Could not create purchase order");
      const rows = items.map((i) => { const quantity = Number(i.quantity); const uc = unitCostKS(i, Number(rate ?? 0), currency); return { po_id: (po as any).id, product_id: i.product_id || null, variant_id: i.variant_id || null, product_name: i.product_name.trim(), variant: i.variant || null, quantity, unit_cost: uc, line_total: quantity * uc, thb_price: i.thb_price ?? null, tracking_code: i.tracking_code || null, cargo_status: i.cargo_status }; });
      const { error: itErr } = await supabase.from("purchase_order_items").insert(rows as any);
      if (itErr) {
        await supabase.from("purchase_orders").delete().eq("id", (po as any).id);
        throw itErr;
      }
      toast.success("Purchase order created");
      setOpen(false);
      reset();
      await qc.invalidateQueries({ queryKey: ["purchase_orders"] });
      await qc.invalidateQueries({ queryKey: ["cargo-timeline"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save purchase order");
    } finally {
      setSaving(false);
    }
  };

  const receive = async (id: string) => {
    if (!confirm("Mark all items as arrived? Stock will be added automatically.")) return;
    // Trigger handles stock-in per row
    const { error: itemError } = await supabase
      .from("purchase_order_items")
      .update({ cargo_status: "arrived" } as any)
      .eq("po_id", id);
    if (itemError) return toast.error(itemError.message);
    const { error: orderError } = await supabase
      .from("purchase_orders")
      .update({ status: "received", received_at: new Date().toISOString().slice(0, 10) })
      .eq("id", id);
    if (orderError) return toast.error(orderError.message);
    toast.success("Stock updated");
    qc.invalidateQueries({ queryKey: ["purchase_orders"] });
    qc.invalidateQueries({ queryKey: ["cargo-timeline"] });
  };

  const updateLineStatus = async (lineId: string, status: CargoStatus) => {
    const { error } = await supabase
      .from("purchase_order_items")
      .update({ cargo_status: status } as any)
      .eq("id", lineId);
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["purchase_orders"] });
    qc.invalidateQueries({ queryKey: ["cargo-timeline"] });
  };

  const recordPayment = async () => {
    if (!payDialog) return;
    const amount = Number(payAmount);
    const outstanding = Math.max(0, payDialog.total - payDialog.paid);
    if (!Number.isFinite(amount) || amount <= 0) return toast.error("Enter a payment amount greater than zero.");
    if (amount > outstanding) return toast.error("Payment cannot exceed the outstanding supplier balance.");
    if (!payDate) return toast.error("Payment date is required.");

    setSaving(true);
    try {
      const { error } = await supabase.rpc("record_purchase_order_payment", {
        p_purchase_order_id: payDialog.id,
        p_amount: amount,
        p_paid_at: payDate,
        p_note: payNote.trim() || null,
      });
      if (error) throw error;
      toast.success("Supplier payment recorded.");
      setPayDialog(null);
      setPayAmount(0);
      setPayNote("");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["purchase_orders"] }),
        qc.invalidateQueries({ queryKey: ["supplier-debts"] }),
        qc.invalidateQueries({ queryKey: ["purchase-order-payments"] }),
      ]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not record supplier payment.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Manage incoming stock from suppliers</p>
        <div className="flex flex-wrap gap-2">
          <Select value={viewMode} onValueChange={(v) => setViewMode(v as any)}>
            <SelectTrigger className="w-[110px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="month">Month</SelectItem>
              <SelectItem value="year">Year</SelectItem>
            </SelectContent>
          </Select>
          {viewMode === "month" ? (
            <Input
              type="month"
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              className="w-[160px]"
            />
          ) : (
            <Input
              type="number"
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
              className="w-[110px]"
              placeholder="Year"
            />
          )}
          <Button variant="outline" asChild>
            <Link to="/suppliers">Suppliers</Link>
          </Button>
          <Dialog
            open={open}
            onOpenChange={(v) => {
              setOpen(v);
              if (!v) reset();
            }}
          >
            <DialogTrigger asChild>
              <Button>
                <Plus className="mr-2 h-4 w-4" />
                New PO
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>New Purchase Order</DialogTitle>
              </DialogHeader>
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="space-y-1.5 col-span-2">
                    <Label>Supplier</Label>
                    <Select value={supplierId} onValueChange={setSupplierId}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select supplier" />
                      </SelectTrigger>
                      <SelectContent>
                        {suppliers.map((s) => (
                          <SelectItem key={s.id} value={s.id}>
                            {s.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Ordered</Label>
                    <Input
                      type="date"
                      value={orderedAt}
                      onChange={(e) => setOrderedAt(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Currency</Label>
                    <Select value={currency} onValueChange={(v) => setCurrency(v as any)}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="THB">THB (฿)</SelectItem>
                        <SelectItem value="KS">KS</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  {currency === "THB" && (
                    <div className="space-y-1.5">
                      <Label>Rate (1 ฿ = ? KS)</Label>
                      <Input
                        type="number"
                        value={rate ?? ""}
                        onChange={(e) => setRate(e.target.value === "" ? undefined : Number(e.target.value))}
                        placeholder="e.g. 145"
                      />
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <Label>Cargo Fee (KS)</Label>
                    <Input
                      type="number"
                      value={cargoFee ?? ""}
                      onChange={(e) => setCargoFee(e.target.value === "" ? undefined : Number(e.target.value))}
                      placeholder="0"
                    />
                  </div>
                  <div className={`space-y-1.5 ${currency === "KS" ? "col-span-2" : ""}`}>
                    <Label>Note</Label>
                    <Input value={note} onChange={(e) => setNote(e.target.value)} />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label>Items</Label>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        setItems([
                          ...items,
                          { product_name: "", quantity: 1, cargo_status: "ordered" },
                        ])
                      }
                    >
                      + Add
                    </Button>
                  </div>
                  {items.map((it, idx) => {
                    const uc = unitCostKS(it, Number(rate ?? 0), currency);
                    const lineKs = uc * Number(it.quantity ?? 0);
                    return (
                      <div key={idx} className="space-y-2 rounded-md border p-2">
                        <div className="grid grid-cols-12 gap-2">
                          <Select
                            value={it.product_id ?? ""}
                            onValueChange={(v) => {
                              const p = products.find((x) => x.id === v);
                              const next = [...items];
                              next[idx] = {
                                ...it,
                                product_id: v,
                                variant_id: null,
                                variant: null,
                                product_name: p?.name ?? it.product_name,
                              };
                              setItems(next);
                            }}
                          >
                            <SelectTrigger className="col-span-7">
                              <SelectValue placeholder="Product" />
                            </SelectTrigger>
                            <SelectContent>
                              {products.map((p) => (
                                <SelectItem key={p.id} value={p.id}>
                                  {p.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <Select
                            value={it.variant_id ?? "none"}
                            onValueChange={(value) => {
                              const selected = variants.find((v: any) => v.id === value);
                              const n = [...items];
                              n[idx] = {
                                ...it,
                                variant_id: value === "none" ? null : value,
                                variant: selected
                                  ? [selected.color, selected.size, selected.name].filter(Boolean).join(" · ")
                                  : null,
                              };
                              setItems(n);
                            }}
                          >
                            <SelectTrigger className="col-span-3">
                              <SelectValue placeholder="Variant (optional)" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none">No variant</SelectItem>
                              {variants
                                .filter((v: any) => !it.product_id || v.product_id === it.product_id)
                                .map((v: any) => (
                                  <SelectItem key={v.id} value={v.id}>
                                    {[v.color, v.size, v.name].filter(Boolean).join(" · ")}
                                  </SelectItem>
                                ))}
                            </SelectContent>
                          </Select>
                          <Input
                            className="col-span-1"
                            type="number"
                            placeholder="Qty"
                            value={it.quantity}
                            onChange={(e) => {
                              const n = [...items];
                              n[idx] = { ...it, quantity: e.target.value === "" ? undefined : Number(e.target.value) };
                              setItems(n);
                            }}
                          />
                          <Button
                            className="col-span-1"
                            size="icon"
                            variant="ghost"
                            onClick={() => setItems(items.filter((_, i) => i !== idx))}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                        <div className="grid grid-cols-12 gap-2">
                          {currency === "THB" ? (
                            <Input
                              className="col-span-3"
                              type="number"
                              placeholder="THB / unit"
                              value={it.thb_price ?? ""}
                              onChange={(e) => {
                                const n = [...items];
                                n[idx] = {
                                  ...it,
                                  thb_price: e.target.value === "" ? null : Number(e.target.value),
                                };
                                setItems(n);
                              }}
                            />
                          ) : (
                            <Input
                              className="col-span-3"
                              type="number"
                              placeholder="KS / unit"
                              value={it.unit_cost_ks ?? ""}
                              onChange={(e) => {
                                const n = [...items];
                                n[idx] = {
                                  ...it,
                                  unit_cost_ks:
                                    e.target.value === "" ? null : Number(e.target.value),
                                };
                                setItems(n);
                              }}
                            />
                          )}
                          <Input
                            className="col-span-4"
                            placeholder="Tracking code"
                            value={it.tracking_code ?? ""}
                            onChange={(e) => {
                              const n = [...items];
                              n[idx] = { ...it, tracking_code: e.target.value };
                              setItems(n);
                            }}
                          />
                          <Select
                            value={it.cargo_status}
                            onValueChange={(v) => {
                              const n = [...items];
                              n[idx] = { ...it, cargo_status: v as CargoStatus };
                              setItems(n);
                            }}
                          >
                            <SelectTrigger className="col-span-3">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="ordered">Ordered</SelectItem>
                              <SelectItem value="in_transit">In transit</SelectItem>
                              
                            </SelectContent>
                          </Select>
                          <div className="col-span-2 flex items-center justify-end text-xs text-muted-foreground">
                            {currency === "THB" && it.thb_price ? (
                              <span>≈ {formatMoney(uc)}</span>
                            ) : (
                              <span>{formatMoney(lineKs)}</span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-4 border-t pt-2 text-sm">
                  {currency === "THB" && (
                    <span className="text-muted-foreground">
                      THB total: <b>{fmtTHB(totals.thb)}</b>
                    </span>
                  )}
                  {Number(cargoFee ?? 0) > 0 && (
                    <span className="text-muted-foreground">
                      Items: {formatMoney(totals.baseKs)} + Cargo: {formatMoney(cargoFee)}
                    </span>
                  )}
                  <span className="font-medium">KS total: {formatMoney(totals.ks)}</span>
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button onClick={save} disabled={saving}>
                  {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {saving ? "Saving…" : "Create"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {/* Monthly summary */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Card>
          <CardContent className="p-4">
            <div className="text-xs text-muted-foreground">
              PO Count ({viewMode === "month" ? monthFilter : yearFilter})
            </div>
            <div className="mt-1 text-xl font-semibold">{monthly.count}</div>
            <div className="text-xs text-muted-foreground">
              {monthly.lines} lines · {monthly.arrived} arrived · {monthly.pending} pending
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-xs text-muted-foreground">Bought in THB</div>
            <div className="mt-1 text-xl font-semibold">{fmtTHB(monthly.thbBought)}</div>
            <div className="text-xs text-muted-foreground">≈ {formatMoney(monthly.thbInKs)}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-xs text-muted-foreground">Bought in KS</div>
            <div className="mt-1 text-xl font-semibold">{formatMoney(monthly.ksDirect)}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-xs text-muted-foreground">Grand Total (KS)</div>
            <div className="mt-1 text-xl font-semibold">{formatMoney(monthly.grandKs)}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-xs text-muted-foreground flex items-center gap-1">
              <Wallet className="h-3 w-3" />
              Owed to Suppliers
            </div>
            <div className="mt-1 text-xl font-semibold text-red-600">
              {formatMoney(monthly.owed)}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Supplier debt + cargo timeline */}
      <div className="grid gap-3 md:grid-cols-2">
        <Card>
          <CardContent className="p-4">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
              <Wallet className="h-4 w-4" />
              Supplier Debt
            </div>
            {debts.length === 0 ? (
              <p className="text-xs text-muted-foreground">All clear — no outstanding debts</p>
            ) : (
              <div className="space-y-1">
                {(debts as any[]).slice(0, 6).map((d) => (
                  <div key={d.name} className="flex justify-between text-sm">
                    <span>{d.name}</span>
                    <span className="font-medium text-red-600">{formatMoney(d.owed)}</span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
              <PackageCheck className="h-4 w-4" />
              Cargo Arrival Timeline
            </div>
            {timeline.length === 0 ? (
              <p className="text-xs text-muted-foreground">No items in transit</p>
            ) : (
              <div className="max-h-[200px] space-y-1.5 overflow-y-auto">
                {(timeline as any[]).map((t) => (
                  <div key={t.id} className="flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">
                        {t.product_name}
                        {t.variant ? ` · ${t.variant}` : ""} ×{t.quantity}
                      </div>
                      <div className="truncate font-mono text-[10px] text-muted-foreground">
                        {t.tracking_code} · #{t.po?.po_no} · {t.po?.supplier_name ?? ""}
                      </div>
                    </div>
                    <CargoBadge s={t.cargo_status} />
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="w-8 px-2"></th>
                <th className="px-4 py-3">PO #</th>
                <th>Supplier</th>
                <th>Ordered</th>
                <th>Currency</th>
                <th className="text-right">THB</th>
                <th className="text-right">KS</th>
                <th>Payment</th>
                <th className="px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {(pos as any[]).length === 0 && (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-muted-foreground">
                    No purchase orders
                  </td>
                </tr>
              )}
              {(() => {
                const renderRow = (p: any) => {
                  const isOpen = !!expanded[p.id];
                  const owed = Math.max(0, Number(p.total ?? 0) - Number(p.paid_amount ?? 0));
                  return (
                    <Fragment key={p.id}>
                      <tr className="border-t">
                        <td className="px-2">
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => setExpanded({ ...expanded, [p.id]: !isOpen })}
                          >
                            {isOpen ? (
                              <ChevronDown className="h-4 w-4" />
                            ) : (
                              <ChevronRight className="h-4 w-4" />
                            )}
                          </Button>
                        </td>
                        <td className="px-4 py-3 font-medium">#{p.po_no}</td>
                        <td>{p.supplier_name ?? "—"}</td>
                        <td className="text-muted-foreground">{formatDate(p.ordered_at)}</td>
                        <td>
                          <Badge variant="outline">
                            {p.currency}
                            {p.exchange_rate ? ` @ ${p.exchange_rate}` : ""}
                          </Badge>
                        </td>
                        <td className="text-right">
                          {p.currency === "THB" ? fmtTHB(Number(p.thb_total ?? 0)) : "—"}
                        </td>
                        <td className="text-right font-medium">{formatMoney(Number(p.total))}</td>
                        <td>
                          <div className="flex flex-col gap-0.5">
                            <PayBadge s={p.payment_status ?? "unpaid"} />
                            {owed > 0 && (
                              <span className="text-[10px] text-red-600">
                                owe {formatMoney(owed)}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 text-right">
                          <div className="flex justify-end gap-1">
                            {(p.payment_status ?? "unpaid") !== "paid" && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  setPayDialog({
                                    id: p.id,
                                    total: Number(p.total),
                                    paid: Number(p.paid_amount ?? 0),
                                  });
                                  setPayAmount(owed);
                                  setPayDate(new Date().toISOString().slice(0, 10));
                                  setPayNote("");
                                }}
                              >
                                <Wallet className="mr-1 h-4 w-4" />
                                Pay
                              </Button>
                            )}
                            {p.status !== "received" && (
                              <Button size="sm" variant="ghost" onClick={() => receive(p.id)}>
                                <PackageCheck className="mr-1 h-4 w-4" />
                                Receive
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="border-t bg-muted/20">
                          <td colSpan={9} className="px-4 py-3">
                            <div className="space-y-1">
                              {(p.items ?? []).map((it: any) => {
                                const sell = it.variant_id
                                  ? Number(variantSellMap.get(it.variant_id) ?? productMap.get(it.product_id) ?? 0)
                                  : it.product_id
                                    ? Number(productMap.get(it.product_id) ?? 0)
                                    : 0;
                                const cost = Number(it.landed_unit_cost_mmk ?? it.unit_cost ?? 0);
                                const margin =
                                  sell > 0 && cost > 0 ? ((sell - cost) / sell) * 100 : null;
                                return (
                                  <div
                                    key={it.id}
                                    className="grid grid-cols-12 items-center gap-2 text-xs"
                                  >
                                    <div className="col-span-3 font-medium">
                                      {it.product_name}
                                      {it.variant ? ` · ${it.variant}` : ""}
                                    </div>
                                    <div className="col-span-1">×{it.quantity}</div>
                                    <div className="col-span-2 text-muted-foreground">
                                      {it.thb_price
                                        ? `${fmtTHB(Number(it.thb_price))} / unit`
                                        : `${formatMoney(Number(it.unit_cost))} / unit`}
                                    </div>
                                    <div className="col-span-2 font-medium">
                                      {formatMoney(Number(it.line_total))}
                                    </div>
                                    <div className="col-span-1 text-right">
                                      {margin !== null && (
                                        <span
                                          className={`inline-flex items-center gap-0.5 text-[10px] ${margin > 0 ? "text-green-600" : "text-red-600"}`}
                                        >
                                          <TrendingUp className="h-3 w-3" />
                                          {margin.toFixed(0)}%
                                        </span>
                                      )}
                                    </div>
                                    <div
                                      className="col-span-1 truncate font-mono text-[10px] text-muted-foreground"
                                      title={it.tracking_code ?? ""}
                                    >
                                      {it.tracking_code ?? "—"}
                                    </div>
                                    <div className="col-span-2 flex justify-end">
                                      <Select
                                        value={it.cargo_status}
                                        disabled={it.cargo_status === "arrived"}
                                        onValueChange={(v) =>
                                          updateLineStatus(it.id, v as CargoStatus)
                                        }
                                      >
                                        <SelectTrigger className="h-7 w-[120px]">
                                          <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                          <SelectItem value="ordered">Ordered</SelectItem>
                                          <SelectItem value="in_transit">In transit</SelectItem>
                                          <SelectItem value="arrived">Arrived</SelectItem>
                                        </SelectContent>
                                      </Select>
                                    </div>
                                  </div>
                                );
                              })}
                              {Number(p.cargo_fee ?? 0) > 0 && (
                                <div className="pt-1 text-xs text-muted-foreground">
                                  + Cargo fee: <b>{formatMoney(Number(p.cargo_fee))}</b>
                                </div>
                              )}
                              {p.note && (
                                <div className="pt-2 text-xs text-muted-foreground">
                                  Note: {p.note}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                };
                const groups = new Map<string, any[]>();
                for (const p of pos as any[]) {
                  const key = viewMode === "year" ? String(p.ordered_at ?? "").slice(0, 7) : "_all";
                  if (!groups.has(key)) groups.set(key, []);
                  groups.get(key)!.push(p);
                }
                const ordered = Array.from(groups.entries()).sort((a, b) =>
                  b[0].localeCompare(a[0]),
                );
                return ordered.map(([gk, list]) => {
                  const sumKs = list.reduce((s, p) => s + Number(p.total ?? 0), 0);
                  const sumThb = list.reduce((s, p) => s + Number(p.thb_total ?? 0), 0);
                  const sumOwed = list.reduce(
                    (s, p) => s + Math.max(0, Number(p.total ?? 0) - Number(p.paid_amount ?? 0)),
                    0,
                  );
                  const sumPaid = list.reduce((s, p) => s + Number(p.paid_amount ?? 0), 0);
                  const lines = list.reduce((s, p) => s + (p.items?.length ?? 0), 0);
                  return (
                    <Fragment key={gk}>
                      {viewMode === "year" && (
                        <tr className="border-t bg-muted/40">
                          <td colSpan={9} className="px-4 py-2 text-xs font-semibold">
                            {gk} · {list.length} POs · {lines} items · KS {formatMoney(sumKs)}
                            {sumThb > 0 ? ` · ${fmtTHB(sumThb)}` : ""} · paid {formatMoney(sumPaid)}
                            {sumOwed > 0 ? ` · owe ${formatMoney(sumOwed)}` : ""}
                          </td>
                        </tr>
                      )}
                      {list.map(renderRow)}
                    </Fragment>
                  );
                });
              })()}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Payment dialog */}
      <Dialog
        open={!!payDialog}
        onOpenChange={(v) => {
          if (!v) {
            setPayDialog(null);
            setPayAmount(0);
          }
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Record Payment</DialogTitle>
          </DialogHeader>
          {payDialog && (
            <div className="space-y-3">
              <div className="text-sm text-muted-foreground">
                Total: <b>{formatMoney(payDialog.total)}</b>
              </div>
              <div className="text-sm text-muted-foreground">
                Already paid: <b>{formatMoney(payDialog.paid)}</b>
              </div>
              <div className="text-sm text-red-600">
                Outstanding: <b>{formatMoney(Math.max(0, payDialog.total - payDialog.paid))}</b>
              </div>
              <div className="space-y-1.5">
                <Label>Payment amount (KS)</Label>
                <Input
                  type="number"
                  min="0.01"
                  max={Math.max(0, payDialog.total - payDialog.paid)}
                  value={payAmount ?? ""}
                  onChange={(e) => setPayAmount(e.target.value === "" ? undefined : Number(e.target.value))}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Payment date</Label>
                <Input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Note (optional)</Label>
                <Input value={payNote} onChange={(e) => setPayNote(e.target.value)} placeholder="Bank transfer reference or note" />
              </div>
              <div className="border-t pt-3">
                <p className="mb-2 text-sm font-medium">Payment history</p>
                {poPayments.length ? (
                  <div className="max-h-36 space-y-2 overflow-y-auto">
                    {poPayments.map((payment) => (
                      <div key={payment.id} className="flex items-start justify-between gap-3 text-xs">
                        <div><p className="font-medium">{payment.paid_at}</p><p className="text-muted-foreground">{payment.note || "No note"}</p></div>
                        <span className="font-semibold">{formatMoney(Number(payment.amount))}</span>
                      </div>
                    ))}
                  </div>
                ) : <p className="text-xs text-muted-foreground">No payment history yet.</p>}
              </div>
            </div>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setPayDialog(null);
                setPayAmount(0);
              }}
            >
              Cancel
            </Button>
            <Button onClick={recordPayment} disabled={saving}>{saving ? "Saving…" : "Save payment"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
