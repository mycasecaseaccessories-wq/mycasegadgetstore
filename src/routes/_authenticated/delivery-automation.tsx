import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Activity, AlertTriangle, Bot } from "lucide-react";
import { RequireAdmin } from "@/components/RequireAdmin";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/_authenticated/delivery-automation")({
  component: () => <RequireAdmin><DeliveryAutomationPage /></RequireAdmin>,
});

type AutomationSetting = { automation_key: string; enabled: boolean; config: Record<string, unknown>; updated_at: string };

const items = [
  { key: "auto_shipment", title: "Automatic shipment creation", description: "Create one shipment per in-stock order item when an order moves to Processing.", ready: true, reason: "Uses the selected default courier and warehouse. Requires customer delivery address and phone. COD is left at zero for manual allocation; pre-order items are excluded." },
  { key: "auto_stock_deduction", title: "Warehouse stock deduction", description: "Deduct mapped item quantity from the delivery warehouse when a shipment is picked up.", ready: true, reason: "Requires an order-item-linked shipment, origin warehouse and exactly one matching warehouse stock row. Insufficient or ambiguous stock is logged and not deducted. Legacy product stock is never changed." },
  { key: "auto_cod", title: "COD collection task", description: "When a shipment is marked Delivered, create a pending COD collection task for staff to verify.", ready: true, reason: "Creates a pending task only. It never records cash as collected automatically." },
  { key: "auto_settlement", title: "Courier remittance reminder", description: "Create an auditable reminder when staff records COD as collected.", ready: true, reason: "Reminder only. Staff must verify courier remittance and reconcile amounts manually. No cash or ledger entry is generated automatically." },
  { key: "auto_return", title: "Automatic return request", description: "When a shipment is marked Returned, open a return request for staff inspection.", ready: true, reason: "Creates a return request only. Returned goods must be physically received and inspected; stock is not restored." },
  { key: "auto_notification", title: "In-app automation notifications", description: "Show failed and completed automation actions in the staff notification bell.", ready: true, reason: "In-app alerts only. No SMS, email or third-party messaging is sent." },
] as const;

