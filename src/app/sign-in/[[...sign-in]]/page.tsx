import { SignIn } from "@clerk/nextjs";
import { noIndexMetadata } from "@/lib/seo";

export const metadata = noIndexMetadata("Inloggen");

export default function SignInPage() {
  return (
    <div className="flex min-h-screen items-center justify-center">
      <SignIn />
    </div>
  );
}
