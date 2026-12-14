import { commerce, confirmed, pixelId, purchase, retailerId, type Context, type Line } from "./shared";

type Browser = Window & {fbq?:(...args:unknown[])=>void;dataLayer?:unknown[]};
const pending = new Map<string,()=>boolean>();
const seen = new Set<string>();
let timer: ReturnType<typeof setTimeout> | undefined;
let route="", view="", search="", visitor="", checkout="";
let attribution:Partial<Context>={};
export function consent() {
  try { return document.cookie.match(/(?:^|; )zi_meta=(yes|no)(?:;|$)/)?.[1]; } catch { return undefined; }
}
function read(key:string) {
  try { if(localStorage.getItem(key)) return localStorage.getItem(key); } catch {}
  try { const value=sessionStorage.getItem(key); if(value) return value; } catch {}
  try { return document.cookie.split("; ").find(c=>c.startsWith(encodeURIComponent(key)+"="))?.split("=")[1]; } catch { return null; }
}
function save(key:string,value:string) {
  try { localStorage.setItem(key,value); return; } catch {}
  try { sessionStorage.setItem(key,value); return; } catch {}
  try { document.cookie=encodeURIComponent(key)+"="+value+"; Path=/; SameSite=Lax; Max-Age=172800"; } catch {}
}
export function context(state?:string):Context|undefined {
  try {
    if(consent()!=="yes") return;
    if(!visitor) {
      visitor=read("zi-visitor") || crypto.randomUUID();
      save("zi-visitor",visitor);
    }
    const params=new URLSearchParams(location.search);
    const tag=(key:string)=>params.get(key)?.match(/^[\w .-]{1,80}$/)?.[0];
    if(tag("utm_source") || tag("utm_campaign")) {
      attribution={source:tag("utm_source"),campaign:tag("utm_campaign")};
      try { sessionStorage.setItem("zi-utm",JSON.stringify(attribution)); } catch {}
    } else {
      try { attribution=JSON.parse(sessionStorage.getItem("zi-utm")||"null") || attribution; } catch {}
    }
    return {...attribution,visitor,checkout:checkout||undefined,state};
  } catch { return; }
}
function flush() {
  timer=undefined;
  for(const [id,send] of pending) if(send()) pending.delete(id);
  if(pending.size) timer=setTimeout(flush,250);
}
function emit(name:string,data:Record<string,unknown>,id?:string,state?:string) {
  try {
    const ctx=context(state);
    if(!ctx || location.pathname.startsWith("/admin")) return;
    const key=id || crypto.randomUUID();
    const marker="zafiro-px-purchase:"+data.order_id;
    if(pending.has(key) || (id && (seen.has(key)||read(marker)))) return;
    const w=window as Browser;
    if(name!=="PageView" && name!=="PaymentFailed") {
      try { (w.dataLayer ||= []).push({event:name,...data,event_id:key}); } catch {}
    }
    if(name!=="Purchase") {
      try {
        void fetch("/api/funnel",{method:"POST",headers:{"Content-Type":"application/json"},keepalive:true,
          body:JSON.stringify({name,id:key,data,ctx,path:location.pathname})}).catch(()=>{});
      } catch {}
    }
    if(name==="PaymentFailed") return;
    let attempts=0;
    const send=()=>{
      if(consent()!=="yes") return true;
      try {
        if(w.fbq) {
          w.fbq("trackSingle",pixelId,name,data,{eventID:key});
          if(id) { seen.add(key); save(marker,"1"); }
          return true;
        }
      } catch {}
      return ++attempts>=40;
    };
    if(!send() && pending.size<100) {
      pending.set(key,send);
      if(!timer) timer=setTimeout(flush,250);
    }
  } catch { /* Analytics must never block navigation. */ }
}
export function pageView(path:string) {
  if(route===path || consent()!=="yes") return;
  route=path;
  emit("PageView",{});
}
export function trackSearch(q:string) {
  if(!q || search===q || consent()!=="yes") return;
  search=q;
  emit("Search",{}); // Free text may contain contact information.
}
export function resetSearch(){search="";}
export function trackViewContent(line:Line) {
  if(view===line.id || consent()!=="yes") return;
  view=line.id;
  emit("ViewContent",{...commerce([{...line,id:retailerId(line.id)}],line.price),content_name:line.name});
}
export function resetView(){view="";}
export function trackAddToCart(line:Line) {
  emit("AddToCart",{...commerce([{...line,id:retailerId(line.id)}],(line.price||0)*line.quantity),content_name:line.name});
}
type Quote={lines:{slug:string;productId:string;price:number;quantity:number}[];total:number};
export function checkoutEvent(name:"InitiateCheckout"|"AddPaymentInfo"|"PaymentFailed",quote:Quote,state?:string) {
  try {
    if(name==="InitiateCheckout") {
      const key="zi-checkout";
      const reload=typeof performance.getEntriesByType==="function" && (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming)?.type==="reload";
      if(!checkout && reload && typeof history!=="undefined" && history.state?.[key]) {
        checkout=history.state[key];
        return;
      }
      checkout=crypto.randomUUID();
      try { history.replaceState({...history.state,[key]:checkout},""); } catch {}
    }
    emit(name,commerce(quote.lines.map(l=>({...l,id:retailerId(l.slug||l.productId)})),quote.total),undefined,state);
  } catch {}
}
export function trackPurchase(order:Parameters<typeof purchase>[0] & Parameters<typeof confirmed>[0]) {
  try {
    if(!confirmed(order)) return;
    const {name,id,data}=purchase(order);
    emit(name,data,id);
  } catch {}
}
