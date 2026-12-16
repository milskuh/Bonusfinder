import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque } from "next/font/google";
import localFont from "next/font/local";
import Image from "next/image";
import Link from "next/link";

// Two faces, both self-hosted by next/font at build (no runtime request, so
// nothing for the CSP to block). Google Sans Flex carries the UI, body and
// prices; it isn't in next/font/google yet, so its Latin variable file (OFL,
// via @fontsource-variable/google-sans-flex) lives in src/fonts. Bricolage
// Grotesque is only for the big page title and the live count beside it. Both
// are wired into the Tailwind theme (globals.css @theme: font-sans, font-display).
const fontSans = localFont({
  src: "../fonts/google-sans-flex-latin-wght.woff2",
  weight: "100 1000",
  variable: "--font-sans-src",
  display: "swap",
});
const fontDisplay = Bricolage_Grotesque({
  subsets: ["latin"],
  axes: ["opsz"],
  variable: "--font-display-src",
  display: "swap",
});
import { ClerkProvider } from "@clerk/nextjs";
import { nlNL } from "@clerk/localizations";
import { shadcn } from "@clerk/ui/themes";
import { Providers } from "./providers";
import { HeaderNav } from "@/components/header-nav";
import { SiteMenu } from "@/components/site-menu";
import { SiteFooter } from "@/components/site-footer";
import { CookieConsent } from "@/components/cookie-consent";
import { APP_NAME, APP_TITLE_DEFAULT, APP_DESCRIPTION, SITE_URL, TITLE_SEPARATOR } from "@/lib/config";
import "./globals.css";

export const metadata: Metadata = {
  // Absolute base for every relative URL Next emits (canonical, Open Graph,
  // Twitter) — without it those resolve to localhost and Google can't index a
  // canonical host.
  metadataBase: new URL(SITE_URL),
  alternates: { canonical: "/" },
  title: {
    default: APP_TITLE_DEFAULT,
    template: `%s${TITLE_SEPARATOR}${APP_NAME}`,
  },
  description: APP_DESCRIPTION,
  applicationName: APP_NAME,
  // Favicon (src/app/icon.svg), apple-icon.png and the PWA manifest
  // (src/app/manifest.ts) are wired via App Router file conventions, so Next
  // injects their <link> tags automatically — none are declared here. The
  // manifest carries the 192/512 install icons + brand theme colour.
  openGraph: {
    title: APP_TITLE_DEFAULT,
    description: APP_DESCRIPTION,
    siteName: APP_NAME,
    type: "website",
    locale: "nl_NL",
  },
  twitter: {
    card: "summary_large_image",
    title: APP_TITLE_DEFAULT,
    description: APP_DESCRIPTION,
  },
};

// Tint the mobile browser chrome to match the page background in each scheme
// (Next injects the matching <meta name="theme-color"> tags). The PWA install
// colour lives separately in the manifest (src/app/manifest.ts).
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#0e5236" },
    { media: "(prefers-color-scheme: dark)", color: "#0e5236" },
  ],
};

// Apply the saved theme — or the OS colour-scheme when it's "system"/unset —
// before first paint, so the design tokens (globals.css) and every `dark:`
// utility resolve without a light→dark flash. <ThemeProvider> (providers.tsx)
// keeps it in sync and drives the header toggle afterwards. Runs inline
// (pre-hydration); <html suppressHydrationWarning> keeps React from complaining
// about the class it can't see server-side.
const themeScript = `(function(){try{var s=localStorage.getItem('theme');var m=window.matchMedia('(prefers-color-scheme: dark)').matches;document.documentElement.classList.toggle('dark',s==='dark'||((s===null||s==='system')&&m))}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="nl" suppressHydrationWarning className={`${fontSans.variable} ${fontDisplay.variable}`}>
      <body className="min-h-screen bg-background font-sans text-foreground antialiased">
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        {/* App default language is Dutch, so the Clerk sign-in/up UI is
            localized to NL to match (English strings otherwise). */}
        <ClerkProvider localization={nlNL} appearance={{ theme: shadcn }}>
          <Providers>
            {/* The top bar: dark brand green, the logo in its white "on green"
                version, the menu and the account controls. The page's own title
                band (offers-feed.tsx) sits right under it. */}
            <header className="relative z-40 bg-brand-dark text-white">
              {/* Full width with the old site's side padding: the logo sits at the
                left edge, the account controls at the right edge. */}
              <div className="flex h-14 items-center justify-between gap-2 px-3 sm:h-[3.75rem] sm:px-6">
                <div className="flex min-w-0 items-center gap-2 lg:gap-6">
                  <Link
                    href="/"
                    aria-label={`${APP_NAME} home`}
                    className="inline-flex shrink-0 items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-brand-dark"
                  >
                    {/* Icon only below sm, and between lg and xl, where the four
                        menu items need the room. */}
                    <Image
                      src="/brand/checkdebonus-icon-on-green.svg"
                      alt=""
                      width={32}
                      height={32}
                      priority
                      unoptimized
                      className="block size-8 sm:hidden lg:block xl:hidden"
                    />
                    <Image
                      src="/brand/checkdebonus-logo-on-green.svg"
                      alt=""
                      width={193}
                      height={26}
                      priority
                      unoptimized
                      className="hidden h-[26px] w-auto sm:block lg:hidden xl:block"
                    />
                  </Link>
                  <SiteMenu />
                </div>
                <HeaderNav />
              </div>
            </header>
            {children}
            <SiteFooter />
            {/* Cookie banner + consent-gated GA4 (loads only after opt-in).
                Inside <Providers> so it can read the language context. */}
            <CookieConsent />
          </Providers>
        </ClerkProvider>
      </body>
    </html>
  );
}
