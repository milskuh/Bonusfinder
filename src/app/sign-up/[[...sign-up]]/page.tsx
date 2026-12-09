import { SignUp } from "@clerk/nextjs";
import { noIndexMetadata } from "@/lib/seo";

export const metadata = noIndexMetadata("Registreren");

export default function SignUpPage() {
  return (
    <div className="flex min-h-screen items-center justify-center">
      <SignUp />
    </div>
  );
}
