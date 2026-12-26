-- #168 : les propositions d'un assistant ont leur propre quota. L'API précédente n'écrit pas cette valeur.
-- Invariant non représenté par Prisma ; les migrations restent sa source de vérité.
ALTER TABLE "demo"."usages"
  DROP CONSTRAINT "usages_kind",
  ADD CONSTRAINT "usages_kind" CHECK ("kind" IN ('GENERATION', 'WRITE', 'RESET', 'ASSISTANT_READ', 'PROPOSAL'));
