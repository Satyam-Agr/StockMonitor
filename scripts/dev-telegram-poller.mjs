/**
 * Local Development Telegram Poller Bridge
 *
 * When running `npm run dev` on localhost:8787, Telegram's servers can't reach
 * localhost directly via webhook. Run `npm run dev:poller` in a second terminal
 * to poll Telegram `getUpdates` and forward them to http://localhost:8787/api/telegram/webhook!
 */
import fs from 'node:fs';
import path from 'node:path';

function loadDevVars() {
  const varsPath = path.resolve(process.cwd(), '.dev.vars');
  const vars = {};
  if (!fs.existsSync(varsPath)) {
    console.error('❌ Missing .dev.vars file. Copy .dev.vars.example to .dev.vars first.');
    process.exit(1);
  }
  const lines = fs.readFileSync(varsPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    vars[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return vars;
}

const env = loadDevVars();
const BOT_TOKEN = env.TELEGRAM_BOT_TOKEN;
const WEBHOOK_SECRET = env.TELEGRAM_WEBHOOK_SECRET || '';
const LOCAL_WEBHOOK_URL = process.env.LOCAL_WEBHOOK_URL || 'http://127.0.0.1:8787/api/telegram/webhook';

if (!BOT_TOKEN || BOT_TOKEN.includes('your_bot_token')) {
  console.error('❌ Please set a real TELEGRAM_BOT_TOKEN in .dev.vars');
  process.exit(1);
}

async function clearWebhook() {
  await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/deleteWebhook`);
}

async function pollLoop() {
  await clearWebhook();
  console.log(`🤖 Telegram local poller active -> forwarding updates to ${LOCAL_WEBHOOK_URL}`);
  let offset = 0;

  while (true) {
    try {
      const res = await fetch(
        `https://api.telegram.org/bot${BOT_TOKEN}/getUpdates?timeout=25&offset=${offset}`
      );
      const data = await res.json();
      if (data.ok && Array.isArray(data.result)) {
        for (const update of data.result) {
          offset = update.update_id + 1;
          const headers = { 'Content-Type': 'application/json' };
          if (WEBHOOK_SECRET) {
            headers['X-Telegram-Bot-Api-Secret-Token'] = WEBHOOK_SECRET;
          }
          const forwardRes = await fetch(LOCAL_WEBHOOK_URL, {
            method: 'POST',
            headers,
            body: JSON.stringify(update),
          });
          console.log(
            `➡️ Forwarded update #${update.update_id} (${update.message?.text || 'contact'}) -> HTTP ${forwardRes.status}`
          );
        }
      }
    } catch (err) {
      console.error('Poller error (retrying in 3s):', err.message || err);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

pollLoop();
