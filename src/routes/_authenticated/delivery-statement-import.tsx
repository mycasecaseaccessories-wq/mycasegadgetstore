import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileUp, CheckCircle2, RefreshCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useRoles } from "@/lib/roles";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/delivery-statement-import")({ component: DeliveryStatementImportPage });
type Row = any;
const money = (n: unknown) => Number(n ?? 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
const csvRows = (text: string): string[][] => {
  const rows: string[][] = []; let row: string[] = []; let cell = ""; let quoted = false;
  for (let i=0;i<text.length;i++) { const ch=text[i];
    if (ch === '"') { if (quoted && text[i+1] === '"') { cell += '"'; i++; } else quoted = !quoted; }
    else if (ch === "," && !quoted) { row.push(cell.trim()); cell=""; }
    else if ((ch === "\n" || ch === "\r") && !quoted) { if (ch==="\r" && text[i+1]==="\n") i++; row.push(cell.trim()); cell=""; if(row.some(Boolean)) rows.push(row); row=[]; }
    else cell += ch;
  }
  row.push(cell.trim()); if(row.some(Boolean)) rows.push(row); return rows;
};
const key = (v: string) => v.toLowerCase().trim().replace(/[\s-]+/g,"_");

function DeliveryStatementImportPage() {
  const { isAdmin,isStaff,loading } = useRoles(); const allowed=isAdmin||isStaff;
  const qc=useQueryClient();
  const [courier,setCourier]=useState(""); const [date,setDate]=useState(new Date().toISOString().slice(0,10));
  const [reference,setReference]=useState(""); const [file,setFile]=useState<File|null>(null);
  const [preview,setPreview]=useState<Row[]>([]); const [busy,setBusy]=useState(false);
  const {data:couriers=[]}=useQuery({queryKey:["statement-couriers"],enabled:allowed&&!loading,queryFn:async()=>{
    const {data,error}=await (supabase.from("delivery_couriers" as any) as any).select("id,name").eq("is_active",true).order("name"); if(error) throw error; return data??[];
  }});
  const {data:shipments=[]}=useQuery({queryKey:["statement-shipment-matches"],enabled:allowed&&!loading,queryFn:async()=>{
    const {data,error}=await (supabase.from("courier_shipment_reconciliation" as any) as any).select("*"); if(error) throw error; return data??[];
  }});
  const {data:imports=[]}=useQuery({queryKey:["statement-import-history"],enabled:allowed&&!loading,queryFn:async()=>{
    const {data,error}=await (supabase.from("courier_statement_imports" as any) as any).select("*").order("created_at",{ascending:false}); if(error) throw error; return data??[];
  }});
  const refresh=async()=>{await Promise.all(["statement-import-history","statement-shipment-matches"].map(k=>qc.invalidateQueries({queryKey:[k]})));};
  const parseFile=async(f:File|null)=>{
    setFile(f);setPreview([]);if(!f)return;if(!f.name.toLowerCase().endsWith(".csv"))return toast.error("CSV files only for this import version");
    const data=csvRows(await f.text());if(data.length<2)return toast.error("CSV must contain headers and at least one row");
    const headers=data[0].map(key);const find=(...names:string[])=>names.map(n=>headers.indexOf(n)).find(i=>i>=0)??-1;
    const ix={tracking:find("tracking_number","tracking","waybill","waybill_number"),collected:find("collected_amount","cod_collected","cod_amount"),fee:find("delivery_fee","actual_delivery_fee","courier_fee"),other:find("other_deductions","other_fee"),net:find("net_amount","net_remittance","remittance_amount")};
    if(ix.tracking<0||ix.net<0)return toast.error("Required columns: tracking_number and net_amount");
    const candidates=shipments.filter((s:Row)=>s.courier_id===courier);
    const byTracking=new Map<string, Row>(candidates.map((s:Row)=>[String(s.tracking_number??"").trim(),s] as const));
    const seen=new Set<string>();
    const next=data.slice(1).map((cells,i)=>{
      const tracking=cells[ix.tracking]?.trim()??"";const net=Number(cells[ix.net]);
      const collected=ix.collected>=0?Number(cells[ix.collected]):null;
      const fee=ix.fee>=0?Number(cells[ix.fee]):null;const other=ix.other>=0?Number(cells[ix.other]||0):0;
      const match=byTracking.get(tracking);let status="matched";let message="";
      if(!tracking||!Number.isFinite(net)||net<=0){status="mismatch";message="Invalid tracking or net amount";}
      else if(seen.has(tracking)){status="duplicate";message="Duplicate tracking in file";}
      else if(!match){status="unmatched";message="No shipment for selected courier";}
      else if(!match.cod_settlement_id){status="mismatch";message="COD collection missing";}
      else if(collected!==null&&Number.isFinite(collected)&&Math.abs(collected-Number(match.cod_collected))>0.01){status="mismatch";message="COD amount mismatch";}
      else if(fee!==null&&Number.isFinite(fee)&&Math.abs(fee-Number(match.delivery_fee_deducted))>0.01){status="mismatch";message="Delivery fee mismatch; approval required";}
      else if(Math.abs(other-Number(match.other_approved_deductions))>0.01){status="mismatch";message="Other deductions mismatch";}
      else if(Math.abs(net-Number(match.expected_net_remittance))>0.01){status="mismatch";message="Net remittance mismatch";}
      if(tracking)seen.add(tracking);
      return {row_number:i+2,raw_data:Object.fromEntries(headers.map((h,j)=>[h,cells[j]??""])),tracking_number:tracking,
        collected_amount:collected,actual_delivery_fee:fee,other_deductions:Number.isFinite(other)?other:0,net_amount:net,
        matched_shipment_id:status==="matched"?match?.shipment_id:null,match_status:status,validation_message:message};
    });
    setPreview(next);
  };
  const savePreview=async()=>{
    if(!courier||!file||!preview.length)return toast.error("Select courier and valid CSV");
    setBusy(true);
    const {data:imp,error}=await (supabase.from("courier_statement_imports" as any) as any).insert({
      courier_id:courier,file_name:file.name,transfer_date:date,transfer_reference:reference.trim()||null,row_count:preview.length,status:"draft"
    }).select("id").single();
    if(error){setBusy(false);return toast.error(error.message);}
    const {error:rowError}=await (supabase.from("courier_statement_import_rows" as any) as any).insert(preview.map(r=>({...r,import_id:imp.id})));
    setBusy(false);if(rowError)return toast.error(rowError.message);
    toast.success("Statement preview saved. Review before confirming.");setFile(null);setPreview([]);await refresh();
  };
  const confirm=async(id:string)=>{
    setBusy(true);const {error}=await (supabase.rpc as any)("confirm_courier_statement_import",{p_import_id:id});setBusy(false);
    if(error)return toast.error(error.message);toast.success("Statement imported and allocated to shipments");await refresh();
  };
  if(loading)return <div className="p-8 text-center">Checking access…</div>;
  if(!allowed)return <div className="p-8 text-center text-destructive">Admin or staff permission required.</div>;
  return <div className="space-y-5">
    <div className="flex items-center justify-between gap-3"><div><h1 className="text-2xl font-semibold">Courier Statement Import</h1><p className="text-sm text-muted-foreground">Preview, match and confirm Royal Express CSV statements without overwriting existing financial records.</p></div><Button variant="outline" onClick={()=>void refresh()}><RefreshCw className="mr-2 h-4 w-4"/>Refresh</Button></div>
    <Card><CardHeader><CardTitle>Upload Statement CSV</CardTitle></CardHeader><CardContent className="space-y-4">
      <p className="text-sm text-muted-foreground">Required: tracking_number, net_amount. Optional: collected_amount, delivery_fee, other_deductions. Rows with unmatched shipments or amount differences cannot be confirmed.</p>
      <div className="grid gap-3 md:grid-cols-4">
        <div><Label>Courier</Label><Select value={courier} onValueChange={setCourier}><SelectTrigger><SelectValue placeholder="Select courier"/></SelectTrigger><SelectContent>{couriers.map((c:Row)=><SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent></Select></div>
        <div><Label>Transfer Date</Label><Input type="date" value={date} onChange={e=>setDate(e.target.value)}/></div>
        <div><Label>Transfer Reference</Label><Input value={reference} onChange={e=>setReference(e.target.value)}/></div>
        <div><Label>CSV File</Label><Input type="file" accept=".csv,text/csv" onChange={e=>void parseFile(e.target.files?.[0]??null)}/></div>
      </div>
      {preview.length>0&&<div className="space-y-3"><div className="text-sm font-medium">{preview.length} rows · {preview.filter(r=>r.match_status==="matched").length} matched · {preview.filter(r=>r.match_status!=="matched").length} need review</div>
        <div className="max-h-72 overflow-auto rounded border"><table className="w-full text-sm"><thead><tr className="border-b text-left"><th className="p-2">Row</th><th className="p-2">Tracking</th><th className="p-2">Net Amount</th><th className="p-2">Match</th><th className="p-2">Reason</th></tr></thead><tbody>{preview.map(r=><tr key={r.row_number} className="border-b"><td className="p-2">{r.row_number}</td><td className="p-2">{r.tracking_number}</td><td className="p-2">{money(r.net_amount)}</td><td className="p-2"><Badge variant="outline">{r.match_status}</Badge></td><td className="p-2">{r.validation_message||"Ready"}</td></tr>)}</tbody></table></div>
        <Button disabled={busy} onClick={()=>void savePreview()}><FileUp className="mr-2 h-4 w-4"/>Save Preview</Button>
      </div>}
    </CardContent></Card>
    <Card><CardHeader><CardTitle>Import History</CardTitle></CardHeader><CardContent className="overflow-x-auto"><table className="w-full min-w-[650px] text-sm"><thead><tr className="border-b text-left"><th className="p-2">File</th><th className="p-2">Transfer Date</th><th className="p-2">Reference</th><th className="p-2">Rows</th><th className="p-2">Status</th><th className="p-2">Action</th></tr></thead><tbody>{imports.map((imp:Row)=><tr key={imp.id} className="border-b"><td className="p-2">{imp.file_name}</td><td className="p-2">{imp.transfer_date}</td><td className="p-2">{imp.transfer_reference||"—"}</td><td className="p-2">{imp.row_count}</td><td className="p-2"><Badge variant="outline">{imp.status}</Badge></td><td className="p-2">{imp.status==="draft"?<Button size="sm" disabled={busy} onClick={()=>void confirm(imp.id)}><CheckCircle2 className="mr-1 h-3 w-3"/>Confirm</Button>:"—"}</td></tr>)}</tbody></table></CardContent></Card>
  </div>;
}
