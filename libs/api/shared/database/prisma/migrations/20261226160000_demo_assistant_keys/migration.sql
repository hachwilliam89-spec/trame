-- Serveur MCP de la démonstration (#168) : clé temporaire d'un assistant, et quota de ses lectures.
-- Ajout seul (expand) : la contrainte sur les usages accepte une valeur de plus.
-- CreateTable
CREATE TABLE "demo"."assistant_keys" (
    "session_id" UUID NOT NULL,
    "key_hash" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "assistant_keys_pkey" PRIMARY KEY ("session_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "assistant_keys_key_hash_key" ON "demo"."assistant_keys"("key_hash");

-- AddForeignKey
ALTER TABLE "demo"."assistant_keys" ADD CONSTRAINT "assistant_keys_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "demo"."sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "demo"."usages"
  DROP CONSTRAINT "usages_kind",
  ADD CONSTRAINT "usages_kind" CHECK ("kind" IN ('GENERATION', 'WRITE', 'RESET', 'ASSISTANT_READ'));
