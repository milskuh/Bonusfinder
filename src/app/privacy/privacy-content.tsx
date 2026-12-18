"use client";

// Bilingual (NL/EN) privacy policy body. Rendered client-side so it follows the
// site's language toggle (useLang). The long-form legal text lives here rather
// than in the i18n dictionary (which is for UI microcopy). This is an
// AVG/GDPR-oriented template grounded in what the app actually processes —
// Clerk auth, favourites/basket in our database, consent-gated Google Analytics,
// and IP-based rate limiting. Review with legal counsel before relying on it.
// The controller's identity comes from OWNER in config.ts; a value that is still
// missing there is left out here rather than shown as a placeholder.
import Link from "next/link";
import { useLang } from "@/components/language-provider";
import { openCookieSettings } from "@/components/cookie-consent";
import { APP_NAME, APP_NAME_IN_TEXT, OWNER, PRIVACY_UPDATED } from "@/lib/config";

const CONTROLLER = {
  legalName: OWNER.legalName ?? APP_NAME,
  email: OWNER.contactEmail,
  kvk: OWNER.kvk,
  country: OWNER.country,
};

const updated = new Date(`${PRIVACY_UPDATED}T12:00:00Z`);
const LAST_UPDATED = {
  nl: updated.toLocaleDateString("nl-NL", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }),
  en: updated.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }),
};

// Sub-processors the app relies on. Kept in one list so both language versions
// (and future audits) stay in sync with the actual stack.
const PROCESSORS = [
  { name: "Clerk", role: { nl: "authenticatie & accountbeheer", en: "authentication & account management" }, region: "VS / US" },
  // The database runs in AWS eu-west-1 (the pooler host in DATABASE_URL).
  { name: "Supabase", role: { nl: "databasehosting", en: "database hosting" }, region: "EU (Ierland / Ireland)" },
  { name: "Vercel", role: { nl: "hosting van de applicatie & CDN", en: "application hosting & CDN" }, region: "VS / US" },
  { name: "Google (Google Analytics 4)", role: { nl: "websitestatistieken (alleen na toestemming)", en: "website analytics (only after consent)" }, region: "VS / US" },
  // TODO(eigenaar): bevestig of Upstash in productie gebruikt wordt en in welke
  // regio; zo niet, haal deze regel weg.
  { name: "Upstash", role: { nl: "rate limiting (indien geconfigureerd)", en: "rate limiting (if configured)" }, region: "–" },
];

/** The contact address as a mailto link. */
function Email({ address }: { address: string }) {
  return (
    <a href={`mailto:${address}`} className="font-medium text-foreground underline underline-offset-2">
      {address}
    </a>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-xl font-semibold tracking-tight text-foreground">{title}</h2>
      <div className="mt-3 space-y-3 text-sm leading-relaxed text-muted-foreground">{children}</div>
    </section>
  );
}

