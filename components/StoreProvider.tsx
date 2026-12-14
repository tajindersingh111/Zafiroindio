"use client";
import {createContext,useContext,useEffect,useMemo,useRef,useState} from "react";
import { trackAddToCart } from "@/lib/analytics/pixel";
import {Product} from "@/lib/data";
import { priceFor } from "@/lib/variation-price";

type CartItem={product:Product;qty:number;size:string;color:string};

type Store={
  cart:CartItem[];
  wishlist:string[];
  add:(p:Product,size:string,color:string,quantity?:number)=>void;
  remove: (slug: string, size?: string, color?: string) => void;
  setQty: (slug: string, qty: number, size?: string, color?: string) => void;
  clearCart: () => void;
  toggleWish: (slug: string) => void;
  cartCount: number;
  subtotal: number;
  /**
   * False until the cart has been read back from localStorage. Anything that acts on an empty cart
   * (checkout redirecting to /cart, for instance) must wait for this, or it fires on the first
   * render when the cart only *looks* empty.
   */
  cartReady: boolean;
};

const C = createContext<Store | null>(null);
export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [cart, setCart] = useState<CartItem[]>([]);
  const [wishlist, setWishlist] = useState<string[]>([]);

  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    try {
      // Re-price saved lines from their own size: carts saved before the size-price fix still hold
      // the stale product-level figure (a 3 × 5 ft rug at ₹999 that checkout charges ₹1,499).
      const saved: CartItem[] = JSON.parse(localStorage.getItem("zafiro-cart") || "[]");
      setCart(
        Array.isArray(saved)
          ? saved.map((x) => (x?.product?.variations?.length ? { ...x, product: { ...x.product, ...priceFor(x.product, x.size, x.color) } } : x))
          : []
      );
      setWishlist(JSON.parse(localStorage.getItem("zafiro-wishlist") || "[]"));
    } catch {}
    setIsLoaded(true);
  }, []);

  useEffect(() => {
    if (!isLoaded) return;
    try {
      localStorage.setItem("zafiro-cart", JSON.stringify(cart));
    } catch {}
  }, [cart, isLoaded]);

  useEffect(() => {
    if (!isLoaded) return;
    try {
      localStorage.setItem("zafiro-wishlist", JSON.stringify(wishlist));
    } catch {}
  }, [wishlist, isLoaded]);

  const additions = useRef<CartItem[]>([]);
  useEffect(() => {
    for (const item of additions.current.splice(0)) {
      if (cart.some(x => x.product.slug === item.product.slug && x.size === item.size && x.color === item.color && x.qty >= item.qty)) {
        trackAddToCart({id:item.product.slug, name:item.product.name, price:item.product.price, quantity:item.qty});
      }
    }
  }, [cart]);

  const add = (product: Product, size: string, color: string, quantity = 1) => {
    additions.current.push({product,size,color,qty:quantity});
    setCart(c => {
      const i = c.findIndex(x => x.product.slug === product.slug && x.size === size && x.color === color);
      if (i >= 0) {
        const n = [...c];
        n[i] = { ...n[i], qty: n[i].qty + quantity };
        return n;
      }
      return [...c, { product, qty: quantity, size, color }];
    });
  };

  const remove = (slug: string, size?: string, color?: string) =>
    setCart(c =>
      c.filter(
        x =>
          !(
            x.product.slug === slug &&
            (!size || x.size === size) &&
            (!color || x.color === color)
          )
      )
    );

  const setQty = (slug: string, qty: number, size?: string, color?: string) =>
    setCart(c =>
      qty < 1
        ? c.filter(
            x =>
              !(
                x.product.slug === slug &&
                (!size || x.size === size) &&
                (!color || x.color === color)
              )
          )
        : c.map(x =>
            x.product.slug === slug &&
            (!size || x.size === size) &&
            (!color || x.color === color)
              ? { ...x, qty }
              : x
          )
    );
 const clearCart=()=>setCart([]);
 const toggleWish=(slug:string)=>setWishlist(w=>w.includes(slug)?w.filter(x=>x!==slug):[...w,slug]);

 const value=useMemo(()=>({
   cart,
   wishlist,
   add,
   remove,
   setQty,
   clearCart,
   toggleWish,
   cartCount:cart.reduce((a,x)=>a+x.qty,0),
   subtotal:cart.reduce((a,x)=>a+x.product.price*x.qty,0),
   cartReady:isLoaded
 }),[cart,wishlist,isLoaded]);

 return <C.Provider value={value}>{children}</C.Provider>
}
export const useStore=()=>{const c=useContext(C);if(!c)throw new Error("useStore must be inside StoreProvider");return c};

