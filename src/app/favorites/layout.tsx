// The page itself is a client component and can't export metadata.
import { noIndexMetadata } from "@/lib/seo";

export const metadata = noIndexMetadata("Mijn favorieten");

export default function FavoritesLayout({ children }: { children: React.ReactNode }) {
  return children;
}
