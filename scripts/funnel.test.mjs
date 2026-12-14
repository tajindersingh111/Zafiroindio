import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";

// Compile isolated project modules with fake network, database, storage and gateway boundaries.
const require=createRequire(import.meta.url);
function load(file,imports={},globals={}) {
  const js=ts.transpileModule(readFileSync(file+(file.endsWith("Provider")?".tsx":".ts"),"utf8"),{
    compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
  }).outputText;
  const exports={};
  const resolve=k=>imports[k]??(k.startsWith("@/")?load(k.slice(2),imports,globals):require(k));
  new Function("exports","require",...Object.keys(globals),js)(exports,resolve,...Object.values(globals));
  return exports;
}
const env={NEXT_PUBLIC_META_RETAILER_IDS:'{"rose":"catalog-17"}',META_CAPI_ACCESS_TOKEN:"mock"};
const shared=load("lib/analytics/shared",{},{process:{env}});
const order={status:"processing",paymentMethod:"cod",paymentStatus:"pending",orderNumber:"ZI-1",total:245,
  items:[{retailerId:shared.retailerId("rose"),productId:"internal",price:100,quantity:2}]};
function browser() {
  const calls=[],requests=[],timers=[];
  const blocked={getItem(){throw Error()},setItem(){throw Error()}};
  const window={},document={get cookie(){return this.value??"zi_meta=yes";},set cookie(v){if(v.startsWith("zi_meta="))this.value=v;}};
  const pixel=load("lib/analytics/pixel",{"./shared":shared},{
    document,window,location:{pathname:"/checkout",search:""},localStorage:blocked,sessionStorage:blocked,
    setTimeout:fn=>timers.push(fn),fetch:async(_,opts)=>requests.push(JSON.parse(opts.body))
  });
  return {pixel,window,document,calls,requests,timers,init:()=>{window.fbq=(...args)=>calls.push(args);}};
}
test("late initialization, duplicate callbacks, blocked storage, SPA and GTM",()=>{
  const b=browser();
  b.pixel.pageView("/"); b.pixel.pageView("/");
  b.pixel.trackPurchase(order); b.pixel.trackPurchase(order);
  assert.equal(b.calls.length,0);
  b.timers.shift()(); b.init(); b.timers.shift()();
  b.pixel.trackPurchase(order); b.pixel.pageView("/cart");
  assert.deepEqual(b.calls.map(c=>c[2]),["PageView","Purchase","PageView"]);
  assert.equal(b.window.dataLayer.length,1);
  assert.equal(b.calls[1][4].eventID,"purchase-ZI-1");
  assert.equal(b.calls[1][3].value,245);
  assert.equal(b.calls[1][3].contents[0].quantity,2);
});
test("retry expires without marking purchase, refresh uses session fallback",()=>{
  const b=browser();
  b.pixel.trackPurchase(order);
  for(let i=0;i<45&&b.timers.length;i++) b.timers.shift()();
  assert.equal(b.timers.length,0);
  b.init(); b.pixel.trackPurchase(order);
  assert.equal(b.calls.length,1);
  const store=new Map();
  const globals={window:b.window,document:b.document,location:{pathname:"/",search:""},
    sessionStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)}};
  for(let i=0;i<2;i++) load("lib/analytics/pixel",{"./shared":shared},globals).trackPurchase(order);
  assert.equal(b.calls.length,2);
});
test("no consent or unconfirmed order produces no purchase",()=>{
  const b=browser(); b.init();
  for(const status of ["pending_payment","failed","cancelled","payment_pending","on_hold","refunded"])
    b.pixel.trackPurchase({...order,status});
  b.pixel.trackPurchase({...order,paymentMethod:"razorpay"});
  b.pixel.trackPurchase({...order,paymentStatus:"failed"});
  b.document.cookie="zi_meta=no"; b.pixel.trackPurchase(order);
  assert.equal(b.calls.length,0);
});
test("catalogue IDs and unique actions match browser and server",async()=>{
  const b=browser(); b.init();
  const line={id:"rose",slug:"rose",price:100,quantity:2};
  b.pixel.trackViewContent(line);
  b.pixel.trackAddToCart(line); b.pixel.trackAddToCart(line);
  for(const name of ["InitiateCheckout","AddPaymentInfo"]) b.pixel.checkoutEvent(name,{lines:[line],total:245});
  b.pixel.trackPurchase(order);
  assert.equal(new Set(b.calls.map(c=>c[4].eventID)).size,6);
  for(const c of b.calls) assert.deepEqual(c[3].content_ids,["catalog-17"]);
  const saved=new Set(),sent=[];
  const server=load("lib/analytics/server",{"./shared":shared,"@/lib/db/prisma":{prisma:{document:{
    createMany:async({data:[{id}]})=>({count:saved.has(id)?0:Number(Boolean(saved.add(id)))})
  }}}},{process:{env},fetch:async(_,options)=>{sent.push(JSON.parse(options.body).data[0]);return {ok:true};}});
  const a={ctx:b.requests[0].ctx,ua:"test"};
  for(const r of b.requests) await server.record(r,a,r.path);
  await server.recordPurchase(order,a); await server.recordPurchase(order,a);
  assert.deepEqual(sent.map(e=>[e.event_name,e.event_id]),b.calls.map(c=>[c[2],c[4].eventID]));
  assert.deepEqual(server.matching(" A@Example.com ","09876543210"),server.matching("a@example.com","+91 9876543210"));
  assert.equal(server.matching("a@example.com").em[0].length,64);
});
test("Razorpay failure, authorization, short payment, capture and replay",async()=>{
  let payment,created=0;
  const api=load("lib/checkout/confirm",{"@/lib/db/store":{getDoc:async()=>order},
    "@/lib/orders/create":{createDirectOrder:async()=>{created++;return {status:"created",order};}},
    "@/lib/payments/razorpay":{fetchRazorpayPayment:async()=>payment,toPaise:n=>n*100},
    "@/lib/checkout/session":{updatePaymentSession:async()=>{}}});
  const session={status:"pending",customer:{},snapshot:{total:245},razorpayOrderId:"gateway"};
  for(const [status,amount,expected] of [["failed",0,"failed"],["authorized",24500,"pending"],["captured",1,"failed"],["captured",24500,"confirmed"]]){
    payment={id:"pay",order_id:"gateway",status,amount};
    assert.equal((await api.confirmRazorpayPayment(session,"pay","handshake")).status,expected);
  }
  await api.confirmRazorpayPayment({...session,orderId:"1"},"pay","webhook");
  assert.equal(created,1);
});
test("Buy Now survives disabled session storage without replacing cart",()=>{
  const api=load("lib/checkout/buy-now");
  const items=[{productId:"rose",qty:2}];
  api.stashBuyNow(items); assert.deepEqual(api.readBuyNow(),items);
  api.clearBuyNow(); assert.equal(api.readBuyNow(),null);
});
test("selected variation, shipping, COD and coupon calculations",async()=>{
  const {priceFor}=load("lib/variation-price");
  assert.equal(priceFor({price:50,variations:[{price:100,attributes:{Size:"L"}}]},"L","").price,100);
  const {calculateShippingAndCodFee}=load("lib/shipping/calculator");
  const lines=[{productId:"a",price:100,quantity:2}];
  const params={items:lines,productsMap:new Map(),storeSettings:{defaultShippingFee:35,freeShippingMinOrder:500,defaultCodFee:10}};
  assert.equal(calculateShippingAndCodFee({...params,paymentMethod:"cod"}).codFee,10);
  assert.equal(calculateShippingAndCodFee({...params,paymentMethod:"razorpay"}).baseShippingCost,35);
  const {validateCoupon}=load("lib/checkout/coupon",{"@/lib/db/prisma":{prisma:{$queryRaw:async()=>[{data:{type:"percent",amount:10}}]}}});
  assert.equal((await validateCoupon({lines,code:"test"})).discount,20);
});

