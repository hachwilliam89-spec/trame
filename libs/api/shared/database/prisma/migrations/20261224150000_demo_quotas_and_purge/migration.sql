-- US-021, PR B : quotas, réinitialisation et purge de la démonstration publique. Ajout seul (expand).
-- AlterTable
ALTER TABLE "demo"."sessions" ADD COLUMN "last_reset_key_hash" CHAR(64);

-- CreateTable
CREATE TABLE "demo"."usages" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "settled_at" TIMESTAMPTZ(3),

    CONSTRAINT "usages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "demo"."retired_organizations" (
    "organization_id" UUID NOT NULL,
    "purge_after" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "retired_organizations_pkey" PRIMARY KEY ("organization_id")
);

-- CreateIndex
CREATE INDEX "usages_window_idx" ON "demo"."usages"("session_id", "kind", "occurred_at");

-- CreateIndex
CREATE INDEX "retired_organizations_purge_after_idx" ON "demo"."retired_organizations"("purge_after");

-- AddForeignKey
ALTER TABLE "demo"."usages" ADD CONSTRAINT "usages_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "demo"."sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "demo"."usages"
  ADD CONSTRAINT "usages_kind" CHECK ("kind" IN ('GENERATION', 'WRITE', 'RESET'));
