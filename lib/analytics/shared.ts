export const pixelId = process.env.NEXT_PUBLIC_META_PIXEL_ID || "1843181940374293";
let ids: Record<string,string> = {};
try { ids = JSON.parse(process.env.NEXT_PUBLIC_META_RETAILER_IDS || "{}") ?? {}; } catch {}
export function retailerId(slug: string) {
  return typeof ids[slug] === "string" && ids[slug].trim() || slug;
}
export type Context = { visitor:string; checkout?:string; source?:string; campaign?:string; state?:string };
export type Line = { id:string; quantity:number; price?:number; name?:string };
export function commerce(lines:Line[], value?:number) {
  return {
    content_type:"product", currency:"INR", value,
    contents:lines.map(({id,quantity,price})=>({id,quantity,item_price:price})),
    content_ids:lines.map(l=>l.id),
    num_items:lines.reduce((sum,l)=>sum+l.quantity,0)
  };
}
export function confirmed(o:{status:string;paymentMethod:string;paymentStatus:string}) {
  return ["processing","paid","shipped","out_for_delivery","delivered","completed"].includes(o.status)
    && (o.paymentStatus==="paid" || (o.paymentMethod==="cod" && o.paymentStatus==="pending" && o.status!=="paid"));
}
export function purchase(o:{orderNumber:string;total:number;items:{retailerId?:string;productId:string;quantity:number;price:number}[]}) {
  return {id:"purchase-"+o.orderNumber, name:"Purchase", data:{
    ...commerce(o.items.map(i=>({id:i.retailerId || i.productId,quantity:i.quantity,price:i.price})),o.total),
    order_id:o.orderNumber
  }};
}
