import { SignIn } from "@clerk/nextjs";
import { accountPageMetadata } from "@/lib/indexability";

export const metadata = accountPageMetadata("Inloggen");

export default function SignInPage() {
  return (
    <div className="flex min-h-screen items-center justify-center">
      <SignIn />
    </div>
  );
}
