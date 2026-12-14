import { after } from "next/server";
import { z } from "zod";
import { capture, record } from "@/lib/analytics/server";
import { isSameOrigin } from "@/lib/auth/customer";
import { rateLimit } from "@/lib/security/rate-limit";
import { commerce } from "@/lib/analytics/shared";

const schema=z.object({
  name:z.enum(["PageView","ViewContent","Search","AddToCart","InitiateCheckout","AddPaymentInfo","PaymentFailed"]),
  id:z.uuid(),ctx:z.unknown(),path:z.string().max(240).regex(/^\/[\w/%.-]*$/),
  data:z.object({value:z.number().min(0).max(1e9).optional(),
    contents:z.array(z.object({id:z.string().min(1).max(200),quantity:z.int().positive().max(10000),
      item_price:z.number().nonnegative().optional()})).max(100).optional()})
});
export async function POST(req:Request) {
  if(!isSameOrigin(req)||Number(req.headers.get("content-length"))>32000) return new Response(null,{status:403});
  const limited=await rateLimit(req,"funnel",{windowMs:60000,maxRequests:120});
  if(limited) return limited;
  const parsed=schema.safeParse(await req.json().catch(()=>null));
  if(!parsed.success) return new Response(null,{status:400});
  const {name,id,data,ctx,path}=parsed.data;
  const a=capture(req,ctx);
  if(!a) return new Response(null,{status:403});
  const payload=data.contents?commerce(data.contents.map(l=>({...l,price:l.item_price})),data.value):{};
  after(()=>record({name,id,data:payload},a,path));
  return new Response(null,{status:202});
}
