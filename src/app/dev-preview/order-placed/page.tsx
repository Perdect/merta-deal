import { notFound } from "next/navigation";
import { OrderPlacedSplash } from "@/components/shop/order-placed-splash";

/** A promised time this many minutes from now (fixture only). */
function inMinutes(m: number) { return new Date(Date.now() + m * 60_000).toISOString(); }

/** Development only: the post-checkout confirmation with fixture data, so the design can be checked without placing an order. */
export default async function Page({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { state } = await searchParams;
  const confirmed = state !== "pending";
  return (
    <OrderPlacedSplash
      orderId="preview"
      orderNumber="MD2611001072"
      confirmed={confirmed}
      label="Home"
      addressLine="11, AAdil, Sadar Bazaar, Merta City"
      promisedAt={confirmed ? inMinutes(34) : null}
      total={4159}
      paymentMethod={state === "paid" ? "upi" : "cod"}
      paid={state === "paid"}
      itemCount={5}
      savings={confirmed ? 312 : 0}
      items={[
        { name: "Fortune Sunlite Refined Sunflower Oil 1 L", image_url: null, quantity: 2 },
        { name: "Aashirvaad Atta 5 kg", image_url: null, quantity: 1 },
        { name: "Tata Salt 1 kg", image_url: null, quantity: 1 },
        { name: "Parle-G Biscuits", image_url: null, quantity: 3 },
        { name: "Amul Butter 100 g", image_url: null, quantity: 1 },
      ]}
    />
  );
}
