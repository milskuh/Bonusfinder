-- Whole-word search setup for Product.searchWords (SEARCH_REDESIGN.md §4.2,
-- SEARCH_SWITCH_PLAN.md). Run it AFTER `prisma migrate deploy` has added the
-- "searchTerms" and "searchWords" columns:
--
--   npm run db:search-setup
--
-- It is idempotent, so re-running it is safe. It leaves today's searchVector,
-- its trigger and its index (prisma/fts_setup.sql) alone.
--
-- What a product can be found by: whole words of its search terms (weight A), of
-- its name and English name (B) and of its brand (C). Words are folded exactly as
-- searchWords() in src/lib/search/match.ts folds them, so the site and the eval
-- agree word for word: accents dropped (NFD, then the combining marks
-- U+0300–U+036F removed), apostrophes dropped ("Tony's" = "tonys"), lowercase,
-- and anything that isn't a letter or digit splits words. No stemming: the
-- 'simple' config keeps "chocolade" as "chocolade".

-- 1. Fold a piece of text into space-separated search words.
CREATE OR REPLACE FUNCTION public.search_fold(t text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = '' AS $$
  SELECT regexp_replace(
    lower(regexp_replace(regexp_replace(normalize(coalesce(t, ''), NFD), '[\u0300-\u036f]', '', 'g'), '[''’`]', '', 'g')),
    '[^[:alnum:]]+', ' ', 'g')
$$;

-- 2. A product's whole-word index, with the weights the ranking reads.
CREATE OR REPLACE FUNCTION public.product_search_words(terms text[], name text, name_en text, brand text) RETURNS tsvector
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = '' AS $$
  SELECT setweight(to_tsvector('simple', public.search_fold(array_to_string(terms, ' '))), 'A')
      || setweight(to_tsvector('simple', public.search_fold(coalesce(name, '') || ' ' || coalesce(name_en, ''))), 'B')
      || setweight(to_tsvector('simple', public.search_fold(brand)), 'C')
$$;

-- 3. Keep it current on insert and whenever one of its inputs changes.
CREATE OR REPLACE FUNCTION public.product_search_words_update() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW."searchWords" := public.product_search_words(NEW."searchTerms", NEW."name", NEW."nameEn", NEW."brand");
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS product_search_words_trigger ON "Product";
CREATE TRIGGER product_search_words_trigger
  BEFORE INSERT OR UPDATE OF "name", "nameEn", "brand", "searchTerms" ON "Product"
  FOR EACH ROW EXECUTE FUNCTION public.product_search_words_update();

-- 4. GIN index for fast whole-word matching.
CREATE INDEX IF NOT EXISTS "Product_searchWords_idx" ON "Product" USING GIN ("searchWords");

-- 5. Fill every row that isn't current yet. Only "searchWords" is set, so neither
--    this trigger nor today's searchVector trigger fires.
UPDATE "Product"
SET "searchWords" = public.product_search_words("searchTerms", "name", "nameEn", "brand")
WHERE "searchWords" IS DISTINCT FROM public.product_search_words("searchTerms", "name", "nameEn", "brand");
