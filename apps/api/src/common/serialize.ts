import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { MoneyDecimal } from '@infraops/core';
import { map, type Observable } from 'rxjs';

/** Converts Decimals to fixed strings, Dates to ISO, BigInt to string, and strips Buffers (credentials never leave). */
export function toJson(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (value instanceof Prisma.Decimal || value instanceof MoneyDecimal) return (value as { toFixed(n: number): string }).toFixed(6);
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'bigint') return value.toString();
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) return undefined;
  if (Array.isArray(value)) return value.map(toJson);
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === 'passwordHash' || k === 'mfaSecretEnc' || k === 'tokenHash') continue;
      const j = toJson(v);
      if (j !== undefined) out[k] = j;
    }
    return out;
  }
  return value;
}

@Injectable()
export class SerializeInterceptor implements NestInterceptor {
  intercept(_ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(map((v) => (typeof v === 'string' || Buffer.isBuffer(v) ? v : toJson(v))));
  }
}
