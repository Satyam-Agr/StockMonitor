import { createMiddleware } from 'hono/factory';
import { getCookie } from 'hono/cookie';
import type { Env, JwtUserPayload } from '../types';
import { verifySessionJwt } from '../utils/crypto';

export const SESSION_COOKIE_NAME = 'sm_session';

export interface AuthEnv {
  Bindings: Env;
  Variables: {
    user: JwtUserPayload;
  };
}

/**
 * Reusable Hono auth middleware that verifies the HttpOnly JWT cookie
 * and attaches `c.get('user')` for protected API routes.
 */
export const requireAuth = createMiddleware<AuthEnv>(async (c, next) => {
  const cookie = getCookie(c, SESSION_COOKIE_NAME);
  if (!cookie) {
    return c.json({ error: 'Unauthorized. Please log in.' }, 401);
  }
  const payload = await verifySessionJwt(cookie, c.env.JWT_SECRET);
  if (!payload) {
    return c.json({ error: 'Session expired. Please log in again.' }, 401);
  }
  c.set('user', payload);
  await next();
});
