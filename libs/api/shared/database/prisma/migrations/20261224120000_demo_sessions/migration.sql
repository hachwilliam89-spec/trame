-- US-021, PR A : sessions des visiteurs de la démonstration publique. Ajout seul (expand).
-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "demo";

-- CreateTable
CREATE TABLE "demo"."sessions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "entry_key_hash" CHAR(64) NOT NULL,
    "site_id" UUID NOT NULL,
    "week_starts_on" DATE NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "demo"."session_tokens" (
    "token_hash" CHAR(64) NOT NULL,
    "session_id" UUID NOT NULL,

    CONSTRAINT "session_tokens_pkey" PRIMARY KEY ("token_hash")
);

-- CreateIndex
CREATE UNIQUE INDEX "sessions_organization_id_key" ON "demo"."sessions"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_entry_key_hash_key" ON "demo"."sessions"("entry_key_hash");

-- CreateIndex
CREATE INDEX "sessions_expires_at_idx" ON "demo"."sessions"("expires_at");

-- CreateIndex
CREATE INDEX "session_tokens_session_id_idx" ON "demo"."session_tokens"("session_id");

-- AddForeignKey
ALTER TABLE "demo"."session_tokens" ADD CONSTRAINT "session_tokens_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "demo"."sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Une session expire toujours après sa création (ADR-0039).
ALTER TABLE "demo"."sessions"
  ADD CONSTRAINT "sessions_expiry" CHECK ("expires_at" > "created_at");
