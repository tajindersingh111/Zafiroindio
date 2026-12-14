import { createHash } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import type { Order } from "@/lib/db/types";
import { INDIAN_STATES } from "@/lib/checkout/states";
import { confirmed, pixelId, purchase, type Context } from "./shared";

const tag=z.string().regex(/^[\w .-]{1,80}$/).optional();
export const contextSchema=z.object({
  visitor:z.uuid(),checkout:z.uuid().optional(),source:tag,campaign:tag,state:z.enum(INDIAN_STATES).optional()
});
export function optedIn(req:Request) {
  return /(?:^|;\s*)zi_meta=yes(?:;|$)/.test(req.headers.get("cookie")||"");
}
export function capture(req:Request,raw:unknown) {
  const parsed=contextSchema.safeParse(raw);
  if(!optedIn(req)||!parsed.success) return;
  const cookies=req.headers.get("cookie")||"";
  return {ctx:parsed.data,ua:(req.headers.get("user-agent")||"").slice(0,500),
    fbp:cookies.match(/(?:^|;\s*)_fbp=(fb\.\d+\.\d+\.\d+)(?:;|$)/)?.[1],
    fbc:cookies.match(/(?:^|;\s*)_fbc=(fb\.\d+\.\d+\.[\w.-]{1,500})(?:;|$)/)?.[1]};
}
export type Attribution=NonNullable<ReturnType<typeof capture>>;
const hash=(s:string)=>createHash("sha256").update(s).digest("hex");
export function matching(email="",phone="") {
  const em=email.trim().toLowerCase();
  const digits=phone.replace(/\D/g,"").replace(/^0+/,"");
  const ph=digits.length===10?"91"+digits:digits;
  return {em:em?[hash(em)]:undefined,ph:/^\d{11,15}$/.test(ph)?[hash(ph)]:undefined};
}
export type FunnelRow=Context & {name:string;device:string;ids:string[];value:number;time:number};
type EventInput={id:string;name:string;data:{value?:number;content_ids?:string[]}};
export async function record(event:EventInput,a:Attribution,path:string,order?:Order) {
  try {
    const {id,name,data}=event;
    const {ctx,ua,fbp,fbc}=a;
    const time=order ? Date.parse(order.createdAt) || Date.now() : Date.now();
    const row:FunnelRow={...ctx,name,time,ids:data.content_ids||[],value:data.value||0,
      device:/ipad|tablet/i.test(ua)?"Tablet":/mobile|android/i.test(ua)?"Mobile":ua?"Desktop":"Unknown"};
    const saved=await prisma.document.createMany({data:[{collection:"funnel",id,data:row}],skipDuplicates:true});
    const token=process.env.META_CAPI_ACCESS_TOKEN;
    if(!saved.count || !token || name==="PaymentFailed") return;
    const body=JSON.stringify({data:[{event_id:id,event_name:name,event_time:Math.floor(time/1000),
      event_source_url:"https://zafiroindio.com"+path,action_source:"website",custom_data:data,
      user_data:{external_id:[hash(ctx.visitor)],client_user_agent:ua,fbp,fbc,
        ...matching(order?.customerEmail,order?.customerPhone)}}],test_event_code:process.env.META_TEST_EVENT_CODE||undefined});
    for(let attempt=0;attempt<3;attempt++) {
      if(attempt) await new Promise(resolve=>setTimeout(resolve,300*2**attempt));
      try {
        const version=process.env.META_GRAPH_VERSION||"v24.0";
        const res=await fetch("https://graph.facebook.com/"+version+"/"+pixelId+"/events",{
          method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
          body,signal:AbortSignal.timeout(3500),redirect:"error"});
        if(res.ok) return;
        if(res.status<500 && res.status!==429) break;
      } catch {}
    }
    console.warn("Meta delivery exhausted",name);
  } catch { console.warn("Funnel event unavailable"); }
}
export async function recordPurchase(order:Order,a?:Attribution) {
  if(a && confirmed(order)) await record(purchase(order),a,"/order-success",order);
}
