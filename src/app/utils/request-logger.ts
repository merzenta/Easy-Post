import { NextRequest, NextResponse } from 'next/server';
import { logger, RequestLogEntry } from './logger';

export interface RequestLoggingOptions {
  moduleName?: string;
  logBody?: boolean;
  maxBodyLength?: number;
}

/**
 * Intelligently decodes request bodies:
 * - If the body is a signed JWT token (Wix SPI and webhooks: xxx.yyy.zzz), decodes the base64url payload to clean JSON.
 * - If the body is standard JSON, parses it into an object.
 * - If the parsed JSON contains a nested JWT string (e.g. { data: "xxx.yyy.zzz" }), decodes that as well.
 * - Extracts instanceId from decoded payload whenever available.
 */
export function parseAndDecodeRequestBody(text: string, maxBodyLength = 50000): { body: any; instanceId?: string } {
  const trimmed = text.trim();
  if (!trimmed) return { body: undefined };

  // 1. Direct JWT token (Wix sends text/plain with 3 dot-separated base64url parts)
  const parts = trimmed.split('.');
  if (parts.length === 3) {
    try {
      const payloadStr = Buffer.from(parts[1], 'base64url').toString('utf8');
      const parsedJwt = JSON.parse(payloadStr);

      const instanceId =
        parsedJwt?.data?.metadata?.instanceId ||
        parsedJwt?.metadata?.instanceId ||
        parsedJwt?.data?.instanceId ||
        parsedJwt?.instanceId;

      return {
        body: parsedJwt,
      };
    } catch {
      // Continue to next parsing strategy
    }
  }

  // 2. Direct JSON or JSON wrapping a JWT
  try {
    const parsed = JSON.parse(trimmed);

    // If it has a nested JWT string in `data` (common in some webhook wrappers)
    if (typeof parsed?.data === 'string' && parsed.data.split('.').length === 3) {
      try {
        const innerPayloadStr = Buffer.from(parsed.data.split('.')[1], 'base64url').toString('utf8');
        parsed.data = JSON.parse(innerPayloadStr);
      } catch {
        // Keep as string
      }
    }

    const instanceId =
      parsed?.metadata?.instanceId ||
      parsed?.data?.metadata?.instanceId ||
      parsed?.instanceId ||
      parsed?.data?.instanceId;

    return {
      body: parsed,
    };
  } catch {
    // 3. Fallback to raw text truncated to maxBodyLength
    return {
      body: trimmed.slice(0, maxBodyLength),
    };
  }
}

/**
 * Universal higher-order wrapper for Next.js App Router Route Handlers.
 * Logs only path, method, status, correlation and duration. Never capture headers, query or request body.
 */
export function withRequestLogging<T extends (request?: any, context?: any) => Promise<Response | NextResponse>>(
  handler: T,
  options: RequestLoggingOptions = {},
): T {
  const wrapped = async (request?: Request | NextRequest, context?: any): Promise<Response> => {
    const startTime = Date.now();

    // Defensive handling when called in unit tests without arguments: handler()
    const rawUrl = request?.url || 'http://localhost/api';
    let urlObj: URL;
    try {
      urlObj = new URL(rawUrl);
    } catch {
      urlObj = new URL('http://localhost/api');
    }

    const method = (request?.method || 'GET').toUpperCase();
    const path = urlObj.pathname;
    const url = path;
    const correlationId = crypto.randomUUID();
    let response: Response;
    try {
      response = await handler(request, context);
    } catch (err: any) {
      const durationMs = Date.now() - startTime;
      const isRedirect = err?.digest?.startsWith('NEXT_REDIRECT');

      if (isRedirect) {
        logger.logRequest({
          correlationId,
          method,
          path,
          url,
          statusCode: 307,
          durationMs,
          context: options.moduleName ? { module: options.moduleName, redirect: true } : undefined,
        });
        throw err;
      }

      const errorMsg = 'Request failed';

      logger.logRequest({
        correlationId,
        method,
        path,
        url,
        statusCode: err?.status || err?.statusCode || 500,
        durationMs,
        error: errorMsg,
        context: options.moduleName ? { module: options.moduleName } : undefined,
      });

      throw err;
    }

    const durationMs = Date.now() - startTime;
    const statusCode = response.status;

    logger.logRequest({
      correlationId,
      method,
      path,
      url,
      statusCode,
      durationMs,
      context: options.moduleName ? { module: options.moduleName } : undefined,
    });

    // Attach correlation header to response if headers are mutable
    try {
      response.headers.set('x-correlation-id', correlationId);
    } catch {
      // In immutable responses, return as-is
    }

    return response;
  };

  return wrapped as T;
}

/**
 * Log server action invocations from Wix Dashboard into `requests.log`
 */
export function logActionRequest(
  actionName: string,
  params: Record<string, any>,
  result?: any,
  durationMs?: number,
  instanceId?: string,
  error?: any,
): void {
  const correlationId = `act-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
  logger.logRequest({
    correlationId,
    method: 'ACTION',
    path: `/actions/${actionName}`,
    url: `action://${actionName}`,
    body: undefined,
    statusCode: error ? error?.status || 500 : 200,
    durationMs: durationMs || 0,
    error: error ? 'Action failed' : undefined,
    responseSummary: result ? { success: true } : undefined,
  });
}