test("cart hydration, Quick Add, multiple units, quantity changes and removal",()=>{
  const hooks=[],events=[];
  let index=0,effects=[];
  const react={
    createContext:()=>({Provider:"provider"}),
    useState(initial){
      const i=index++;
      hooks[i]??=initial;
      return [hooks[i],v=>{hooks[i]=typeof v==="function"?v(hooks[i]):v;}];
    },
    useRef(initial){return hooks[index++]??={current:initial};},
    useMemo:fn=>fn(),
    useEffect(fn,deps){
      const i=index++;
      if(!hooks[i] || deps.some((v,j)=>v!==hooks[i][j])) effects.push(fn);
      hooks[i]=deps;
    }
  };
  const {StoreProvider}=load("components/StoreProvider",{react,"react/jsx-runtime":{jsx:(_,props)=>props.value},
    "@/lib/analytics/pixel":{trackAddToCart:e=>events.push(e)}});
  function render(){
    index=0; effects=[];
    const cart=StoreProvider({});
    effects.forEach(fn=>fn());
    return cart;
  }
  const p={slug:"rose",price:100};
  render(); render().add(p,"L","red");
  assert.equal(events.length,0);
  assert.equal(render().cartCount,1);
  render().add(p,"L","red",2);
  assert.equal(render().subtotal,300);
  render().setQty("rose",2,"L","red");
  assert.equal(render().cartCount,2);
  render().remove("rose","L","red");
  assert.equal(render().cartCount,0);
  assert.deepEqual(events.map(e=>e.quantity),[1,2]);
});

test("checkout endpoint creates confirmed COD once and freezes online basket until payment",async()=>{
  const sessions=[],orders=[];
  const api=load("app/api/checkout/create/route",{
    "next/server":{NextResponse:Response},"@/lib/analytics/server":{capture:()=>undefined},
    "@/lib/auth/customer":{isSameOrigin:()=>true,getCustomerSession:async()=>null},
    "@/lib/security/rate-limit":{rateLimit:async()=>null},"@/lib/pricing":{},
    "@/lib/checkout/quote":{buildCheckoutQuote:async()=>({pricedLines:order.items,total:245,codAvailable:true})},
    "@/lib/orders/create":{buildOrderItems:l=>l,createDirectOrder:async o=>{orders.push(o);return {status:"created",order};}},
    "@/lib/checkout/session":{newCheckoutRef:()=>"mock",createPaymentSession:async s=>sessions.push(s)},
    "@/lib/payments/razorpay":{isRazorpayConfigured:()=>true,getPublicRazorpayKeyId:()=>"fake",
      createRazorpayOrder:async()=>({id:"gateway",amount:24500,currency:"INR"})}
  });
  for(const paymentMethod of ["cod","razorpay"]){
    const res=await api.POST({json:async()=>({paymentMethod,source:"buy-now",items:[{productId:"rose",qty:2}],
      shipping:{firstName:"Test",phone:"9000000000",address1:"Mock street",city:"Jaipur",state:"Rajasthan",postalCode:"302001"}})});
    assert.equal((await res.json()).mode,paymentMethod);
  }
  assert.equal(orders.length,1);
  assert.equal(orders[0].paymentMethod,"cod");
  assert.equal(sessions[0].status,"completed");
  assert.equal(sessions[1].source,"buy-now");
  assert.equal(sessions[1].status,"pending");
  assert.equal(sessions[1].snapshot.total,245);
});
