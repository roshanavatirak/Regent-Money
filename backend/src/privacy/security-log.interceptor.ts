import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable, tap } from 'rxjs';
import { clientIpOf, signedUserIdOf } from '../auth/throttler-behind-proxy.guard';
import { SecurityLogService } from './security-log.service';
import { eventFor, identifierOf } from './security-log';

/**
 * Writes sign-ins, consent, account and admin changes to the one-year security log, whether
 * they succeed or fail. Never changes the response and never throws.
 */
@Injectable()
export class SecurityLogInterceptor implements NestInterceptor {
  constructor(private readonly log: SecurityLogService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const req = context.switchToHttp().getRequest();
    let event: string | null = null;
    try {
      event = eventFor(req?.method, req?.originalUrl || req?.url);
    } catch {
      event = null;
    }
    if (!event) return next.handle();

    const write = (ok: boolean, status: number | null) => {
      try {
        let userId: string | null = req?.user?.id || null;
        if (!userId) {
          try {
            userId = signedUserIdOf(req);
          } catch {
            userId = null;
          }
        }
        this.log.record({
          event: event as string,
          ok,
          status,
          userId,
          identifier: identifierOf(req?.body),
          ip: clientIpOf(req),
          userAgent: typeof req?.headers?.['user-agent'] === 'string' ? req.headers['user-agent'] : null,
        });
      } catch {
        // logging never breaks a request
      }
    };

    return next.handle().pipe(
      tap({
        next: () => write(true, context.switchToHttp().getResponse()?.statusCode ?? 200),
        error: (err: any) => write(false, Number(err?.status || err?.getStatus?.()) || 500),
      }),
    );
  }
}
