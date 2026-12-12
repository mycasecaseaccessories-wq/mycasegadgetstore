// Admin-only business data export. Database disaster recovery is handled by Supabase backups/PITR.
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { useRoles } from "@/lib/roles";
import { logActivity } from "@/lib/activity";
import { Download, Database, ShieldAlert, Loader2 } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/backup")({ component: BackupPage });

// Selected application data only. Auth/roles, storage objects, and database schema are excluded.
const TABLES = [
  "settings",
  "rates",
  "products",
  "product_variants",
  "customers",
  "suppliers",
  "orders",
  "order_items",
  "order_payment_transactions",
  "preorder_fulfillments",
  "preorder_shortage_resolutions",
  "vouchers",
  "payment_methods",
  "sale_campaigns",
  "sale_campaign_products",
  "purchase_orders",
  "purchase_order_items",
  "expenses",
  "notes",
  "loyalty_balances",
  "loyalty_transactions",
  "activity_logs",
] as const;

type TableName = (typeof TABLES)[number];

interface BusinessExport {
  version: 1;
  exported_at: string;
  app: "my-case-business-export";
  tables: Record<TableName, any[]>;
}

function BackupPage() {
  const { isAdmin, loading } = useRoles();
  const [busy, setBusy] = useState(false);
  const [counts, setCounts] = useState<Record<string, number>>({});

  if (loading) return <p className="p-8 text-center text-muted-foreground">Loading…</p>;
  if (!isAdmin) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-2 p-10 text-center text-muted-foreground">
          <ShieldAlert className="h-8 w-8" />
          <p>Admin access required</p>
        </CardContent>
      </Card>
    );
  }

  const handleExport = async () => {
    setBusy(true);
    try {
      const tables = {} as Record<TableName, any[]>;
      const nextCounts: Record<string, number> = {};

      // Supabase applies a per-request row limit; page through each selected table.
      for (const table of TABLES) {
        const rows: any[] = [];
        let offset = 0;
        const pageSize = 1000;

        while (true) {
          const { data, error } = await (supabase.from(table as any) as any)
            .select("*")
            .range(offset, offset + pageSize - 1);
          if (error) throw new Error(`${table}: ${error.message}`);

          const batch = data ?? [];
          rows.push(...batch);
          if (batch.length < pageSize) break;
          offset += pageSize;
        }

        tables[table] = rows;
        nextCounts[table] = rows.length;
      }

      setCounts(nextCounts);
      const backup: BusinessExport = {
        version: 1,
        exported_at: new Date().toISOString(),
        app: "my-case-business-export",
        tables,
      };
      const blob = new Blob([JSON.stringify(backup, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `mycase-business-export-${new Date().toISOString().slice(0, 10)}.json`;
      anchor.click();
      URL.revokeObjectURL(url);

      const total = Object.values(nextCounts).reduce((sum, count) => sum + count, 0);
      toast.success(`Exported ${total.toLocaleString()} business data rows`);
      logActivity({
        action: "backup.export",
        summary: `Business data export completed (${total} rows)`,
      });
    } catch (error: any) {
      toast.error("Export failed", { description: error?.message });
    } finally {
      setBusy(false);
    }
  };

  const totalRows = Object.values(counts).reduce((sum, count) => sum + count, 0);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="border-b">
          <CardTitle className="flex items-center gap-2 text-base">
            <Database className="h-4 w-4" /> Business Data Export
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 pt-5">
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
            <p className="font-semibold">This is not a full database backup.</p>
            <p className="mt-1">
              This export contains selected application tables only. It excludes Auth users,
              role assignments, storage files, database schema, functions, triggers, and other
              Supabase-managed configuration. It is intended for business-data portability,
              not disaster recovery.
            </p>
            <p className="mt-1">
              Restore is disabled because browser-side upserts cannot safely provide a complete,
              atomic database restore. Use verified Supabase database backups/PITR for disaster
              recovery.
            </p>
          </div>

          <Button onClick={handleExport} disabled={busy}>
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            Export business data
          </Button>

          {Object.keys(counts).length > 0 && (
            <div className="rounded-md border p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase text-muted-foreground">
                  Last export
                </p>
                <Badge variant="outline">{totalRows.toLocaleString()} rows</Badge>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs md:grid-cols-3">
                {Object.entries(counts).map(([table, count]) => (
                  <div
                    key={table}
                    className="flex items-center justify-between rounded bg-muted/40 px-2 py-1"
                  >
                    <span className="font-mono">{table}</span>
                    <Badge variant="outline">{count}</Badge>
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
