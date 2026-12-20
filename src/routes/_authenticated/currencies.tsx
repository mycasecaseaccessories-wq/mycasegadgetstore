import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Coins, Pencil, Plus, Power, Save } from "lucide-react";
import { RequireAdmin } from "@/components/RequireAdmin";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

type Currency = {
  code: string;
  name: string;
  symbol: string;
  is_active: boolean;
};

const emptyForm = { code: "", name: "", symbol: "" };

export const Route = createFileRoute("/_authenticated/currencies")({
  component: () => (
    <RequireAdmin>
      <CurrenciesPage />
    </RequireAdmin>
  ),
});

function CurrenciesPage() {
  const qc = useQueryClient();
  const [form, setForm] = useState(emptyForm);
  const [editing, setEditing] = useState<Currency | null>(null);
  const [editForm, setEditForm] = useState({ name: "", symbol: "" });
  const [defaultCode, setDefaultCode] = useState("THB");
  const [saving, setSaving] = useState(false);

  const { data: currencies = [], isLoading } = useQuery({
    queryKey: ["currencies"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("currencies")
        .select("code,name,symbol,is_active")
        .order("name");
      if (error) throw error;
      return data as Currency[];
    },
  });

  const { data: preference } = useQuery({
    queryKey: ["currency-preferences"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("currency_preferences")
        .select("default_rate_source")
        .eq("id", true)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  useEffect(() => {
    if (preference?.default_rate_source) setDefaultCode(preference.default_rate_source);
  }, [preference]);

  const activeCurrencies = currencies.filter((currency) => currency.is_active);

  const addCurrency = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const code = form.code.trim().toUpperCase();
    const name = form.name.trim();
    const symbol = form.symbol.trim();
    if (!/^[A-Z]{3}$/.test(code)) return toast.error("Currency code must be 3 English letters (e.g. AED)");
    if (!name || !symbol) return toast.error("Currency name and symbol are required");

    setSaving(true);
    const { error } = await supabase.from("currencies").insert({
      code,
      name,
      symbol,
      is_active: true,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    setForm(emptyForm);
    toast.success(`${code} added to currencies`);
    await qc.invalidateQueries({ queryKey: ["currencies"] });
    await qc.invalidateQueries({ queryKey: ["rates"] });
  };

  const openEdit = (currency: Currency) => {
    setEditing(currency);
    setEditForm({ name: currency.name, symbol: currency.symbol });
  };

  const saveEdit = async () => {
    if (!editing) return;
    const name = editForm.name.trim();
    const symbol = editForm.symbol.trim();
    if (!name || !symbol) return toast.error("Currency name and symbol are required");
    setSaving(true);
    const { error } = await supabase
      .from("currencies")
      .update({ name, symbol, updated_at: new Date().toISOString() })
      .eq("code", editing.code);
    setSaving(false);
    if (error) return toast.error(error.message);
    setEditing(null);
    toast.success("Currency updated");
    await qc.invalidateQueries({ queryKey: ["currencies"] });
  };

  const toggleActive = async (currency: Currency) => {
    if (currency.is_active && currency.code === defaultCode) {
      return toast.error("Choose another default currency before disabling this one");
    }
    const { error } = await supabase
      .from("currencies")
      .update({ is_active: !currency.is_active, updated_at: new Date().toISOString() })
      .eq("code", currency.code);
    if (error) return toast.error(error.message);
    toast.success(currency.is_active ? "Currency disabled" : "Currency enabled");
    await qc.invalidateQueries({ queryKey: ["currencies"] });
    await qc.invalidateQueries({ queryKey: ["rates"] });
  };

  const saveDefault = async () => {
    if (!activeCurrencies.some((currency) => currency.code === defaultCode)) {
      return toast.error("Default currency must be active");
    }
    setSaving(true);
    const { error } = await supabase
      .from("currency_preferences")
      .upsert({ id: true, default_rate_source: defaultCode, updated_at: new Date().toISOString() });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success("Default source currency saved");
    await qc.invalidateQueries({ queryKey: ["currency-preferences"] });
    await qc.invalidateQueries({ queryKey: ["rates"] });
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Coins className="h-4 w-4" />
            Currency Management
          </CardTitle>
          <CardDescription>
            Add and manage exchange-rate currencies here. Changes appear automatically in Rates & Calculator.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={addCurrency} className="grid gap-3 sm:grid-cols-[1fr_1.5fr_1fr_auto] sm:items-end">
            <div className="space-y-1.5">
              <Label htmlFor="currency-code">Currency Code</Label>
              <Input
                id="currency-code"
                placeholder="e.g. AED"
                value={form.code}
                maxLength={3}
                autoCapitalize="characters"
                onChange={(event) => setForm({ ...form, code: event.target.value.toUpperCase() })}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="currency-name">Currency Name</Label>
              <Input
                id="currency-name"
                placeholder="e.g. UAE Dirham"
                value={form.name}
                maxLength={80}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="currency-symbol">Symbol</Label>
              <Input
                id="currency-symbol"
                placeholder="e.g. د.إ"
                value={form.symbol}
                maxLength={8}
                onChange={(event) => setForm({ ...form, symbol: event.target.value })}
                required
              />
            </div>
            <Button type="submit" disabled={saving}>
              <Plus className="mr-2 h-4 w-4" />
              Add Currency
            </Button>
          </form>
          <p className="text-xs text-muted-foreground">
            Use a unique 3-letter currency code. Existing exchange-rate history is preserved when a currency is disabled.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Default Source Currency</CardTitle>
          <CardDescription>
            This currency is selected automatically when Rates & Calculator opens. THB is the initial default.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="w-full space-y-1.5 sm:max-w-sm">
            <Label>Default currency</Label>
            <Select value={defaultCode} onValueChange={setDefaultCode}>
              <SelectTrigger>
                <SelectValue placeholder="Select default currency" />
              </SelectTrigger>
              <SelectContent>
                {activeCurrencies.map((currency) => (
                  <SelectItem key={currency.code} value={currency.code}>
                    {currency.symbol} ({currency.code}) — {currency.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button onClick={saveDefault} disabled={saving || activeCurrencies.length === 0}>
            <Save className="mr-2 h-4 w-4" />
            Save Default
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Available Currencies</CardTitle>
          <CardDescription>{activeCurrencies.length} active · {currencies.length} total</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[520px] text-sm">
            <thead className="bg-muted/40 text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Currency</th>
                <th>Code</th>
                <th>Status</th>
                <th className="px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr><td colSpan={4} className="px-4 py-8 text-center text-muted-foreground">Loading currencies…</td></tr>
              )}
              {!isLoading && currencies.length === 0 && (
                <tr><td colSpan={4} className="px-4 py-8 text-center text-muted-foreground">No currencies found</td></tr>
              )}
              {currencies.map((currency) => (
                <tr key={currency.code} className="border-t">
                  <td className="px-4 py-3">
                    <span className="mr-2 font-medium">{currency.symbol}</span>
                    {currency.name}
                  </td>
                  <td className="font-mono">{currency.code}</td>
                  <td>
                    <div className="flex flex-wrap gap-1">
                      <Badge variant={currency.is_active ? "default" : "secondary"}>
                        {currency.is_active ? "Active" : "Disabled"}
                      </Badge>
                      {currency.code === defaultCode && <Badge variant="outline">Default</Badge>}
                    </div>
                  </td>
                  <td className="px-4 text-right">
                    <div className="inline-flex gap-1">
                      <Button size="icon" variant="ghost" aria-label={`Edit ${currency.code}`} onClick={() => openEdit(currency)}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`${currency.is_active ? "Disable" : "Enable"} ${currency.code}`}
                        onClick={() => toggleActive(currency)}
                      >
                        <Power className={`h-4 w-4 ${currency.is_active ? "" : "text-muted-foreground"}`} />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit {editing?.code}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Currency Name</Label>
              <Input value={editForm.name} maxLength={80} onChange={(event) => setEditForm({ ...editForm, name: event.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>Symbol</Label>
              <Input value={editForm.symbol} maxLength={8} onChange={(event) => setEditForm({ ...editForm, symbol: event.target.value })} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
            <Button onClick={saveEdit} disabled={saving}>Save Changes</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
