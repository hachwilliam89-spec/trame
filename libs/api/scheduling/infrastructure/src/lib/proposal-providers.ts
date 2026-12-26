import type { Provider } from '@nestjs/common';
import {
  type AdjustmentChecker,
  type AdjustmentProposals,
  AdjustSchedule,
  ApplyProposal,
  DismissProposal,
  GetCurrentPlanning,
  ProposeAdjustment,
  ReviewProposals,
} from '@trame/api/scheduling/application';
import { CLOCK, type Clock } from '@trame/platform/clock';
import { ID_GENERATOR, type IdGenerator } from '@trame/platform/ids';
import { ADJUSTMENT_CHECKER, ADJUSTMENT_PROPOSALS } from './generation.tokens';
import { PrismaAdjustmentProposals } from './persistence/prisma-adjustment-proposals';

/** Changements proposés par un assistant, puis décidés par une personne (#168). */
export const proposalProviders: Provider[] = [
  { provide: ADJUSTMENT_PROPOSALS, useClass: PrismaAdjustmentProposals },
  {
    provide: ReviewProposals,
    inject: [ADJUSTMENT_PROPOSALS, GetCurrentPlanning, ADJUSTMENT_CHECKER],
    useFactory: (...dependencies: ConstructorParameters<typeof ReviewProposals>) =>
      new ReviewProposals(...dependencies),
  },
  {
    provide: ProposeAdjustment,
    inject: [
      ADJUSTMENT_PROPOSALS,
      ADJUSTMENT_CHECKER,
      CLOCK,
      ID_GENERATOR,
      GetCurrentPlanning,
      ReviewProposals,
    ],
    useFactory: (
      proposals: AdjustmentProposals,
      checker: AdjustmentChecker,
      clock: Clock,
      ids: IdGenerator,
      ...useCases: [GetCurrentPlanning, ReviewProposals]
    ) => new ProposeAdjustment({ proposals, checker, clock, ids }, ...useCases),
  },
  {
    provide: ApplyProposal,
    inject: [ADJUSTMENT_PROPOSALS, ReviewProposals, AdjustSchedule, CLOCK],
    useFactory: (...dependencies: ConstructorParameters<typeof ApplyProposal>) =>
      new ApplyProposal(...dependencies),
  },
  {
    provide: DismissProposal,
    inject: [ADJUSTMENT_PROPOSALS, CLOCK],
    useFactory: (...dependencies: ConstructorParameters<typeof DismissProposal>) =>
      new DismissProposal(...dependencies),
  },
];
