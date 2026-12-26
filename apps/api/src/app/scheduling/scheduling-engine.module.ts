import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ADJUSTMENT_CHECKER, HttpAdjustmentChecker } from '@trame/api/scheduling/infrastructure';
import type { Env } from '../../config/env.schema';

/** Loin au-dessus de la cible (p95 < 200 ms) : au-delà, le manager doit savoir que rien ne répond. */
const CHECK_TIMEOUT_MILLISECONDS = 3_000;

/** Raccorde `scheduling` au moteur, à l'adresse configurée. */
@Module({
  providers: [
    {
      provide: ADJUSTMENT_CHECKER,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        new HttpAdjustmentChecker({
          engineUrl: config.get('ENGINE_URL', { infer: true }),
          timeoutMilliseconds: CHECK_TIMEOUT_MILLISECONDS,
        }),
    },
  ],
  exports: [ADJUSTMENT_CHECKER],
})
export class SchedulingEngineModule {}
