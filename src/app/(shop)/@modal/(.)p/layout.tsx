import { ProductSheet } from "@/components/shop/product-sheet";

/**
 * The product sheet's shell. A layout, so it stays in place (no second slide-up, no flash) while the product
 * inside it loads, and while one product in the sheet replaces another.
 */
export default function ProductSheetLayout({ children }: { children: React.ReactNode }) {
  return <ProductSheet>{children}</ProductSheet>;
}
