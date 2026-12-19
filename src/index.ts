import { Hono } from 'hono';
import { authRoutes } from './routes/auth';
import { portfolioRoutes } from './routes/portfolio';
import { processPreMarketCron } from './services/schedulerService';
import { handleTelegramUpdate, type TelegramUpdate } from './services/telegramService';
import type { Env } from './types';

const app = new Hono<{ Bindings: Env }>();

// Health check
app.get('/api/health', (c) =>
  c.json({
    ok: true,
    service: 'StockMonitor AI',
    timestamp: new Date().toISOString(),
  })
);

// Auth & Portfolio REST APIs
app.route('/api/auth', authRoutes);
app.route('/api/portfolio', portfolioRoutes);

// Telegram Bot Webhook endpoint
app.post('/api/telegram/webhook', async (c) => {
  const configuredSecret = c.env.TELEGRAM_WEBHOOK_SECRET;
  if (configuredSecret) {
    const incomingSecret = c.req.header('X-Telegram-Bot-Api-Secret-Token');
    if (incomingSecret !== configuredSecret) {
      return c.json({ error: 'Invalid webhook secret' }, 403);
    }
  }

  try {
    const update = await c.req.json<TelegramUpdate>();
    await handleTelegramUpdate(update, c.env);
    return c.json({ ok: true });
  } catch (err) {
    console.error('Telegram webhook error:', err);
    return c.json({ ok: false }, 200); // Always return 200 so Telegram doesn't infinitely retry
  }
});

// Serve Static Frontend Assets with SPA fallback to index.html for client-side routes
app.all('*', async (c) => {
  const assetRes = await c.env.ASSETS.fetch(c.req.raw);
  if (assetRes.status === 404 && c.req.method === 'GET' && !c.req.path.startsWith('/api/')) {
    const indexUrl = new URL('/index.html', c.req.url);
    return c.env.ASSETS.fetch(new Request(indexUrl, c.req.raw));
  }
  return assetRes;
});

export default {
  fetch: app.fetch,
  async scheduled(
    _controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext
  ): Promise<void> {
    ctx.waitUntil(
      processPreMarketCron(env, new Date()).then((summary) => {
        console.log('Pre-Market Cron Summary:', JSON.stringify(summary));
      })
    );
  },
};
