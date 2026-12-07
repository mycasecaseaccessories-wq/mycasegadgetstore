import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

/** Public order lookup by phone and order_no. No auth required. */
export const trackOrders = createServerFn({ method: "POST" })
  .inputValidator((input: { phone: string; orderNo: string }) =>
    z
      .object({
        phone: z.string().trim().min(7).max(32),
        orderNo: z.string().trim().min(1).max(20).regex(/^[0-9]+$/, "Enter a valid order number").refine(value => Number.isSafeInteger(Number(value)) && Number(value) > 0, "Enter a valid order number"),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const q = supabaseAdmin
      .from("orders")
      .select(
        "id, order_no, status, payment_status, total, created_at, items:order_items(id, product_name, quantity, line_total, fulfillment_type, estimated_arrival, deposit_required, fulfillment:preorder_fulfillments(status, shipping_provider, tracking_number, shipped_at, delivered_at), shortage_resolutions:preorder_shortage_resolutions(id, status, resolution_type, shortage_quantity, refund_amount, alternative_product_name, alternative_variant, customer_note))",
      )
      .eq("customer_phone", data.phone)
      .eq("order_no", Number(data.orderNo));
    const { data: rows, error } = await q.order("created_at", { ascending: false }).limit(20);
    if (error) throw new Error(error.message);
    return { orders: rows ?? [] };
  });