function ProcessorTable({ locale }: { locale: "nl" | "en" }) {
  const head = locale === "nl"
    ? { p: "Partij", r: "Rol", loc: "Locatie" }
    : { p: "Party", r: "Role", loc: "Location" };
  return (
    <div className="overflow-x-auto">
      <table className="mt-2 w-full border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-border text-foreground">
            <th className="py-2 pr-4 font-semibold">{head.p}</th>
            <th className="py-2 pr-4 font-semibold">{head.r}</th>
            <th className="py-2 font-semibold">{head.loc}</th>
          </tr>
        </thead>
        <tbody>
          {PROCESSORS.map((p) => (
            <tr key={p.name} className="border-b border-border/60">
              <td className="py-2 pr-4 font-medium text-foreground">{p.name}</td>
              <td className="py-2 pr-4">{p.role[locale]}</td>
              <td className="py-2">{p.region}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CookieTable({ locale }: { locale: "nl" | "en" }) {
  const rows = locale === "nl"
    ? [
        ["Sessiecookie (Clerk)", "Essentieel", "Houdt je ingelogd. Kan niet worden uitgezet.", "Sessie / max. enkele weken"],
        ["cookie-consent (localStorage)", "Essentieel", "Onthoudt je cookiekeuze.", "Tot je hem wist"],
        ["theme, locale (localStorage)", "Essentieel", "Onthoudt je thema- en taalvoorkeur.", "Tot je ze wist"],
        ["cdb-favorites (localStorage)", "Essentieel", "De producten die je zonder account met het hartje bewaart (alleen product-id's, max. 200).", "Tot je inlogt (dan gaan ze naar je account) of hem wist"],
        ["cdb-basket (localStorage)", "Essentieel", "De producten en aantallen in je mandje zonder account (alleen product-id's, max. 100 regels).", "Tot je inlogt (dan gaan ze naar je account) of hem wist"],
        ["Google Analytics (_ga e.d.)", "Analytisch (toestemming)", "Meet websitegebruik. Alleen na 'Accepteren'.", "Tot 2 jaar"],
      ]
    : [
        ["Session cookie (Clerk)", "Essential", "Keeps you signed in. Cannot be turned off.", "Session / up to a few weeks"],
        ["cookie-consent (localStorage)", "Essential", "Remembers your cookie choice.", "Until you clear it"],
        ["theme, locale (localStorage)", "Essential", "Remembers your theme & language preference.", "Until you clear it"],
        ["cdb-favorites (localStorage)", "Essential", "The products you save with the heart without an account (product ids only, up to 200).", "Until you log in (they then move to your account) or clear it"],
        ["cdb-basket (localStorage)", "Essential", "The products and quantities in your basket without an account (product ids only, up to 100 lines).", "Until you log in (they then move to your account) or clear it"],
        ["Google Analytics (_ga etc.)", "Analytics (consent)", "Measures site usage. Only after 'Accept'.", "Up to 2 years"],
      ];
  const head = locale === "nl"
    ? ["Naam", "Type", "Doel", "Bewaartermijn"]
    : ["Name", "Type", "Purpose", "Retention"];
  return (
    <div className="overflow-x-auto">
      <table className="mt-2 w-full border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-border text-foreground">
            {head.map((h) => (
              <th key={h} className="py-2 pr-4 font-semibold">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r[0]} className="border-b border-border/60">
              <td className="py-2 pr-4 font-medium text-foreground">{r[0]}</td>
              <td className="py-2 pr-4">{r[1]}</td>
              <td className="py-2 pr-4">{r[2]}</td>
              <td className="py-2">{r[3]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function PrivacyContent() {
  const { locale } = useLang();

  if (locale === "en") {
    return (
      <article className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
        <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">Privacy policy</h1>
        <p className="mt-2 text-sm text-muted-foreground">Last updated: {LAST_UPDATED.en}</p>

        <p className="mt-6 text-sm leading-relaxed text-muted-foreground">
          {APP_NAME} aggregates public supermarket offers in one place. We aim to
          collect as little personal data as possible. This policy explains what we
          process, why, on what legal basis, and the rights you have under the GDPR
          (in the Netherlands: the AVG).
        </p>

        <Section title="1. Who we are">
          <p>
            The controller for the processing described here is{" "}
            <strong className="text-foreground">{CONTROLLER.legalName}</strong> ({CONTROLLER.country})
            {CONTROLLER.kvk ? <>, Chamber of Commerce number {CONTROLLER.kvk}</> : null}.
            {CONTROLLER.email ? (
              <> You can reach us at <Email address={CONTROLLER.email} />.</>
            ) : null}
          </p>
        </Section>

        <Section title="2. What data we process">
          <ul className="list-disc space-y-2 pl-5">
            <li><strong className="text-foreground">Account data</strong> — if you create an account, our authentication provider Clerk processes your email address, a securely hashed password, and any profile details you provide (or that Google shares if you use Google sign-in). We only store an opaque account identifier in our own database.</li>
            <li><strong className="text-foreground">Favourites &amp; basket</strong> — the products and quantities you save, linked to your account. Without an account, favourites and basket are kept only in your browser (localStorage, keys <code>cdb-favorites</code> and <code>cdb-basket</code>); to show them with today&apos;s deals and work out the cheapest stores, their product ids and quantities are sent to our server and not stored there. When you log in, they move to your account and are removed from your browser.</li>
            <li><strong className="text-foreground">Usage &amp; analytics</strong> — only if you accept analytics cookies, Google Analytics collects usage data (pages viewed, device/browser, interactions, approximate location from your IP).</li>
            <li><strong className="text-foreground">Technical &amp; security data</strong> — your IP address and request metadata are processed transiently to rate-limit and protect the service against abuse, and appear in our hosting provider&apos;s server logs.</li>
            <li><strong className="text-foreground">Preferences</strong> — your theme, language and cookie choice are stored locally in your browser (localStorage), not on our servers.</li>
          </ul>
          <p>We do not sell your data, and we do not use it for advertising or profiling.</p>
        </Section>

        <Section title="3. Purposes and legal bases">
          <ul className="list-disc space-y-2 pl-5">
            <li><strong className="text-foreground">Providing the service</strong> (accounts, favourites, basket) — performance of a contract / our legitimate interest in offering the features you request.</li>
            <li><strong className="text-foreground">Analytics</strong> — your consent (which you can withdraw at any time).</li>
            <li><strong className="text-foreground">Security &amp; availability</strong> (rate limiting, abuse prevention, logging) — our legitimate interest in keeping the service safe and running.</li>
          </ul>
        </Section>

        <Section title="4. Cookies and local storage">
          <p>Essential cookies/storage are always set; analytics cookies are only set after you accept them. You can change or withdraw your choice at any time.</p>
          <CookieTable locale="en" />
          <p>
            <button onClick={openCookieSettings} className="font-medium text-brand underline underline-offset-2">
              Manage cookie settings
            </button>
          </p>
        </Section>

        <Section title="5. Who we share data with">
          <p>We share personal data only with the processors that run this service, under data-processing agreements and only as needed:</p>
          <ProcessorTable locale="en" />
        </Section>

        <Section title="6. International transfers">
          <p>Some processors are located outside the European Economic Area (e.g. in the United States). Where that is the case, transfers are safeguarded by appropriate measures such as the EU Standard Contractual Clauses and/or an adequacy decision.</p>
        </Section>

        <Section title="7. How long we keep data">
          <p>Account data is kept until you delete your account; favourites and basket items until you remove them or delete your account; analytics data per Google&apos;s retention settings (see the cookie table); security logs are kept only briefly.</p>
        </Section>

        <Section title="8. Security">
          <p>Traffic is encrypted with HTTPS (with HSTS). Access to your saved data is authenticated and scoped to your own account, and passwords are handled and hashed by our authentication provider — we never see or store them in plain text.</p>
        </Section>

        <Section title="9. Your rights">
          <p>You have the right to access, rectify, erase, restrict or object to processing of your personal data, and to data portability. Where processing is based on consent, you can withdraw it at any time.{CONTROLLER.email ? <> To exercise these rights, contact us at <Email address={CONTROLLER.email} />.</> : null} You can delete your account from your account settings.</p>
          <p>You also have the right to lodge a complaint with the Dutch Data Protection Authority (Autoriteit Persoonsgegevens, <a href="https://autoriteitpersoonsgegevens.nl" target="_blank" rel="noopener noreferrer" className="text-brand underline underline-offset-2">autoriteitpersoonsgegevens.nl</a>).</p>
        </Section>

        <Section title="10. Links to supermarkets and product images">
          <p>Deals link out to supermarket websites, and product images are loaded directly from supermarkets&apos; servers, which may receive your IP address as part of loading an image. Those third parties&apos; own privacy policies apply to what they do with it.</p>
        </Section>

        <Section title="11. Children">
          <p>This service is not directed at children under 16 and we do not knowingly collect their personal data.</p>
        </Section>

        <Section title="12. Changes to this policy">
          <p>We may update this policy. The date at the top reflects the latest version; significant changes will be highlighted where appropriate.</p>
        </Section>

        {CONTROLLER.email && (
          <Section title="13. Contact">
            <p>Questions about this policy or your data? Email <Email address={CONTROLLER.email} />.</p>
          </Section>
        )}

        <p className="mt-10 text-sm">
          <Link href="/" className="font-medium text-brand underline underline-offset-2">← Back to {APP_NAME_IN_TEXT}</Link>
        </p>
      </article>
    );
  }

  // Dutch (default)
  return (
    <article className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">Privacybeleid</h1>
      <p className="mt-2 text-sm text-muted-foreground">Laatst bijgewerkt: {LAST_UPDATED.nl}</p>

      <p className="mt-6 text-sm leading-relaxed text-muted-foreground">
        {APP_NAME} bundelt openbare supermarktaanbiedingen op één plek. We
        verzamelen zo min mogelijk persoonsgegevens. Dit beleid legt uit welke
        gegevens we verwerken, waarom, op welke grondslag, en welke rechten je hebt
        onder de AVG.
      </p>

      <Section title="1. Wie zijn wij">
        <p>
          De verwerkingsverantwoordelijke voor de hier beschreven verwerking is{" "}
          <strong className="text-foreground">{CONTROLLER.legalName}</strong> ({CONTROLLER.country})
          {CONTROLLER.kvk ? <>, KvK-nummer {CONTROLLER.kvk}</> : null}.
          {CONTROLLER.email ? (
            <> Je kunt ons bereiken via <Email address={CONTROLLER.email} />.</>
          ) : null}
        </p>
      </Section>

      <Section title="2. Welke gegevens we verwerken">
        <ul className="list-disc space-y-2 pl-5">
          <li><strong className="text-foreground">Accountgegevens</strong> — als je een account aanmaakt, verwerkt onze authenticatiedienst Clerk je e-mailadres, een veilig versleuteld (gehasht) wachtwoord en eventuele profielgegevens die je opgeeft (of die Google deelt als je met Google inlogt). In onze eigen database slaan we alleen een niet-herleidbare account-identifier op.</li>
          <li><strong className="text-foreground">Favorieten &amp; mandje</strong> — de producten en aantallen die je bewaart, gekoppeld aan je account. Zonder account staan favorieten en mandje alleen in je browser (localStorage, sleutels <code>cdb-favorites</code> en <code>cdb-basket</code>); om ze met de acties van nu te tonen en de goedkoopste winkels te berekenen, gaan de product-id&apos;s en aantallen naar onze server, die ze niet bewaart. Log je in, dan gaan ze naar je account en verdwijnen ze uit je browser.</li>
          <li><strong className="text-foreground">Gebruik &amp; statistieken</strong> — alleen als je analytische cookies accepteert, verzamelt Google Analytics gebruiksgegevens (bekeken pagina&apos;s, apparaat/browser, interacties, globale locatie op basis van je IP-adres).</li>
          <li><strong className="text-foreground">Technische &amp; beveiligingsgegevens</strong> — je IP-adres en verzoekgegevens worden kortstondig verwerkt om de dienst te beschermen tegen misbruik (rate limiting) en komen voor in de serverlogs van onze hostingpartij.</li>
          <li><strong className="text-foreground">Voorkeuren</strong> — je thema-, taal- en cookiekeuze worden lokaal in je browser bewaard (localStorage), niet op onze servers.</li>
        </ul>
        <p>We verkopen je gegevens niet en gebruiken ze niet voor advertenties of profilering.</p>
      </Section>

      <Section title="3. Doeleinden en grondslagen">
        <ul className="list-disc space-y-2 pl-5">
          <li><strong className="text-foreground">Het leveren van de dienst</strong> (account, favorieten, mandje) — uitvoering van een overeenkomst / ons gerechtvaardigd belang om de gevraagde functies aan te bieden.</li>
          <li><strong className="text-foreground">Statistieken</strong> — jouw toestemming (die je altijd kunt intrekken).</li>
          <li><strong className="text-foreground">Beveiliging &amp; beschikbaarheid</strong> (rate limiting, misbruikpreventie, logging) — ons gerechtvaardigd belang om de dienst veilig en werkend te houden.</li>
        </ul>
      </Section>

      <Section title="4. Cookies en lokale opslag">
        <p>Essentiële cookies/opslag worden altijd geplaatst; analytische cookies alleen nadat je ze accepteert. Je kunt je keuze op elk moment wijzigen of intrekken.</p>
        <CookieTable locale="nl" />
        <p>
          <button onClick={openCookieSettings} className="font-medium text-brand underline underline-offset-2">
            Cookie-instellingen beheren
          </button>
        </p>
      </Section>

      <Section title="5. Met wie we gegevens delen">
        <p>We delen persoonsgegevens alleen met de verwerkers die deze dienst laten draaien, onder verwerkersovereenkomsten en alleen voor zover nodig:</p>
        <ProcessorTable locale="nl" />
      </Section>

      <Section title="6. Doorgifte buiten de EER">
        <p>Sommige verwerkers bevinden zich buiten de Europese Economische Ruimte (bijvoorbeeld in de Verenigde Staten). Als dat het geval is, wordt de doorgifte beschermd met passende maatregelen zoals de EU-modelcontractbepalingen (SCC&apos;s) en/of een adequaatheidsbesluit.</p>
      </Section>

      <Section title="7. Hoe lang we gegevens bewaren">
        <p>Accountgegevens bewaren we tot je je account verwijdert; favorieten en mandje tot je ze verwijdert of je account opheft; statistiekgegevens volgens de bewaarinstellingen van Google (zie de cookietabel); beveiligingslogs bewaren we slechts kort.</p>
      </Section>

      <Section title="8. Beveiliging">
        <p>Verkeer is versleuteld met HTTPS (met HSTS). Toegang tot je bewaarde gegevens is beveiligd en beperkt tot je eigen account, en wachtwoorden worden door onze authenticatiedienst afgehandeld en gehasht — wij zien of bewaren ze nooit in leesbare vorm.</p>
      </Section>

      <Section title="9. Jouw rechten">
        <p>Je hebt het recht op inzage, rectificatie, verwijdering, beperking en bezwaar tegen de verwerking van je persoonsgegevens, en op gegevensoverdraagbaarheid. Als de verwerking op toestemming berust, kun je die altijd intrekken.{CONTROLLER.email ? <> Wil je deze rechten uitoefenen, neem dan contact op via <Email address={CONTROLLER.email} />.</> : null} Je kunt je account verwijderen via je accountinstellingen.</p>
        <p>Je hebt ook het recht om een klacht in te dienen bij de Autoriteit Persoonsgegevens (<a href="https://autoriteitpersoonsgegevens.nl" target="_blank" rel="noopener noreferrer" className="text-brand underline underline-offset-2">autoriteitpersoonsgegevens.nl</a>).</p>
      </Section>

      <Section title="10. Links naar supermarkten en productafbeeldingen">
        <p>Aanbiedingen verwijzen naar websites van supermarkten, en productafbeeldingen worden rechtstreeks van de servers van supermarkten geladen, die daarbij je IP-adres kunnen ontvangen. Op wat zij daarmee doen is hun eigen privacybeleid van toepassing.</p>
      </Section>

      <Section title="11. Kinderen">
        <p>Deze dienst is niet gericht op kinderen jonger dan 16 jaar en we verzamelen niet bewust hun persoonsgegevens.</p>
      </Section>

      <Section title="12. Wijzigingen in dit beleid">
        <p>We kunnen dit beleid bijwerken. De datum bovenaan geeft de meest recente versie weer; belangrijke wijzigingen lichten we waar nodig toe.</p>
      </Section>

      {CONTROLLER.email && (
        <Section title="13. Contact">
          <p>Vragen over dit beleid of je gegevens? Mail naar <Email address={CONTROLLER.email} />.</p>
        </Section>
      )}

      <p className="mt-10 text-sm">
        <Link href="/" className="font-medium text-brand underline underline-offset-2">← Terug naar {APP_NAME_IN_TEXT}</Link>
      </p>
    </article>
  );
}
