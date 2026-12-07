import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";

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
    const { data: result, error } = await (supabase.rpc as any)("track_preorder_order", {
      p_phone: data.phone,
      p_order_no: Number(data.orderNo),
    });
    if (error) throw new Error(error.message);
    return result ?? { orders: [] };
  });
