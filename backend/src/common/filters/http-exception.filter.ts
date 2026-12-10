import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { captureExceptionSafe } from '../observability/sentry';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let body: Record<string, unknown> = {
      statusCode: status,
      message: 'An unexpected internal error occurred',
      timestamp: new Date().toISOString(),
      path: request.url,
    };

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();
      if (typeof res === 'string') {
        body = { ...body, statusCode: status, message: res };
      } else if (typeof res === 'object' && res !== null) {
        body = { ...body, statusCode: status, ...(res as Record<string, unknown>) };
      }
    } else {
      const errMessage = exception instanceof Error ? exception.message : 'Unknown error';
      const requestId = (request as Request & { id?: string }).id;
      this.logger.error(
        `Unhandled error on ${request.method} ${request.url}: ${errMessage}`,
      );
      captureExceptionSafe(exception, { requestId });
    }

    // Phase 4: additive machine-readable `code`. Existing fields
    // (statusCode/message/timestamp/path + any exception payload such as
    // Zod `errors`) are unchanged; an explicit `code` from the thrower wins.
    if (typeof body.code !== 'string') {
      body.code =
        exception instanceof HttpException
          ? ((HttpStatus as unknown as Record<number, string>)[status] ??
            `HTTP_${status}`)
          : 'INTERNAL_ERROR';
    }

    response.status(status).json(body);
  }
}
