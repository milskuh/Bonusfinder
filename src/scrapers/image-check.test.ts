// Unit tests for image-check.ts: which photo links persist.ts keeps. Run with `npm test`.
// No network: probeImage gets a stub fetch, checkImages a stub probe.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkImages, classifyResponse, pickImage, probeImage, resolveImages, trustChecks, type ImageState } from "./image-check";

test("classifyResponse: only a clear answer is dead", () => {
  assert.equal(classifyResponse(200, "image/jpeg"), "ok");
  assert.equal(classifyResponse(206, "image/png"), "ok");
  assert.equal(classifyResponse(200, "application/octet-stream"), "ok");
  assert.equal(classifyResponse(200, null), "ok");
  assert.equal(classifyResponse(404, "text/plain; charset=utf-8"), "dead"); // Hoogvliet, week 50
  assert.equal(classifyResponse(410, null), "dead");
  assert.equal(classifyResponse(200, "text/html"), "dead"); // a soft 404 page
  assert.equal(classifyResponse(200, "application/json"), "dead");
  assert.equal(classifyResponse(502, "application/json"), "unknown"); // Dirk, one night
  assert.equal(classifyResponse(403, null), "unknown");
  assert.equal(classifyResponse(500, null), "unknown");
});

const stubFetch = (answers: Record<string, number>, seen: string[]) =>
  (async (_url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    seen.push(method);
    return new Response(null, { status: answers[method], headers: { "content-type": "image/jpeg" } });
  }) as typeof fetch;

test("probeImage: HEAD, and a ranged GET when HEAD is refused", async () => {
  const seen: string[] = [];
  assert.equal(await probeImage("https://x/a.jpg", stubFetch({ HEAD: 200 }, seen)), "ok");
  assert.deepEqual(seen, ["HEAD"]);

  const seen2: string[] = [];
  assert.equal(await probeImage("https://x/a.jpg", stubFetch({ HEAD: 405, GET: 206 }, seen2)), "ok");
  assert.deepEqual(seen2, ["HEAD", "GET"]);

  assert.equal(await probeImage("https://x/a.jpg", stubFetch({ HEAD: 404 }, [])), "dead");
});

test("probeImage: a network error is unknown, not dead", async () => {
  const failing = (async () => {
    throw new TypeError("fetch failed");
  }) as typeof fetch;
  assert.equal(await probeImage("https://x/a.jpg", failing), "unknown");
});

test("checkImages: each distinct link once", async () => {
  const asked: string[] = [];
  const states = await checkImages(["a", "b", "a", "c"], async (u) => {
    asked.push(u);
    return u === "b" ? "dead" : "ok";
  }, 2);
  assert.deepEqual(asked.sort(), ["a", "b", "c"]);
  assert.equal(states.get("b"), "dead");
  assert.equal(states.size, 3);
});

test("pickImage: the first candidate not known to be dead", () => {
  const states = new Map<string, ImageState>([
    ["promo", "dead"],
    ["product", "ok"],
    ["flaky", "unknown"],
  ]);
  assert.equal(pickImage(["promo", "product"], states), "product");
  assert.equal(pickImage(["flaky", "product"], states), "flaky"); // benefit of the doubt
  assert.equal(pickImage([null, undefined, "promo"], states), null);
  assert.equal(pickImage(["unchecked"], states), "unchecked");
  assert.equal(pickImage([], states), null);
});

test("trustChecks: most of a store's links dead means the check is wrong", () => {
  const of = (dead: number, ok: number) =>
    new Map<string, ImageState>([
      ...Array.from({ length: dead }, (_, i) => [`d${i}`, "dead"] as const),
      ...Array.from({ length: ok }, (_, i) => [`o${i}`, "ok"] as const),
    ]);
  assert.equal(trustChecks(of(2, 159)), true);
  assert.equal(trustChecks(of(120, 40)), false);
  assert.equal(trustChecks(of(3, 2)), true); // too few to judge
});

test("resolveImages: fallbacks only for a dead first link, stored photos checked too", async () => {
  const asked: string[] = [];
  const dead = new Set(["promo216", "old"]);
  const probe = async (u: string): Promise<ImageState> => {
    asked.push(u);
    return dead.has(u) ? "dead" : "ok";
  };
  const { picked, states, trusted } = await resolveImages(
    [["promo215", "product1"], ["promo216", "product2", "product3"], []],
    ["old"],
    probe,
  );
  assert.equal(trusted, true);
  assert.deepEqual(picked, ["promo215", "product2", null]);
  assert.equal(states.get("old"), "dead");
  assert.ok(!asked.includes("product1")); // its promo photo works: no extra request
});

test("resolveImages: an untrusted check keeps every store photo", async () => {
  const lists = Array.from({ length: 12 }, (_, i) => [`p${i}`, `f${i}`]);
  const { picked, trusted } = await resolveImages(lists, [], async () => "dead");
  assert.equal(trusted, false);
  assert.deepEqual(picked, lists.map((l) => l[0]));
});
