"use client";
import { ProductSheetNotice } from "@/components/shop/product-sheet";

export default function Error({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ProductSheetNotice title="Couldn’t load this product" onRetry={reset}>Check your connection and try again.</ProductSheetNotice>;
}
