import {
  Controller,
  Delete,
  Header,
  HttpCode,
  Logger,
  NotFoundException,
  Post,
  UseInterceptors,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type Actor, CurrentActor, RequireRoles } from '@trame/platform/auth';
import { ErrorMappingInterceptor } from '@trame/platform/problem-details';
import type { AssistantKeyV1 } from '@trame/shared/contracts';
import type { Env } from '../../../config/env.schema';
import { MCP_PATH } from '../access/demo-access-policy';
import { DEMO_VISITOR_ROLE } from '../access/demo-actor-resolver';
import { DemoSessionEndedError } from '../access/replace-demo-scenario';
import { ManageAssistantKey } from './manage-assistant-key';

/** Clé temporaire qui branche un assistant sur la démonstration du visiteur (ADR-0045). */
@Controller('demo/assistant-key')
@RequireRoles(DEMO_VISITOR_ROLE)
@UseInterceptors(new ErrorMappingInterceptor([{ error: DemoSessionEndedError, status: 404 }]))
export class AssistantKeyController {
  private readonly logger = new Logger(AssistantKeyController.name);

  constructor(
    private readonly manageKey: ManageAssistantKey,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** Crée la clé, ou remplace celle qui existait. */
  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async create(@CurrentActor() actor: Actor): Promise<AssistantKeyV1> {
    const demoOrigin = this.config.get('DEMO_ORIGIN', { infer: true });
    if (demoOrigin === undefined) {
      throw new NotFoundException();
    }
    const { value, expiresAt } = await this.manageKey.create(actor.userId);
    this.logger.log({ event: 'assistant_key_created' });
    return {
      serverUrl: `${demoOrigin}${MCP_PATH}`,
      key: value,
      expiresAt: expiresAt.toString(),
    };
  }

  @Delete()
  @HttpCode(204)
  async cut(@CurrentActor() actor: Actor): Promise<void> {
    await this.manageKey.cut(actor.userId);
    this.logger.log({ event: 'assistant_key_cut' });
  }
}
