import type { AuthSessionRow, Env } from '../types';
import {
  generateSixDigitOtp,
  hashOtp,
  phoneNumbersMatch,
} from '../utils/crypto';
import { escapeHtml, formatPreMarketTelegramReport } from './reportFormatter';

export { escapeHtml, formatPreMarketTelegramReport };

export interface TelegramSendOptions {
  reply_markup?: Record<string, unknown>;
  disable_web_page_preview?: boolean;
}

export async function sendTelegramMessage(
  botToken: string,
  chatId: string | number,
  htmlText: string,
  options: TelegramSendOptions = {}
): Promise<void> {
  const url = `https://api.telegram.org/bot${botToken}/sendMessage`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: htmlText,
      parse_mode: 'HTML',
      disable_web_page_preview: options.disable_web_page_preview ?? true,
      ...(options.reply_markup ? { reply_markup: options.reply_markup } : {}),
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Telegram API error (${res.status}): ${body}`);
  }
}

interface TelegramMessage {
  chat: { id: number };
  from?: { id: number; first_name?: string; username?: string };
  text?: string;
  contact?: { phone_number: string; user_id?: number; first_name?: string };
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
}

/**
 * Processes incoming Telegram Bot updates (Webhook or local dev poller):
 *  1. `/start reg_<token>` -> asks user to confirm phone via 1-tap Contact button
 *  2. Contact shared -> verifies phone matches pending registration, issues 6-digit OTP
 *  3. `/status` -> tells user their linked phone number and active monitored stock count
 */
export async function handleTelegramUpdate(update: TelegramUpdate, env: Env): Promise<void> {
  const msg = update.message;
  if (!msg || !msg.chat?.id) return;

  const chatId = String(msg.chat.id);
  const firstName = msg.from?.first_name || 'Investor';
  const text = (msg.text || '').trim();
  const nowSec = Math.floor(Date.now() / 1000);

  if (text.startsWith('/start')) {
    const payload = text.split(/\s+/)[1] || '';

    if (payload.startsWith('reg_')) {
      const token = payload.slice(4).trim();
      const session = await env.DB.prepare(
        `SELECT * FROM auth_sessions WHERE token = ? AND expires_at > ? AND step = 'AWAITING_TELEGRAM'`
      )
        .bind(token, nowSec)
        .first<AuthSessionRow>();

      if (!session) {
        await sendTelegramMessage(
          env.TELEGRAM_BOT_TOKEN,
          chatId,
          `⚠️ This registration link has expired or was already used. Please request a fresh OTP on the StockMonitor website.`
        );
        return;
      }

      await env.DB.prepare(
        `UPDATE auth_sessions SET telegram_chat_id = ?, telegram_first_name = ? WHERE token = ?`
      )
        .bind(chatId, firstName, token)
        .run();

      await sendTelegramMessage(
        env.TELEGRAM_BOT_TOKEN,
        chatId,
        [
          `👋 Hi <b>${escapeHtml(firstName)}</b>!`,
          ``,
          `To verify your phone number (<code>${escapeHtml(session.phone_number)}</code>) and receive your <b>6-digit OTP</b>, tap the <b>"📱 Confirm Phone &amp; Get OTP"</b> button below.`,
          ``,
          `<i>(On Telegram Desktop? You can also reply with <code>CONFIRM</code> to receive your OTP.)</i>`,
        ].join('\n'),
        {
          reply_markup: {
            keyboard: [
              [
                {
                  text: '📱 Confirm Phone & Get OTP',
                  request_contact: true,
                },
              ],
            ],
            resize_keyboard: true,
            one_time_keyboard: true,
          },
        }
      );
      return;
    }

    await sendTelegramMessage(
      env.TELEGRAM_BOT_TOKEN,
      chatId,
      [
        `📈 <b>Welcome to StockMonitor AI!</b>`,
        ``,
        `Register or log in on the StockMonitor website to choose your Indian (NSE/BSE) &amp; US stocks. I'll send you a <b>Pre-Market AI Briefing 30 minutes before each stock's market opens</b>!`,
      ].join('\n')
    );
    return;
  }

  if (msg.contact?.phone_number || text.toUpperCase() === 'CONFIRM') {
    const session = await env.DB.prepare(
      `SELECT * FROM auth_sessions
       WHERE telegram_chat_id = ? AND step = 'AWAITING_TELEGRAM' AND expires_at > ?
       ORDER BY created_at DESC LIMIT 1`
    )
      .bind(chatId, nowSec)
      .first<AuthSessionRow>();

    if (!session) {
      await sendTelegramMessage(
        env.TELEGRAM_BOT_TOKEN,
        chatId,
        `ℹ️ No pending registration found. Start signup from the StockMonitor website first.`,
        { reply_markup: { remove_keyboard: true } }
      );
      return;
    }

    if (msg.contact?.phone_number && !phoneNumbersMatch(msg.contact.phone_number, session.phone_number)) {
      await sendTelegramMessage(
        env.TELEGRAM_BOT_TOKEN,
        chatId,
        `❌ The phone number on this Telegram account doesn't match <code>${escapeHtml(session.phone_number)}</code> entered on the website. Please restart signup using your Telegram phone number.`,
        { reply_markup: { remove_keyboard: true } }
      );
      return;
    }

    const otp = generateSixDigitOtp();
    const otpHash = await hashOtp(otp, session.token);

    await env.DB.prepare(
      `UPDATE auth_sessions SET otp_hash = ?, step = 'AWAITING_OTP' WHERE token = ?`
    )
      .bind(otpHash, session.token)
      .run();

    await sendTelegramMessage(
      env.TELEGRAM_BOT_TOKEN,
      chatId,
      [
        `🔐 <b>Your StockMonitor Registration OTP:</b>`,
        ``,
        `<code>${otp}</code>`,
        ``,
        `Enter this 6-digit code on the website to complete registration. Valid for 10 minutes.`,
      ].join('\n'),
      { reply_markup: { remove_keyboard: true } }
    );
    return;
  }

  if (text === '/status') {
    const user = await env.DB.prepare(
      `SELECT id, phone_number FROM users WHERE telegram_chat_id = ?`
    )
      .bind(chatId)
      .first<{ id: number; phone_number: string }>();

    if (!user) {
      await sendTelegramMessage(
        env.TELEGRAM_BOT_TOKEN,
        chatId,
        `You haven't linked an account yet. Visit the StockMonitor website to register!`
      );
      return;
    }

    const countRow = await env.DB.prepare(
      `SELECT COUNT(*) as cnt FROM holdings WHERE user_id = ?`
    )
      .bind(user.id)
      .first<{ cnt: number }>();

    await sendTelegramMessage(
      env.TELEGRAM_BOT_TOKEN,
      chatId,
      `✅ Linked Account: <code>${escapeHtml(user.phone_number)}</code>\n📊 Active Monitored Stocks: <b>${countRow?.cnt ?? 0}</b>`
    );
  }
}
