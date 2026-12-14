"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { consent, context, pageView } from "@/lib/analytics/pixel";
import { pixelId } from "@/lib/analytics/shared";

type Pixel = ((...args:unknown[])=>void) & {
  queue:unknown[][]; callMethod?:(...args:unknown[])=>void; loaded:boolean; version:string; push?:Pixel;
};
let initialized=false;
async function start() {
  const w=window as Window & {fbq?:Pixel;_fbq?:Pixel};
  const visitor=context()?.visitor;
  if(initialized || !visitor) return;
  initialized=true;
  try {
    const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(visitor));
    const external_id=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
    if(consent()!=="yes") return;
    if(!w.fbq) {
      const pixel:Pixel=Object.assign(function(...args:unknown[]) {
        if(pixel.callMethod) pixel.callMethod(...args);
        else pixel.queue.push(args);
      },{queue:[] as unknown[][],loaded:true,version:"2.0"});
      pixel.push=pixel;
      w.fbq=w._fbq=pixel;
      const script=document.createElement("script");
      script.async=true;
      script.src="https://connect.facebook.net/en_US/fbevents.js";
      document.head.appendChild(script);
    }
    w.fbq("set","autoConfig",false,pixelId);
    w.fbq("init",pixelId,{external_id});
  } catch { initialized=false; }
}
export default function MetaPixelPageView() {
  const pathname=usePathname();
  const [ask,setAsk]=useState(false);
  useEffect(()=>{
    if(pathname.startsWith("/admin")) return;
    function report() {
      if(consent()==="yes") {
        void start();
        pageView(pathname);
      }
    }
    const preferences=()=>setAsk(true);
    window.addEventListener("zi-preferences",preferences);
    const timeout=setTimeout(()=>setAsk(!consent()),0);
    report();
    window.addEventListener("zi-opt-in",report);
    return ()=>{clearTimeout(timeout);window.removeEventListener("zi-preferences",preferences);window.removeEventListener("zi-opt-in",report);};
  },[pathname]);
  function choose(value:string) {
    try {
      document.cookie="zi_meta="+value+"; Path=/; SameSite=Lax; Max-Age=15552000";
      if(value==="yes") window.dispatchEvent(new Event("zi-opt-in"));
      else if(initialized) window.location.reload();
    } catch {}
    setAsk(false);
  }
  if(pathname.startsWith("/admin")) return null;
  return <>
    {ask && <aside aria-label="Advertising preferences" style={{position:"fixed",bottom:12,left:12,zIndex:9999,maxWidth:"min(420px, 94vw)",background:"#12192c",color:"white",padding:18,fontSize:14}}>
      Allow store analytics and Meta ad measurement? We share browsing and purchase events, cookie identifiers and hashed checkout email and phone with Meta. You can change this in Ad preferences.
      <div className="flex gap-5 mt-3"><button onClick={()=>choose("yes")} className="btn gold">Allow</button><button onClick={()=>choose("no")}>Decline</button></div>
    </aside>}
  </>;
}
