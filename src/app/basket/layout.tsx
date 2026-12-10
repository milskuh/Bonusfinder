// The page itself is a client component and can't export metadata.
import { accountPageMetadata } from "@/lib/indexability";

export const metadata = accountPageMetadata("Mijn mandje");

export default function BasketLayout({ children }: { children: React.ReactNode }) {
  return children;
}
