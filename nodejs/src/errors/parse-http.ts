import { LoxtepError } from './base.js';
import {
  AuthenticationError,
  AuthorizationError,
  isExpiredSecurityTokenMessage,
  sessionExpiredError,
} from './auth.js';
import { NotFoundError, ConflictError } from './resource.js';
import { ValidationError } from './validation.js';
import { RateLimitError } from './rate-limit.js';
import { sanitizeErrorDetails, sanitizePlatformErrorMessage } from './sanitize-message.js';
import type { ApiErrorBody, RateLimitErrorBody } from './types.js';

/**
 * Map HTTP status code and response body to the appropriate Loxtep error class.
 * Used by the HTTP client (LOX-951) to throw typed errors on 4xx/5xx.
 *
 * @param status_code - HTTP status (e.g. 401, 403, 404, 429)
 * @param body - Parsed JSON body (message, code, details, etc.)
 * @param request_id - Optional request ID from headers
 * @returns Instance of the corresponding error class
 */
const GENERIC_ERROR_TITLES = new Set([
  'validation error',
  'validation failed',
  'bad request',
  'an unknown error occurred.',
  'an error occurred',
  // Opaque API wrappers that bury the real cause in details.error
  'workflow bundle catalog index failed',
  'workflow bundle save failed',
  'project export failed',
  // Older dataproducts rebuild API: the instance refusal sat only in details.error
  'failed to queue iceberg rebuild on instance',
]);

function isGenericErrorTitle(message: string): boolean {
  return GENERIC_ERROR_TITLES.has(message.trim().toLowerCase());
}

/** Prefer a concrete string detail over a generic title like "Validation Error". */
function preferConcreteMessage(
  title: string | undefined,
  detailCandidate: unknown
): string | undefined {
  if (typeof detailCandidate === 'string' && detailCandidate.trim().length > 0) {
    if (!title || isGenericErrorTitle(title)) {
      return detailCandidate.trim();
    }
  }
  return title;
}

function objectDetailString(details: unknown): string | undefined {
  if (!details || typeof details !== 'object') return undefined;
  const record = details as Record<string, unknown>;
  if (typeof record.error === 'string' && record.error.trim().length > 0) {
    return record.error.trim();
  }
  if (typeof record.message === 'string' && record.message.trim().length > 0) {
    return record.message.trim();
  }
  return undefined;
}

function extractPlatformErrorMessage(body: Record<string, unknown>): string | undefined {
  const nested = body.error;
  const nestedRecord =
    nested && typeof nested === 'object' ? (nested as Record<string, unknown>) : undefined;

  const title =
    (typeof body.message === 'string' && body.message.length > 0 ? body.message : undefined) ??
    (typeof nestedRecord?.message === 'string' && nestedRecord.message.length > 0
      ? nestedRecord.message
      : undefined);

  const stringDetails =
    (typeof body.details === 'string' ? body.details : undefined) ??
    (typeof nestedRecord?.details === 'string' ? nestedRecord.details : undefined) ??
    objectDetailString(body.details) ??
    objectDetailString(nestedRecord?.details);

  const preferred = preferConcreteMessage(title, stringDetails);
  return preferred ? sanitizePlatformErrorMessage(preferred) : undefined;
}

function extractPlatformErrorDetails(
  body: Record<string, unknown>
): Record<string, unknown> | undefined {
  if (body.details && typeof body.details === 'object') {
    return sanitizeErrorDetails(body.details as Record<string, unknown>);
  }
  if (typeof body.details === 'string' && body.details.length > 0) {
    return sanitizeErrorDetails({ message: body.details });
  }
  const nested = body.error;
  if (nested && typeof nested === 'object') {
    const nestedDetails = (nested as Record<string, unknown>).details;
    if (nestedDetails && typeof nestedDetails === 'object') {
      return sanitizeErrorDetails(nestedDetails as Record<string, unknown>);
    }
    if (typeof nestedDetails === 'string' && nestedDetails.length > 0) {
      return sanitizeErrorDetails({ message: nestedDetails });
    }
  }
  return undefined;
}

export function parseHttpError(
  status_code: number,
  body: ApiErrorBody | RateLimitErrorBody | unknown,
  request_id?: string
): LoxtepError {
  const safe = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const message = extractPlatformErrorMessage(safe) ?? `HTTP ${status_code}`;
  const details = extractPlatformErrorDetails(safe);
  const reqId = typeof safe.request_id === 'string' ? safe.request_id : request_id;

  switch (status_code) {
    case 401:
      return new AuthenticationError(message, details);
    case 403:
      // API Gateway returns 403 (not 401) when SigV4 STS session tokens expire.
      // Treat that as authentication failure so callers get a re-login hint
      // instead of an RBAC "AuthorizationError".
      if (isExpiredSecurityTokenMessage(message)) {
        return sessionExpiredError(
          'AWS session credentials expired',
          details
        );
      }
      return new AuthorizationError(message, details);
    case 404: {
      const resource_type =
        typeof safe.resource_type === 'string' ? safe.resource_type : 'resource';
      const resource_id = typeof safe.resource_id === 'string' ? safe.resource_id : '';
      return new NotFoundError(message, resource_type, resource_id, { details, request_id: reqId });
    }
    case 409:
      return new ConflictError(message, { details, request_id: reqId });
    case 429: {
      const rl = body as RateLimitErrorBody;
      const retry_after_seconds =
        typeof rl?.retry_after_seconds === 'number' ? rl.retry_after_seconds : 60;
      const limit = typeof rl?.limit === 'number' ? rl.limit : 0;
      const remaining = typeof rl?.remaining === 'number' ? rl.remaining : 0;
      const reset_at =
        typeof rl?.reset_at === 'string'
          ? rl.reset_at
          : new Date(Date.now() + retry_after_seconds * 1000).toISOString();
      return new RateLimitError(message, {
        retry_after_seconds,
        limit,
        remaining,
        reset_at,
        details,
        request_id: reqId,
      });
    }
    case 400: {
      const nested = safe.error;
      const nestedRecord =
        nested && typeof nested === 'object' ? (nested as Record<string, unknown>) : undefined;
      const rawFieldErrors =
        (Array.isArray(safe.field_errors) ? safe.field_errors : undefined) ??
        (Array.isArray(nestedRecord?.field_errors) ? nestedRecord.field_errors : undefined) ??
        (Array.isArray(safe.errors) ? safe.errors : undefined);
      const field_errors = Array.isArray(rawFieldErrors)
        ? (rawFieldErrors as Array<{ field?: string; message?: string; path?: string }>)
            .map(e => {
              const field =
                typeof e?.field === 'string'
                  ? e.field
                  : typeof e?.path === 'string'
                    ? e.path
                    : undefined;
              const msg = typeof e?.message === 'string' ? e.message : undefined;
              return field && msg ? { field, message: msg } : null;
            })
            .filter((e): e is { field: string; message: string } => e !== null)
        : [];
      return new ValidationError(message, field_errors, { details, request_id: reqId });
    }
    default: {
      return new LoxtepError(message, {
        code: (safe.code as string) ?? 'UNKNOWN_ERROR',
        status_code,
        details,
        request_id: reqId,
      });
    }
  }
}
