import { type PublicPage, fetchPublic } from '../../services/public-fetch.js';

import type { ExecutionTool } from './execution-tool.js';

interface BrowseArgs {
  url: string;
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  headers?: Record<string, string>;
  body?: string;
}

export function buildBrowseTool(isLocalOnly: () => boolean): ExecutionTool<BrowseArgs> {
  return {
    name: 'browse',
    description:
      'Fetch a public web page or API endpoint. Returns status, headers, and body text. ' +
      'Use this to read documentation, check APIs, or research solutions. ' +
      'It cannot reach this computer or the local network. Max response size: 500 KB.',
    inputSchema: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'The URL to fetch.',
        },
        method: {
          type: 'string',
          enum: ['GET', 'POST', 'PUT', 'DELETE'],
          description: 'HTTP method (default GET).',
        },
        headers: {
          type: 'object',
          additionalProperties: { type: 'string' },
          description: 'Optional request headers.',
        },
        body: {
          type: 'string',
          description: 'Request body (for POST/PUT).',
        },
      },
      required: ['url'],
    },
    capabilities: ['network'],
    capabilityFor: () => 'network',
    async execute({ url, method, headers, body }, { abortSignal }) {
      if (isLocalOnly()) {
        return {
          success: false,
          error: 'This workspace is set to Local Only, so web pages cannot be opened.',
        };
      }
      const page = await fetchPublic(url, { method, headers, body, signal: abortSignal });
      return {
        success: true,
        status: page.status,
        statusText: page.statusText,
        contentType: page.contentType,
        body: readableBody(page),
      };
    },
  };
}

function readableBody({ body, contentType, truncated }: PublicPage): string {
  if (truncated) return `${body}\n... [truncated]`;
  if (!contentType.includes('application/json')) return body;
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return body;
  }
}
