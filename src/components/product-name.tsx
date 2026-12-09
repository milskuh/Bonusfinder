import { displayName, type NamedProduct } from "@/lib/product-name";

/**
 * A product's name in the current language. An English name with a brand part
 * shows the brand first in a softer color: "Soupy Fresh soup".
 */
export function ProductName({ product, locale }: { product: NamedProduct; locale: string }) {
  const { brand, name } = displayName(product, locale);
  return (
    <>
      {brand && <span className="font-normal text-muted-foreground">{brand} </span>}
      {name}
    </>
  );
}
