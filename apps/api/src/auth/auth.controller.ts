import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import type { AuditActor } from '../common/audit.service.js';
import { parse } from '../common/validation.js';
import { SESSION_COOKIE } from './auth.guard.js';
import { AuthService } from './auth.service.js';
import { Actor, AllowPendingMfa, CurrentUser, Public } from './decorators.js';
import type { AuthUser } from './permissions.js';

const loginSchema = z.object({ email: z.string().email().max(254), password: z.string().min(1).max(256) });
const codeSchema = z.object({ code: z.string().regex(/^\d{6}$/) });

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('login')
  @HttpCode(200)
  async login(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response, @Actor() actor: AuditActor) {
    const { email, password } = parse(loginSchema, body);
    const result = await this.auth.login(email, password, { ...actor, userAgent: req.header('user-agent') });
    const c = config();
    res.cookie(SESSION_COOKIE, result.token, {
      httpOnly: true,
      secure: c.COOKIE_SECURE ?? c.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/',
      maxAge: c.SESSION_TTL_HOURS * 3_600_000,
    });
    return { mfaRequired: result.mfaRequired, mfaEnrollmentRequired: result.mfaEnrollmentRequired };
  }

  @AllowPendingMfa()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('mfa/enroll')
  enroll(@CurrentUser() user: AuthUser) {
    return this.auth.startEnrollment(user);
  }

  @AllowPendingMfa()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('mfa/verify')
  @HttpCode(200)
  verify(@CurrentUser() user: AuthUser, @Body() body: unknown, @Actor() actor: AuditActor) {
    return this.auth.verifyMfa(user, parse(codeSchema, body).code, actor);
  }

  @AllowPendingMfa()
  @Post('logout')
  @HttpCode(204)
  async logout(@CurrentUser() user: AuthUser, @Res({ passthrough: true }) res: Response, @Actor() actor: AuditActor) {
    await this.auth.logout(user, actor);
    res.clearCookie(SESSION_COOKIE, { path: '/' });
  }

  @AllowPendingMfa()
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user);
  }
}
