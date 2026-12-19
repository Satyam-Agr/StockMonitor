import { Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { AuthSessionRow, Env, UserRow } from '../types';
import {
  generateRandomToken,
  generateSixDigitOtp,
  hashOtp,
  normalizePhoneNumber,
  signSessionJwt,
  verifySessionJwt,
} from '../utils/crypto';
import { escapeHtml, sendTelegramMessage } from '../services/telegramService';
import { SESSION_COOKIE_NAME } from '../middleware/authMiddleware';

const OTP_TTL_SECONDS = 10 * 60; // 10 minutes
const MAX_OTP_ATTEMPTS = 5;

export const authRoutes = new Hono<{ Bindings: Env }>();

/**
 * POST /api/auth/send-otp
 * Unified Register + Login entry point:
 * - If phone is already registered -> pushes 6-digit OTP straight to their Telegram chat!
 * - If new phone -> creates registration token & returns t.me/<Bot>?start=reg_<token> deep link.
 */
authRoutes.post('/send-otp', async (c) => {
  try {
    const body = await c.req.json<{ phoneNumber?: string }>();
    const phone = normalizePhoneNumber(body.phoneNumber || '');
    const nowSec = Math.floor(Date.now() / 1000);
    const expiresAt = nowSec + OTP_TTL_SECONDS;
    const token = generateRandomToken(16);

    // Clean up expired sessions opportunistically
    await c.env.DB.prepare(`DELETE FROM auth_sessions WHERE expires_at < ?`).bind(nowSec).run();

    const existingUser = await c.env.DB.prepare(
      `SELECT * FROM users WHERE phone_number = ?`
    )
      .bind(phone)
      .first<UserRow>();

    if (existingUser) {
      // Returning user -> instant 6-digit Login OTP straight to Telegram
      const otp = generateSixDigitOtp();
      const otpHash = await hashOtp(otp, token);

      await c.env.DB.prepare(
        `INSERT INTO auth_sessions
         (token, phone_number, telegram_chat_id, telegram_first_name, otp_hash, purpose, step, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, 'LOGIN', 'AWAITING_OTP', ?, ?)`
      )
        .bind(
          token,
          phone,
          existingUser.telegram_chat_id,
          existingUser.telegram_first_name,
          otpHash,
          expiresAt,
          nowSec
        )
        .run();

      await sendTelegramMessage(
        c.env.TELEGRAM_BOT_TOKEN,
        existingUser.telegram_chat_id,
        [
          `🔐 <b>Your StockMonitor Login OTP:</b>`,
          ``,
          `<code>${otp}</code>`,
          ``,
          `Enter this 6-digit code on the website to sign in. Valid for 10 minutes.`,
        ].join('\n')
      );

      return c.json({
        mode: 'DIRECT_OTP',
        purpose: 'LOGIN',
        token,
        phoneNumber: phone,
        message: 'A 6-digit login OTP has been sent directly to your Telegram chat.',
      });
    }

    // New user -> Telegram deep-link to link chat_id & send 6-digit registration OTP
    await c.env.DB.prepare(
      `INSERT INTO auth_sessions
       (token, phone_number, purpose, step, expires_at, created_at)
       VALUES (?, ?, 'REGISTER', 'AWAITING_TELEGRAM', ?, ?)`
    )
      .bind(token, phone, expiresAt, nowSec)
      .run();

    const botUsername = (c.env.TELEGRAM_BOT_USERNAME || '').replace(/^@/, '');
    const telegramDeepLink = `https://t.me/${botUsername}?start=reg_${token}`;

    return c.json({
      mode: 'LINK_TELEGRAM',
      purpose: 'REGISTER',
      token,
      phoneNumber: phone,
      telegramDeepLink,
      botUsername,
      message: 'Open our Telegram bot to confirm your phone number and receive your 6-digit OTP.',
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to initiate OTP.';
    return c.json({ error: msg }, 400);
  }
});

/**
 * GET /api/auth/session-status?token=...
 * Polled by the web UI during registration so it automatically transitions
 * to the 6-digit OTP input screen the moment the Telegram bot sends the OTP.
 */
authRoutes.get('/session-status', async (c) => {
  const token = c.req.query('token') || '';
  if (!token) {
    return c.json({ error: 'Missing token' }, 400);
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const session = await c.env.DB.prepare(
    `SELECT step, purpose, expires_at FROM auth_sessions WHERE token = ?`
  )
    .bind(token)
    .first<Pick<AuthSessionRow, 'step' | 'purpose' | 'expires_at'>>();

  if (!session || session.expires_at <= nowSec) {
    return c.json({ status: 'EXPIRED' });
  }

  return c.json({
    status: session.step,
    purpose: session.purpose,
  });
});

/**
 * POST /api/auth/verify-otp
 * Verifies the 6-digit OTP, creates user account on registration, and sets HttpOnly JWT cookie.
 */
authRoutes.post('/verify-otp', async (c) => {
  try {
    const body = await c.req.json<{ token?: string; otp?: string }>();
    const token = (body.token || '').trim();
    const otp = (body.otp || '').trim();

    if (!token || !/^\d{6}$/.test(otp)) {
      return c.json({ error: 'Please enter a valid 6-digit OTP.' }, 400);
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const session = await c.env.DB.prepare(
      `SELECT * FROM auth_sessions WHERE token = ?`
    )
      .bind(token)
      .first<AuthSessionRow>();

    if (!session || session.expires_at <= nowSec) {
      return c.json({ error: 'OTP session expired. Please request a new code.' }, 400);
    }

    if (session.step !== 'AWAITING_OTP' || !session.otp_hash || !session.telegram_chat_id) {
      return c.json({ error: 'Please confirm your phone in Telegram first to receive your OTP.' }, 400);
    }

    if (session.attempts >= MAX_OTP_ATTEMPTS) {
      return c.json({ error: 'Too many incorrect attempts. Please request a new OTP.' }, 429);
    }

    const candidateHash = await hashOtp(otp, session.token);
    if (candidateHash !== session.otp_hash) {
      await c.env.DB.prepare(
        `UPDATE auth_sessions SET attempts = attempts + 1 WHERE token = ?`
      )
        .bind(token)
        .run();
      return c.json({ error: 'Incorrect OTP code. Please try again.' }, 401);
    }

    // Mark session verified
    await c.env.DB.prepare(
      `UPDATE auth_sessions SET step = 'VERIFIED' WHERE token = ?`
    )
      .bind(token)
      .run();

    // Fetch or create user
    let user = await c.env.DB.prepare(
      `SELECT * FROM users WHERE phone_number = ?`
    )
      .bind(session.phone_number)
      .first<UserRow>();

    if (!user) {
      const insertRes = await c.env.DB.prepare(
        `INSERT INTO users (phone_number, telegram_chat_id, telegram_first_name, created_at)
         VALUES (?, ?, ?, ?)`
      )
        .bind(
          session.phone_number,
          session.telegram_chat_id,
          session.telegram_first_name,
          nowSec
        )
        .run();

      user = {
        id: Number(insertRes.meta.last_row_id),
        phone_number: session.phone_number,
        telegram_chat_id: session.telegram_chat_id,
        telegram_first_name: session.telegram_first_name,
        created_at: nowSec,
      };

      // Welcome confirmation in Telegram
      await sendTelegramMessage(
        c.env.TELEGRAM_BOT_TOKEN,
        user.telegram_chat_id,
        `✅ <b>Registration complete!</b> Welcome to StockMonitor AI, ${escapeHtml(user.telegram_first_name || 'Investor')}. Add your stocks &amp; share quantities on the website to receive daily 30-min pre-market AI briefings here.`
      ).catch(() => {});
    }

    const jwt = await signSessionJwt(
      {
        userId: user.id,
        phoneNumber: user.phone_number,
        telegramChatId: user.telegram_chat_id,
      },
      c.env.JWT_SECRET
    );

    const isSecure = new URL(c.req.url).protocol === 'https:';
    setCookie(c, SESSION_COOKIE_NAME, jwt, {
      httpOnly: true,
      sameSite: 'Lax',
      secure: isSecure,
      path: '/',
      maxAge: 30 * 24 * 3600,
    });

    return c.json({
      user: {
        id: user.id,
        phoneNumber: user.phone_number,
        firstName: user.telegram_first_name,
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'OTP verification failed.';
    return c.json({ error: msg }, 500);
  }
});

authRoutes.get('/me', async (c) => {
  const token = getCookie(c, SESSION_COOKIE_NAME);
  if (!token) {
    return c.json({ user: null });
  }
  const payload = await verifySessionJwt(token, c.env.JWT_SECRET);
  if (!payload) {
    return c.json({ user: null });
  }
  const user = await c.env.DB.prepare(
    `SELECT id, phone_number, telegram_first_name, created_at FROM users WHERE id = ?`
  )
    .bind(payload.userId)
    .first<Pick<UserRow, 'id' | 'phone_number' | 'telegram_first_name' | 'created_at'>>();

  if (!user) {
    return c.json({ user: null });
  }

  return c.json({
    user: {
      id: user.id,
      phoneNumber: user.phone_number,
      firstName: user.telegram_first_name,
    },
  });
});

authRoutes.post('/logout', (c) => {
  deleteCookie(c, SESSION_COOKIE_NAME, { path: '/' });
  return c.json({ ok: true });
});
