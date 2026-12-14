// An icon per product category, for a card whose photo is missing: the
// placeholder then says what kind of product it is instead of "broken image".
import {
  Apple,
  Baby,
  Beef,
  BeerOff,
  Candy,
  Carrot,
  Coffee,
  Croissant,
  CupSoda,
  Egg,
  Fish,
  GlassWater,
  Leaf,
  type LucideIcon,
  Milk,
  Package,
  PawPrint,
  Pill,
  ShoppingBasket,
  Snowflake,
  Soup,
  SprayCan,
  Sunrise,
  Wheat,
  Wine,
} from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  GROENTE: Carrot,
  FRUIT: Apple,
  VLEES: Beef,
  VIS: Fish,
  VEGETARISCH: Leaf,
  ZUIVEL: Milk,
  EIEREN: Egg,
  KAAS: Milk, // no cheese icon; dairy is the nearest
  BROOD_BANKET: Croissant,
  DRANKEN: GlassWater,
  ALCOHOL: Wine,
  ALCOHOLVRIJ: BeerOff,
  SODA: CupSoda,
  KOFFIE: Coffee,
  PASTA_RIJST: Wheat,
  MAALTIJDEN: Soup,
  SNACKS_SNOEP: Candy,
  DIEPVRIES: Snowflake,
  HOUDBAAR: Package,
  ONTBIJT: Sunrise,
  DROGISTERIJ: Pill,
  HUISHOUDEN: SprayCan,
  BABY_KIND: Baby,
  HUISDIER: PawPrint,
};

export function CategoryIcon({ category, className }: { category: string; className?: string }) {
  const Icon = ICONS[category] ?? ShoppingBasket;
  return <Icon className={className} aria-hidden strokeWidth={1.5} />;
}
