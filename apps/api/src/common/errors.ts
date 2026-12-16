import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AllocationError, FxError, PricingError } from '@infraops/core';
import type { Request, Response } from 'express';
import { ZodError } from 'zod';

export class DomainError extends HttpException {
  constructor(status: number, public readonly code: string, detail: string, public readonly errors?: unknown[]) {
    super({ code, detail }, status);
  }
}

export const notFound = (what: string) => new DomainError(HttpStatus.NOT_FOUND, 'not_found', `${what} not found`);
export const conflict = (detail: string) => new DomainError(HttpStatus.CONFLICT, 'conflict', detail);
export const badRequest = (detail: string, code = 'bad_request') => new DomainError(HttpStatus.BAD_REQUEST, code, detail);

/** RFC 9457 problem details. Never echoes internal error messages or secrets for 5xx. */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Errors');

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    const req = host.switchToHttp().getRequest<Request & { requestId?: string }>();
    let status = 500;
    let code = 'internal_error';
    let detail = 'An unexpected error occurred';
    let errors: unknown[] | undefined;

    if (exception instanceof ZodError) {
      status = 400;
      code = 'validation_failed';
      detail = 'The request is invalid';
      errors = exception.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    } else if (exception instanceof DomainError) {
      status = exception.getStatus();
      code = exception.code;
      detail = (exception.getResponse() as { detail: string }).detail;
      errors = exception.errors;
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      code = HttpStatus[status]?.toLowerCase() ?? 'http_error';
      const body = exception.getResponse();
      detail = typeof body === 'string' ? body : ((body as { message?: string }).message ?? exception.message);
    } else if (exception instanceof AllocationError || exception instanceof PricingError || exception instanceof FxError) {
      status = 422;
      code = exception.name.replace(/Error$/, '').toLowerCase() + '_error';
      detail = exception.message;
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        status = 409;
        code = 'duplicate';
        detail = 'A record with these values already exists';
      } else if (exception.code === 'P2025') {
        status = 404;
        code = 'not_found';
        detail = 'Record not found';
      } else if (exception.code === 'P2003') {
        status = 409;
        code = 'in_use';
        detail = 'The record is referenced by other records';
      }
    } else if (exception instanceof Error && /check_violation|closed; record an adjustment|exclusion constraint|conflicting key value violates exclusion/.test(exception.message)) {
      status = 409;
      code = 'constraint_violation';
      detail = exception.message.includes('closed') ? 'The period is closed; record an adjustment instead' : 'The change conflicts with existing effective dates or rules';
    }
    if (status >= 500) this.logger.error({ requestId: req.requestId, err: exception instanceof Error ? exception.name : 'unknown' });
    res.status(status).type('application/problem+json').json({
      type: `https://infraops.azteac/errors/${code}`,
      title: HttpStatus[status] ?? 'Error',
      status,
      detail,
      code,
      ...(errors ? { errors } : {}),
      requestId: req.requestId,
    });
  }
}
