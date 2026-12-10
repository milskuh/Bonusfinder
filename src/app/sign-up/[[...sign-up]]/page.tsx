import { SignUp } from "@clerk/nextjs";
import { accountPageMetadata } from "@/lib/indexability";

export const metadata = accountPageMetadata("Registreren");

export default function SignUpPage() {
  return (
    <div className="flex min-h-screen items-center justify-center">
      <SignUp />
    </div>
  );
}
