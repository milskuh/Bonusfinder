-- Rollout step 3 of CATEGORIZATION_REDESIGN.md: two new categories (D1, D1b).
-- Additive only. Must be applied before code that writes these values reaches master.
ALTER TYPE "Category" ADD VALUE 'MAALTIJDEN';
ALTER TYPE "Category" ADD VALUE 'ALCOHOLVRIJ';
