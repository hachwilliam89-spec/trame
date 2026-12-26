-- #168 : changements proposés par un assistant. Ajout seul (expand) : l'API précédente ignore la table.
-- CreateTable
CREATE TABLE "scheduling"."adjustment_proposals" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "site_id" UUID NOT NULL,
    "week_starts_on" DATE NOT NULL,
    "generation_id" UUID NOT NULL,
    "adjustment" JSONB NOT NULL,
    "starting_assignments" JSONB NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "closed_at" TIMESTAMPTZ(3),

    CONSTRAINT "adjustment_proposals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "adjustment_proposals_week_idx" ON "scheduling"."adjustment_proposals"("organization_id", "site_id", "week_starts_on", "created_at");

-- CreateIndex
CREATE INDEX "adjustment_proposals_generation_idx" ON "scheduling"."adjustment_proposals"("generation_id", "organization_id");

-- AddForeignKey
ALTER TABLE "scheduling"."adjustment_proposals" ADD CONSTRAINT "adjustment_proposals_generation_id_organization_id_fkey" FOREIGN KEY ("generation_id", "organization_id") REFERENCES "scheduling"."schedule_generations"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Invariants non représentés par Prisma ; les migrations restent leur source de vérité.
ALTER TABLE scheduling.adjustment_proposals ADD CONSTRAINT adjustment_proposals_status_check
    CHECK (status IN ('PENDING', 'APPLIED', 'REFUSED', 'OUTDATED'));
-- Une décision ferme toujours la proposition ; en attente, elle est toujours visible.
ALTER TABLE scheduling.adjustment_proposals ADD CONSTRAINT adjustment_proposals_closed_at_check
    CHECK (CASE status WHEN 'PENDING' THEN closed_at IS NULL WHEN 'OUTDATED' THEN true ELSE closed_at IS NOT NULL END);
