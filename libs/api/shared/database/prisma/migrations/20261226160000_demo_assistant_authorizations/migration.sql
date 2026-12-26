-- Serveur MCP de la démonstration (#168) : autorisations d'un assistant, et quota de ses lectures.
-- Ajout seul (expand) : la contrainte sur les usages accepte une valeur de plus.
-- CreateTable
CREATE TABLE "demo"."assistant_authorizations" (
    "id_hash" CHAR(64) NOT NULL,
    "kind" VARCHAR(32) NOT NULL,
    "session_id" UUID,
    "grant_hash" CHAR(64),
    "payload" JSONB NOT NULL,
    "consumed_at" TIMESTAMPTZ(3),
    "expires_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "assistant_authorizations_pkey" PRIMARY KEY ("id_hash")
);

-- CreateIndex
CREATE INDEX "assistant_authorizations_session_id_idx" ON "demo"."assistant_authorizations"("session_id");

-- CreateIndex
CREATE INDEX "assistant_authorizations_grant_hash_idx" ON "demo"."assistant_authorizations"("grant_hash");

-- CreateIndex
CREATE INDEX "assistant_authorizations_expires_at_idx" ON "demo"."assistant_authorizations"("expires_at");

-- AddForeignKey
ALTER TABLE "demo"."assistant_authorizations" ADD CONSTRAINT "assistant_authorizations_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "demo"."sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "demo"."usages"
  DROP CONSTRAINT "usages_kind",
  ADD CONSTRAINT "usages_kind" CHECK ("kind" IN ('GENERATION', 'WRITE', 'RESET', 'ASSISTANT_READ'));
