import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Search, Package } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { formatKS, formatDate } from "@/lib/format";
import { trackOrders } from "@/lib/track.functions";

export const Route = createFileRoute("/shop/track")({ component: TrackPage });

function statusBadge(s: string) {
  const map: Record<string, string> = {
    pending: "bg-amber-500/15 text-amber-600",
    paid: "bg-blue-500/15 text-blue-600",
    processing: "bg-purple-500/15 text-purple-600",
    completed: "bg-green-500/15 text-green-600",
    confirmed: "bg-blue-500/15 text-blue-600",
    shipped: "bg-purple-500/15 text-purple-600",
    delivered: "bg-green-500/15 text-green-600",
    cancelled: "bg-red-500/15 text-red-600",
  };
  return (
    <Badge variant="outline" className={map[s] ?? ""}>
      {s}
    </Badge>
  );
}

function TrackPage() {
  const [phone, setPhone] = useState("");
  const [orderNo, setOrderNo] = useState("");
  const [submitted, setSubmitted] = useState<{ phone: string; orderNo: string } | null>(null);

  // Auto-fill from logged-in user
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      const p = (data.user?.user_metadata as any)?.phone || data.user?.phone;
      if (p && !phone) setPhone(p);
    });
  }, []);

  const trackFn = useServerFn(trackOrders);
  const { data, isLoading, error } = useQuery({
    queryKey: ["track-order", submitted],
    enabled: !!submitted,
    queryFn: async () => {
      const res = await trackFn({
        data: { phone: submitted!.phone.trim(), orderNo: submitted!.orderNo.trim() },
      });
      return res.orders;
    },
  });

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <Link to="/shop" className="text-sm font-semibold">
            ← Back to shop
          </Link>
          <h1 className="text-sm font-medium">Track Order</h1>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-6">
        <Card className="mb-4">
          <CardContent className="space-y-3 p-4">
            <h2 className="text-base font-semibold">Find your order</h2>
            <div className="grid gap-2 sm:grid-cols-2">
              <Input
                placeholder="Phone number *"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
              <Input
                placeholder="Order # *"
                value={orderNo}
                onChange={(e) => setOrderNo(e.target.value)}
              />
            </div>
            <Button
              onClick={() => phone.trim() && orderNo.trim() && setSubmitted({ phone, orderNo })}
              disabled={!phone.trim() || !orderNo.trim()}
              className="w-full sm:w-auto"
            >
              <Search className="mr-2 h-4 w-4" />
              Track
            </Button>
          </CardContent>
        </Card>

        {submitted && (
          <>
            {isLoading && <p className="py-6 text-center text-muted-foreground">Searching…</p>}
            {error && <p className="py-6 text-center text-red-600">{(error as Error).message}</p>}
            {data && data.length === 0 && (
              <Card>
                <CardContent className="p-6 text-center text-muted-foreground">
                  No orders found for this phone number.
                </CardContent>
              </Card>
            )}
            <div className="space-y-3">
              {(data ?? []).map((o: any) => (
                <Card key={o.id}>
                  <CardContent className="p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <Package className="h-4 w-4" />
                          <span className="font-semibold">Order #{o.order_no}</span>
                          {statusBadge(o.status)}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {formatDate(o.created_at)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-semibold">{formatKS(Number(o.total))}</p>
                        <Badge variant="outline" className="text-[10px]">
                          {o.payment_status}
                        </Badge>
                      </div>
                    </div>
                    <div className="mt-3 space-y-1 border-t pt-3 text-sm">
                      {(o.items ?? []).map((it: any) => { const fulfillment = it.fulfillment?.[0] ?? it.fulfillment ?? null; return (
                        <div key={it.id} className="flex justify-between">
                          <span className="flex flex-col gap-1">
                            <span>{it.product_name} ×{it.quantity}</span>
                            <span className="flex flex-wrap items-center gap-1.5">
                              <Badge
                                variant="outline"
                                className={
                                  it.fulfillment_type === "PREORDER"
                                    ? "w-fit text-[10px] bg-amber-500/10 text-amber-700"
                                    : "w-fit text-[10px] bg-emerald-500/10 text-emerald-700"
                                }
                              >
                                {it.fulfillment_type === "PREORDER" ? "Pre-order" : "In-stock"}
                              </Badge>
                              {it.fulfillment_type === "PREORDER" && it.estimated_arrival && (
                                <span className="text-[11px] text-muted-foreground">
                                  ETA: {it.estimated_arrival}
                                </span>
                              )}
                              {it.fulfillment_type === "PREORDER" && fulfillment && (
                                <span className="flex flex-wrap items-center gap-1 text-[11px]">
                                  <Badge variant="outline">{fulfillment.status}</Badge>
                                  {fulfillment.shipping_provider && <span>{fulfillment.shipping_provider}</span>}
                                  {fulfillment.tracking_number && <span>Tracking: {fulfillment.tracking_number}</span>}
                                </span>
                              )}
                              {it.fulfillment_type === "PREORDER" && Number(it.deposit_required ?? 0) > 0 && (
                                <span className="text-[11px] text-muted-foreground">
                                  Deposit: {formatKS(Number(it.deposit_required))}
                                </span>
                              )}
                              {(it.shortage_resolutions ?? []).map((issue: any) => (
                                <span key={issue.status + issue.resolution_type + issue.shortage_quantity} className="flex flex-wrap items-center gap-1 text-[11px]">
                                  <Badge variant="outline">Supplier shortage · {issue.shortage_quantity} item(s)</Badge>
                                  {issue.resolution_type === "refund" && <span>Refund: {formatKS(Number(issue.refund_amount ?? 0))} · {issue.status}</span>}
                                  {issue.resolution_type === "alternative" && <span>Alternative: {issue.alternative_product_name}{issue.alternative_variant ? ` · ${issue.alternative_variant}` : ""} · {issue.status}</span>}
                                  {issue.customer_note && <span>{issue.customer_note}</span>}
                                </span>
                              ))}
                            </span>
                          </span>
                          <span>{formatKS(Number(it.line_total))}</span>
                        </div>
                      ); })}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
