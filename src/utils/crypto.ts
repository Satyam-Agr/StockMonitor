import { SignJWT, jwtVerify } from 'jose';
import type { JwtUserPayload } from '../types';

/**
 * Normalize phone input into E.164-like format (+<digits>).
 * Defaults 10-digit numbers without country code to +91 (India).
 */
export function normalizePhoneNumber(raw: string): string {
  const cleaned = raw.trim().replace(/[\s\-().]/g, '');
  if (!cleaned) {
    throw new Error('Phone number is required.');
  }

  let digits = cleaned.startsWith('+') ? cleaned.slice(1) : cleaned;
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  digits = digits.replace(/\D/g, '');

  if (digits.length === 10) {
    // Default 10-digit numbers to India (+91)
    digits = `91${digits}`;
  }

  if (digits.length < 10 || digits.length > 15) {
    throw new Error('Please enter a valid phone number with country code (e.g., +919876543210 or +14155551234).');
  }

  return `+${digits}`;
}

/**
 * Compare two phone numbers safely by normalized E.164 digits.
 */
export function phoneNumbersMatch(a: string, b: string): boolean {
  try {
    return normalizePhoneNumber(a) === normalizePhoneNumber(b);
  } catch {
    return false;
  }
}

/**
 * Generate cryptographically secure 6-digit numeric OTP.
 */
export function generateSixDigitOtp(): string {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  const code = buf[0] % 1_000_000;
  return code.toString().padStart(6, '0');
}

/**
 * Generate URL-safe random token (fits Telegram's 64-char /start payload limit).
 */
export function generateRandomToken(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  let hex = '';
  for (const b of bytes) {
    hex += b.toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * SHA-256 hex digest using Web Crypto API.
 */
export async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashOtp(otp: string, tokenSalt: string): Promise<string> {
  return sha256Hex(`${tokenSalt}:${otp.trim()}`);
}

export async function signSessionJwt(payload: JwtUserPayload, secret: string): Promise<string> {
  const key = new TextEncoder().encode(secret);
  return new SignJWT({
    userId: payload.userId,
    phoneNumber: payload.phoneNumber,
    telegramChatId: payload.telegramChatId,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('30d')
    .sign(key);
}

export async function verifySessionJwt(token: string, secret: string): Promise<JwtUserPayload | null> {
  try {
    const key = new TextEncoder().encode(secret);
    const { payload } = await jwtVerify(token, key);
    if (
      typeof payload.userId !== 'number' ||
      typeof payload.phoneNumber !== 'string' ||
      typeof payload.telegramChatId !== 'string'
    ) {
      return null;
    }
    return {
      userId: payload.userId,
      phoneNumber: payload.phoneNumber,
      telegramChatId: payload.telegramChatId,
    };
  } catch {
    return null;
  }
}
