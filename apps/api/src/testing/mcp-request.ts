import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';

export const MCP_PATH = '/api/v1/mcp';

export interface JsonRpcResponse {
  result?: {
    tools?: { name: string; annotations?: Record<string, unknown> }[];
    structuredContent?: unknown;
    content?: { text: string }[];
    isError?: boolean;
    supportedVersions?: string[];
  };
  error?: { code: number; message: string };
}

/** Une requête de la version 2026-07-28 : sans connexion préalable, version dans chaque demande. */
export function askMcp(
  app: NestExpressApplication,
  headers: Record<string, string>,
  method: string,
  params: Record<string, unknown> = {},
): request.Test {
  const nameHeader = typeof params['name'] === 'string' ? { 'mcp-name': params['name'] } : {};
  return request(app.getHttpServer())
    .post(MCP_PATH)
    .set({
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2026-07-28',
      'mcp-method': method,
      ...nameHeader,
      ...headers,
    })
    .send({
      jsonrpc: '2.0',
      id: 1,
      method,
      params: {
        ...params,
        _meta: {
          'io.modelcontextprotocol/protocolVersion': '2026-07-28',
          'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1.0.0' },
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    });
}