function DeliveryAutomationPage() {
  const qc = useQueryClient();
  const [saving, setSaving] = useState<string | null>(null);
  const { data: settings = [], isLoading, error } = useQuery({
    queryKey: ["delivery-automation-settings"],
    queryFn: async () => {
      const { data, error } = await (supabase.from("delivery_automation_settings" as any) as any)
        .select("automation_key,enabled,config,updated_at").order("automation_key");
      if (error) throw error;
      return (data ?? []) as AutomationSetting[];
    },
  });
  const { data: events = [] } = useQuery({
    queryKey: ["delivery-automation-events"],
    queryFn: async () => {
      const { data, error } = await (supabase.from("delivery_automation_events" as any) as any)
        .select("id,automation_key,event_type,outcome,details,created_at").order("created_at", { ascending: false }).limit(50);
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: warehouses = [] } = useQuery({
    queryKey: ["delivery-automation-warehouses"],
    queryFn: async () => {
      const { data, error } = await (supabase.from("delivery_warehouses" as any) as any).select("id,name,code").eq("is_active", true).order("name");
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: couriers = [] } = useQuery({
    queryKey: ["delivery-automation-couriers"],
    queryFn: async () => {
      const { data, error } = await (supabase.from("delivery_couriers" as any) as any).select("id,name").eq("is_active", true).order("name");
      if (error) throw error;
      return data ?? [];
    },
  });
  const saveShipmentDefaults = async (key: "default_warehouse_id" | "default_courier_id", value: string) => {
    const current = settings.find((s) => s.automation_key === "auto_shipment");
    if (!current) return;
    const { error } = await (supabase.from("delivery_automation_settings" as any) as any).update({ config: { ...(current.config ?? {}), [key]: value }, updated_at: new Date().toISOString() }).eq("automation_key", "auto_shipment");
    if (error) return toast.error(error.message);
    toast.success("Automatic shipment defaults saved");
    await qc.invalidateQueries({ queryKey: ["delivery-automation-settings"] });
  };

  const change = async (key: string, enabled: boolean) => {
    setSaving(key);
    const { error } = await (supabase.from("delivery_automation_settings" as any) as any)
      .update({ enabled, updated_at: new Date().toISOString() }).eq("automation_key", key);
    setSaving(null);
    if (error) return toast.error(error.message);
    toast.success(enabled ? "Automation enabled" : "Automation disabled");
    await qc.invalidateQueries({ queryKey: ["delivery-automation-settings"] });
  };

  return <div className="space-y-5">
    <div>
      <h1 className="text-2xl font-semibold">Delivery Automation</h1>
      <p className="text-sm text-muted-foreground">Admin controls for safe, auditable delivery workflows.</p>
    </div>
    <Card className="border-amber-500/30 bg-amber-500/5">
      <CardContent className="flex gap-3 pt-5 text-sm">
        <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" />
        <p>Shipment creation uses configured warehouse/courier defaults and eligible in-stock order items. Warehouse deduction requires an exact order-item-to-warehouse-stock match at pickup. COD, returns and courier remittance remain staff-confirmed tasks; in-app alerts are optional. No legacy stock fields are modified.</p>
      </CardContent>
    </Card>
    {error && <p className="text-sm text-destructive">{(error as Error).message}</p>}
    <div className="grid gap-3 lg:grid-cols-2">
      {items.map((item) => {
        const setting = settings.find((s) => s.automation_key === item.key);
        const enabled = Boolean(setting?.enabled);
        return <Card key={item.key}>
          <CardHeader className="pb-3">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <CardTitle className="flex items-center gap-2 text-base"><Bot className="h-4 w-4" />{item.title}</CardTitle>
                <CardDescription>{item.description}</CardDescription>
              </div>
              <Badge variant={item.ready ? "secondary" : "outline"}>{item.ready ? "Available" : "Locked"}</Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor={item.key}>Enable automation</Label>
              <Switch id={item.key} checked={enabled} disabled={!item.ready || isLoading || saving === item.key || !setting || (item.key === "auto_shipment" && (!setting.config?.default_warehouse_id || !setting.config?.default_courier_id))} onCheckedChange={(v) => change(item.key, v)} />
            </div>
            {item.key === "auto_shipment" && setting && <div className="grid gap-2 sm:grid-cols-2">
              <div className="space-y-1"><Label>Default origin warehouse</Label><Select value={String(setting.config?.default_warehouse_id ?? "")} onValueChange={(v) => saveShipmentDefaults("default_warehouse_id", v)}><SelectTrigger><SelectValue placeholder="Choose warehouse" /></SelectTrigger><SelectContent>{warehouses.map((w: any) => <SelectItem key={w.id} value={w.id}>{w.name} ({w.code})</SelectItem>)}</SelectContent></Select></div>
              <div className="space-y-1"><Label>Default courier</Label><Select value={String(setting.config?.default_courier_id ?? "")} onValueChange={(v) => saveShipmentDefaults("default_courier_id", v)}><SelectTrigger><SelectValue placeholder="Choose courier" /></SelectTrigger><SelectContent>{couriers.map((courier: any) => <SelectItem key={courier.id} value={courier.id}>{courier.name}</SelectItem>)}</SelectContent></Select></div>
            </div>}
            <p className="text-xs text-muted-foreground">{item.reason}</p>
            <p className="text-xs">Current status: <strong>{enabled ? "Enabled" : "Disabled"}</strong></p>
          </CardContent>
        </Card>;
      })}
    </div>
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Activity className="h-4 w-4" />Recent automation activity</CardTitle><CardDescription>Latest 50 automated actions. This log is read-only.</CardDescription></CardHeader>
      <CardContent>
        {events.length === 0 ? <p className="text-sm text-muted-foreground">No automation activity yet.</p> : <div className="space-y-3">
          {events.map((event: any) => <div key={event.id} className="flex flex-wrap items-center justify-between gap-2 border-b pb-2 text-sm last:border-0">
            <div><p className="font-medium">{event.automation_key} · {event.event_type}</p><p className="text-xs text-muted-foreground">{new Date(event.created_at).toLocaleString()}</p></div>
            <Badge variant={event.outcome === "success" ? "secondary" : "outline"}>{event.outcome}</Badge>
          </div>)}
        </div>}
      </CardContent>
    </Card>
  </div>;
}
