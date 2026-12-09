// The page itself is a client component and can't export metadata.
import { noIndexMetadata } from "@/lib/seo";

export const metadata = noIndexMetadata("Mijn mandje");

export default function BasketLayout({ children }: { children: React.ReactNode }) {
  return children;
}
