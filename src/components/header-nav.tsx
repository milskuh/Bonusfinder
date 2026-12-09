"use client";

// Header navigation. Client component so it can read the language context
// (translated "Favorites" label) and host the NL/EN toggle. Clerk's auth
// controls render fine inside a client component.
import {
  ClerkLoading,
  SignedIn,
  SignedOut,
  SignInButton,
  SignUpButton,
  UserButton,
} from "@clerk/nextjs";
import { useLang, LanguageToggle } from "@/components/language-provider";
import { ThemeToggle } from "@/components/theme-provider";

// Clerk's default buttons render as bare ~24px text links; our own children give
// them a proper padded tap target (and a brand CTA for sign-up).
const loginClass =
  "inline-flex items-center rounded-md px-2.5 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground sm:px-3";
const signupClass =
  "inline-flex items-center rounded-md bg-brand px-2.5 py-2 text-sm font-medium text-white transition-colors hover:bg-brand/90 sm:px-3";

export function HeaderNav() {
  const { t } = useLang();
  return (
    <nav className="flex items-center gap-1.5 sm:gap-3">
      <ThemeToggle />
      <LanguageToggle />
      {/* SignedIn/SignedOut render nothing until Clerk's script has loaded, which
          is after first paint. Without a stand-in the header grew by the width
          of these two buttons once Clerk arrived, the menu wrapped, and the whole
          page jumped down (CLS 0.22). Until then, the same two buttons as plain
          links to the sign-in and sign-up pages hold their place; they also work
          when Clerk is slow or blocked. */}
      <ClerkLoading>
        <a href="/sign-in" rel="nofollow" className={loginClass}>
          {t("auth.login")}
        </a>
        <a href="/sign-up" rel="nofollow" className={signupClass}>
          {t("auth.signup")}
        </a>
      </ClerkLoading>
      <SignedIn>
        <a
          href="/favorites"
          className="inline-flex items-center rounded-md px-2.5 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          {t("nav.favorites")}
        </a>
        <a
          href="/basket"
          className="inline-flex items-center rounded-md px-2.5 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          {t("nav.basket")}
        </a>
      </SignedIn>
      <SignedOut>
        <SignInButton mode="modal">
          <button className={loginClass}>{t("auth.login")}</button>
        </SignInButton>
        <SignUpButton mode="modal">
          <button className={signupClass}>{t("auth.signup")}</button>
        </SignUpButton>
      </SignedOut>
      <SignedIn>
        <UserButton />
      </SignedIn>
    </nav>
  );
}
