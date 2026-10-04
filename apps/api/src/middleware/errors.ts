import type { ErrorRequestHandler, NextFunction, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../errors.js';

export const notFound: RequestHandler = (req, _res, next) =>
  next(new AppError(404, 'NOT_FOUND', `Route ${req.method} ${req.path} was not found`));

export const errorHandler: ErrorRequestHandler = (error, req, res, next: NextFunction) => {
  void next;
  const appError =
    error instanceof AppError
      ? error
      : error instanceof ZodError
        ? new AppError(400, 'VALIDATION_FAILED', 'Request validation failed', error.issues)
        : new AppError(500, 'INTERNAL_ERROR', 'An unexpected error occurred');
  const diagnostics = {
    method: req.method,
    path: req.path,
    queryShape: valueShape(req.query),
    ...(req.method === 'GET' ? {} : { bodyShape: valueShape(req.body) }),
    status: appError.status,
    errorCode: appError.code,
    ...(validationIssues(appError.details).length
      ? { validationIssues: validationIssues(appError.details) }
      : {}),
    correlationId: req.correlationId,
  };
  if (appError.status >= 500) {
    req.log?.error({ err: error, ...diagnostics }, 'request failed');
  } else {
    req.log?.warn(diagnostics, 'request rejected');
  }
  res.status(appError.status).json({
    ok: false,
    error: {
      code: appError.code,
      message: appError.message,
      ...(appError.details === undefined ? {} : { details: appError.details }),
      correlationId: req.correlationId,
    },
  });
};

const valueShape = (value: unknown): unknown => {
  if (Array.isArray(value)) return { type: 'array', length: value.length };
  if (value === null) return { type: 'null' };
  if (typeof value !== 'object') {
    return { type: typeof value, ...(value === '' ? { empty: true } : {}) };
  }
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, valueShape(item)]),
  );
};

const validationIssues = (details: unknown) =>
  Array.isArray(details)
    ? details
        .filter((issue) => typeof issue === 'object' && issue !== null)
        .map((issue) => {
          const record = issue as { code?: unknown; path?: unknown; message?: unknown };
          return {
            ...(typeof record.code === 'string' ? { code: record.code } : {}),
            ...(Array.isArray(record.path) ? { path: record.path.map(String) } : {}),
            ...(typeof record.message === 'string' ? { message: record.message } : {}),
          };
        })
    : [];
