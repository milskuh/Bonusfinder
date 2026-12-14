// src/scrapers/image-check.ts
// Checks the product photos a scrape sends before persist.ts stores them.
//
// A store's feed can name a photo that isn't on its server (seen 2026-12-14:
// Hoogvliet listed static.hoogvliet.nl/ecom/promoties/2026-50/202650216.jpg,
// which answered 404, and the card showed the "no image" icon). So every photo
// link is requested once per scrape, and an offer takes the first of its
// candidates (the store's photo, then any fallbacks the scraper sends) that is
// not known to be dead. A dead link then never replaces a working photo.
//
// Only a clear answer counts as dead: 404/410, or a 2xx that is a web page or
// JSON instead of an image. A timeout, a 5xx or a refused request is "unknown"
// and the link is kept: one bad night at a store's CDN must not wipe its photos.
// For the same reason, when most of a store's links look dead the check is
// distrusted and nothing is dropped (see `trustChecks`).

export type ImageState = "ok" | "dead" | "unknown";
export type ImageProbe = (url: string) => Promise<ImageState>;

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
const TIMEOUT_MS = 10_000;

/** What one HTTP answer says about a photo link. */
export function classifyResponse(status: number, contentType: string | null): ImageState {
  if (status === 404 || status === 410) return "dead";
  if (status >= 200 && status < 300) {
    const type = (contentType ?? "").toLowerCase();
    // An error page served with 200 ("soft 404"), or an API error body.
    if (type.startsWith("text/") || type.includes("json")) return "dead";
    return "ok";
  }
  return "unknown";
}

/**
 * Requests one photo link: HEAD first, and a one-byte ranged GET when the
 * server doesn't answer HEAD properly (some CDNs refuse it).
 */
export async function probeImage(url: string, fetchImpl: typeof fetch = fetch): Promise<ImageState> {
  const ask = async (method: "HEAD" | "GET") => {
    const res = await fetchImpl(url, {
      method,
      redirect: "follow",
      headers: { "User-Agent": USER_AGENT, ...(method === "GET" && { Range: "bytes=0-0" }) },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // Don't download the photo: only the status and type matter.
    await res.body?.cancel().catch(() => {});
    return res;
  };
  try {
    let res = await ask("HEAD");
    if (res.status === 403 || res.status === 405 || res.status === 501) res = await ask("GET");
    return classifyResponse(res.status, res.headers.get("content-type"));
  } catch {
    return "unknown";
  }
}

/** Checks each distinct link once, a few at a time. */
export async function checkImages(
  urls: Iterable<string>,
  probe: ImageProbe = (u) => probeImage(u),
  concurrency = 8,
): Promise<Map<string, ImageState>> {
  const todo = [...new Set(urls)];
  const states = new Map<string, ImageState>();
  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      const url = todo[next++];
      states.set(url, await probe(url));
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, todo.length) }, worker));
  return states;
}

/**
 * Whether a store's results can be believed. When more than half of at least
 * ten links come back dead, the likelier story is that the store blocked us or
 * changed its CDN, not that its photos are gone: drop nothing then.
 */
export function trustChecks(states: Map<string, ImageState>): boolean {
  const dead = [...states.values()].filter((s) => s === "dead").length;
  return states.size < 10 || dead <= states.size / 2;
}

/**
 * Picks each offer's photo from its candidate links (the store's photo first,
 * then fallbacks). The first links are checked together with `also` (photos
 * already stored, to learn whether they died); fallbacks only for offers whose
 * first link is dead, so a normal night costs one request per offer.
 */
export async function resolveImages(
  lists: string[][],
  also: string[] = [],
  probe?: ImageProbe,
): Promise<{ picked: (string | null)[]; states: Map<string, ImageState>; trusted: boolean }> {
  const firsts = lists.map((l) => l[0]).filter((u): u is string => !!u);
  const states = await checkImages([...firsts, ...also], probe);
  if (!trustChecks(states)) {
    return { picked: lists.map((l) => l[0] ?? null), states: new Map(), trusted: false };
  }
  const more = lists.filter((l) => l[0] && states.get(l[0]) === "dead").flatMap((l) => l.slice(1));
  for (const [url, state] of await checkImages(more.filter((u) => !states.has(u)), probe)) states.set(url, state);
  return { picked: lists.map((l) => pickImage(l, states)), states, trusted: true };
}

/** The first candidate that is not known to be dead, or null when none is left. */
export function pickImage(
  candidates: (string | null | undefined)[],
  states: Map<string, ImageState>,
): string | null {
  for (const url of candidates) {
    if (url && states.get(url) !== "dead") return url;
  }
  return null;
}
