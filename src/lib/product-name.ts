// The name to show for a product in the current language. In English, a
// translated name comes in two parts (see src/scrapers/translate.ts): the brand
// or product line, kept as written in the Dutch name (Product.nameBrand), and
// the product in English (Product.nameEn). The UI shows the brand first, in a
// softer color. Dutch, or English without a translation, shows `name` as is.

export interface NamedProduct {
  name: string;
  nameEn?: string | null;
  nameBrand?: string | null;
}

export interface DisplayName {
  /** The brand part, shown in a softer color; null when there is none. */
  brand: string | null;
  /** The product part. */
  name: string;
  /** Both parts as one string, for alt text, titles and sorting. */
  full: string;
}

export function displayName(p: NamedProduct, locale: string): DisplayName {
  if (locale === "en" && p.nameEn) {
    const brand = p.nameBrand || null;
    return { brand, name: p.nameEn, full: brand ? `${brand} ${p.nameEn}` : p.nameEn };
  }
  return { brand: null, name: p.name, full: p.name };
}
