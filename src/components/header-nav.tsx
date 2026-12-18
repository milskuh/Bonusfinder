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
import { Heart, ShoppingCart } from "lucide-react";
import { useLang, LanguageToggle } from "@/components/language-provider";
import { ThemeToggle } from "@/components/theme-provider";

// Clerk's default buttons render as bare ~24px text links; our own children give
// them a proper padded tap target (and a brand CTA for sign-up).
// White on the dark-green top bar; sign-up is the one filled (white) button.
const loginClass =
  "inline-flex min-h-9 items-center rounded-lg px-2 text-[13px] font-medium text-white transition-colors hover:bg-white/10 sm:min-h-10 sm:px-3 sm:text-sm";
const signupClass =
  "inline-flex min-h-9 items-center rounded-lg bg-white px-2.5 text-[13px] font-semibold text-brand-dark transition-colors hover:bg-white/90 sm:min-h-10 sm:px-4 sm:text-sm";
const linkClass =
  "inline-flex min-h-10 items-center rounded-lg px-2.5 text-sm text-white/85 transition-colors hover:bg-white/10 hover:text-white";
// Signed out, favorites and basket are icon links like the theme toggle: next to
// the sign-in buttons there is no room for two words (they overlapped the logo
// or the desktop menu at 640 and 1024 px).
const iconLinkClass =
  "hidden size-10 place-items-center rounded-lg border border-white/25 text-white transition-colors hover:bg-white/10 md:grid";

export function HeaderNav() {
  const { t } = useLang();
  return (
    <nav className="flex items-center gap-1 sm:gap-2">
      <ThemeToggle />
      <LanguageToggle />
      {/* SignedIn/SignedOut render nothing until Clerk's script has loaded, which
          is after first paint. Without a stand-in the header grew by the width
          of these two buttons once Clerk arrived, the menu wrapped, and the whole
          page jumped down (CLS 0.22). Until then, the signed-out links and the
          same two buttons as plain links to the sign-in and sign-up pages hold
          their place; they also work when Clerk is slow or blocked. */}
      <ClerkLoading>
        <SignedOutLinks />
        <a href="/sign-in" rel="nofollow" className={loginClass}>
          {t("auth.login")}
        </a>
        <a href="/sign-up" rel="nofollow" className={signupClass}>
          {t("auth.signup")}
        </a>
      </ClerkLoading>
      <SignedIn>
        <a href="/favorites" className={linkClass}>
          {t("nav.favorites")}
        </a>
        <a href="/basket" className={linkClass}>
          {t("nav.basket")}
        </a>
      </SignedIn>
      <SignedOut>
        <SignedOutLinks />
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

/**
 * Favorites and basket work signed out too (kept in this browser), so their
 * links are there before signing in: from 768 px as icons in the header, below
 * that in the menu (site-menu.tsx).
 */
function SignedOutLinks() {
  const { t } = useLang();
  return (
    <>
      <a href="/favorites" className={iconLinkClass} aria-label={t("nav.favorites")} title={t("nav.favorites")}>
        <Heart className="size-4" aria-hidden />
      </a>
      <a href="/basket" className={iconLinkClass} aria-label={t("nav.basket")} title={t("nav.basket")}>
        <ShoppingCart className="size-4" aria-hidden />
      </a>
    </>
  );
}
