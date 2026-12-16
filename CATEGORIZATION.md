# Categorisation

How Checkdebonus decides a product's category, what runs when, and how to fix a
wrong category. The design and its reasoning are in `CATEGORIZATION_REDESIGN.md`
(outside the repo); this file is the day-to-day reference.

## How a category is decided

Scrapers collect evidence; they don't decide. For every product the decision
(`src/scrapers/redecide.ts`, the same code for the scrape and `db:recategorize`) is,
first match wins:

| Order | Evidence | `categorySource` |
|---|---|---|
| 1 | A manual pin (`CategoryOverride`, keyed by the product match key) | `manual` |
| 2 | A store label that allows exactly one category (`src/scrapers/taxonomy.ts`) | `source` |
| 3 | The cached classifier result (`ProductClassification`), limited to the categories the store labels allow | `llm` (+ confidence 0.9 / 0.6 / 0.3) |
| 4 | The keyword rules in `categorize.ts`, limited to the same set | `rule` |

- **Store labels can be wrong.** The classifier also runs on products a label
  settles. When it confidently disagrees, or says "not food" under a food label,
  the product goes on the review list (`db:categories:audit -- --review`); a
  confidently non-food product under a food label goes to Overig.
- **A product sold at several stores** combines their labels: the categories all
  of them allow, or all categories any of them allows when they don't overlap
  (then it's on the review list).
- **The keyword rules are frozen.** They are only the fallback for products with
  no label that settles them and no classifier result yet.
  `categorize.frozen.test.ts` fails on any change to them.

## What runs when

All of it in the **Daily scrape** workflow (`.github/workflows/daily-scrape.yml`,
00:17, 06:17 and 12:17 UTC, often hours late):

1. **Scrape** (`npm run db:scrape`). Saves each offer's store label
   (`Offer.storeCategory`) and the product description, then decides the
   category of every product it wrote with the rule above.
2. **Classify new products** (`npm run db:classify`). Sends current products
   without a classifier result to the model in `CLASSIFIER_MODEL`, at most 400 per
   run, stores the results and decides those products again. **Skipped until both
   the `ANTHROPIC_API_KEY` secret and the `CLASSIFIER_MODEL` variable are set**;
   until then new products keep step 1's decision.
3. **Translate new product names** (`npm run db:translate`). Skipped without
   `ANTHROPIC_API_KEY`.

Hoogvliet and Gall & Gall block GitHub's servers and are scraped from home
(`DAILY_SCRAPE.md` §11). Their new products are classified at the next Daily
scrape run.

**Category eval** (`.github/workflows/category-eval.yml`, Mondays 07:23 UTC):
scores the categories the site shows against the labelled test set
(`src/scrapers/classifier/golden-set.json`, 309 products) and puts the report on the
run's summary page. Watch two numbers: overall accuracy, and **non-food in a food
category** (target 0). Read-only; no API key needed.

## Turning on the classifier

1. In the Claude Console, create an API key. Add it in GitHub as the repository
   secret `ANTHROPIC_API_KEY` (Settings → Secrets and variables → Actions →
   Secrets), and to the local `.env` to run the eval below. Translation switches on
   with the secret alone.
2. Pick the model by measuring both on the test set. The eval needs the store
   labels from a dry scrape (no database writes):

   ```bash
   npm run db:scrape -- --dry --dump offers.json
   npm run eval:categories -- --system api --model claude-haiku-5-5  --evidence offers.json --out eval-haiku.md
   npm run eval:categories -- --system api --model claude-sonnet-5-5 --evidence offers.json --out eval-sonnet.md
   ```

   Each run classifies 309 products: a few cents on Haiku, well under a dollar on
   Sonnet. Compare accuracy and non-food-in-food, overall and "held out".
3. Set the winner as the repository variable `CLASSIFIER_MODEL` (Settings →
   Secrets and variables → Actions → Variables): `claude-haiku-5-5` or
   `claude-sonnet-5-5`. From the next run, new products are classified.

`npm run db:classify -- --dry` shows what the next run would send and a rough cost,
without a key and without writing.

## Fixing a wrong category

1. **Look it up:** `npm run db:categories:audit -- --find "<part of the name>"`. It
   shows the stores, labels, allowed categories, how the category was decided, the
   classifier's answer and reason, the fix to use, and the pin key.
2. **Fix it where it was decided:**
   - **`source`** (a store label decided): if the label's mapping is wrong, correct
     its row in `taxonomy.ts` and bump `TAXONOMY_VERSION`. That fixes every
     product under the label.
   - **`llm`** (the classifier decided): sharpen the category in
     `src/scrapers/classifier/definitions.md` or add the product as a worked
     example, and bump `PROMPT_VERSION` in `classify.ts`. Then re-run the affected
     products: `npm run db:classify -- --stale` (see the note below).
   - **A one-off error in a store's data, or anything urgent:** pin it. Add a
     `CategoryOverride` row with the pin key from step 1, the right category and a
     note (for example in Prisma Studio, `npm run db:studio`). A pin wins over
     everything and survives every scrape.
   - **Never add a keyword** to `categorize.ts`: the rules are frozen.
3. **Add the product to the test set** (`golden-set.json`) and run
   `npm run eval:categories`. Overall accuracy must not drop.
4. **Apply it to the stored products:** `npm run db:recategorize -- --dry` shows
   every move; then `npm run db:recategorize` writes them. The next scrape also
   applies the decision to the products it writes.

The local `.env` points at production: run `--dry` first and only write with the
owner's OK.

**Note on `--stale`.** A cached result is "outdated" when the evidence it was made
from changed: another label or description, a new `PROMPT_VERSION` or
`TAXONOMY_VERSION`, or any edit to `definitions.md` (its hash is part of the
version). `db:classify` re-runs those only with `--stale`, because a definitions
edit makes every result outdated at once. Check the count with
`npm run db:classify -- --dry` before running it. `--limit` caps one run (default
400).

## Commands

| Command | What it does | Writes |
|---|---|---|
| `npm run db:categories:audit` | Per category: products and how they were decided | no |
| `npm run db:categories:audit -- VLEES` | Every product in one category, with the classifier's reason | no |
| `npm run db:categories:audit -- --find wortels` | One product in full, with the fix to use | no |
| `npm run db:categories:audit -- --review` | The review list (store and classifier disagree) | no |
| `npm run db:categories:audit -- --unmapped` | Store labels missing from `taxonomy.ts` | no |
| `npm run db:categories:audit -- --overrides` | The manual pins | no |
| `npm run eval:categories` | Accuracy of the stored categories on the test set | no |
| `npm run eval:categories -- --system api --model …` | Accuracy of a model on the test set (needs the key) | no |
| `npm run db:classify -- --dry` | What the classifier step would send, rough cost | no |
| `npm run db:classify` | Classify current products without a result (needs key + model) | yes |
| `npm run db:recategorize -- --dry` | Every category move the full decision would make | no |
| `npm run db:recategorize` | Apply those moves | yes |
