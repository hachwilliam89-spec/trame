import { All, Controller, Get, NotFoundException, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Public } from '@trame/platform/auth';
import type { Request, Response } from 'express';
import type { Env } from '../../../../config/env.schema';
import { ASSISTANT_SCOPES, issuerOf, mcpUrlOf } from '../assistant-addresses';
import { AssistantAuthorizations } from './assistant-authorizations';

/** Adresses d'OAuth, publiques par nature : le protocole vérifie lui-même chaque demande. */
@Controller()
@Public()
export class OAuthController {
  constructor(
    private readonly authorizations: AssistantAuthorizations,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** Document de la ressource protégée (RFC 9728) : il désigne le serveur d'autorisation. */
  @Get('mcp-resource-metadata')
  describeResource() {
    const origin = this.openOrigin();
    return {
      resource: mcpUrlOf(origin),
      resource_name: 'Trame, démonstration',
      authorization_servers: [issuerOf(origin)],
      scopes_supported: ASSISTANT_SCOPES,
      bearer_methods_supported: ['header'],
    };
  }

  @All('oauth/*path')
  async serve(@Req() request: Request, @Res() response: Response): Promise<void> {
    this.openOrigin();
    await this.authorizations.handle(request, response);
  }

  /** Sans origine configurée, la démonstration est fermée : ces routes n'existent pas. */
  private openOrigin(): string {
    const origin = this.config.get('DEMO_ORIGIN', { infer: true });
    if (origin === undefined) {
      throw new NotFoundException();
    }
    return origin;
  }
}
