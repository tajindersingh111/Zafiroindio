import { guarded } from "@/lib/auth/guard";
import { prisma } from "@/lib/db/prisma";
import type { FunnelRow } from "@/lib/analytics/server";

const day=86400000;
function summarize(rows:FunnelRow[]) {
  const unique=(name?:string)=>new Set(rows.filter(r=>!name||r.name===name).map(r=>r.visitor)).size;
  const count=(name:string)=>rows.filter(r=>r.name===name).length;
  const orders=rows.filter(r=>r.name==="Purchase");
  const started=rows.filter(r=>r.name==="InitiateCheckout" && r.checkout);
  const paid=new Set(orders.map(r=>r.checkout));
  const completed=started.filter(r=>paid.has(r.checkout)).length;
  const rate=(n:number,d:number)=>d?(100*n/d).toFixed(1)+"%":"—";
  return {"Unique visitors":unique(),"Product views":count("ViewContent"),"Add to carts":count("AddToCart"),
    "Checkouts initiated":started.length,"Payment attempts":count("AddPaymentInfo"),"Failed payments":count("PaymentFailed"),
    "Successful orders":orders.length,"Abandoned checkouts":started.filter(r=>Date.now()-r.time>=day && !paid.has(r.checkout)).length,
    "Conversion":rate(unique("Purchase"),unique()),"Checkout completion":rate(completed,started.length),
    "Revenue":orders.reduce((sum,r)=>sum+r.value,0).toLocaleString("en-IN",{style:"currency",currency:"INR"})};
}
async function get(req:Request) {
  const params=new URL(req.url).searchParams;
  const date=(key:string)=>Date.parse(params.get(key)+"T00:00:00+05:30");
  const start=date("from"), end=date("to")+day;
  if(!(start<end)) return Response.json({error:"Invalid dates"},{status:400});
  const docs=await prisma.document.findMany({where:{collection:"funnel",createdAt:{gte:new Date(start),lt:new Date(end)}},select:{data:true}});
  const rows=docs.map(d=>d.data as unknown as FunnelRow);
  const states=new Map(rows.filter(r=>r.checkout&&r.state).map(r=>[r.checkout,r.state]));
  function groups(key:"ids"|"state"|"device"|"source"|"campaign") {
    const map=new Map<string,FunnelRow[]>();
    for(const r of rows) {
      const labels=key==="ids"?r.ids:[(key==="state"?r.state||states.get(r.checkout):r[key])||"Unknown"];
      for(const label of new Set(labels)) {
        if(!map.has(label)) map.set(label,[]);
        map.get(label)!.push(r);
      }
    }
    return Array.from(map,([label,list])=>{
      const s=summarize(list);
      return [label,s["Unique visitors"],s["Product views"],s["Successful orders"],s.Conversion];
    }).sort((a,b)=>Number(b[1])-Number(a[1]));
  }
  return Response.json({summary:rows.length?summarize(rows):null,groups:{
    Product:groups("ids"),State:groups("state"),Device:groups("device"),"UTM source":groups("source"),"UTM campaign":groups("campaign")
  }},{headers:{"Cache-Control":"private, no-store"}});
}
export const GET=guarded(get);
