// Vercel Serverless Function — POST /api/liqpay-callback
// LiqPay calls this after payment (server_url in payment params).
// Verifies signature, records the payment on the order, notifies the team in Telegram.

const crypto = require('crypto');
const https  = require('https');

function request(url, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const h = { ...headers };
    if (body) h['Content-Length'] = Buffer.byteLength(body);
    const req = https.request(url, { method, headers: h }, r => {
      let raw = '';
      r.on('data', c => raw += c);
      r.on('end', () => resolve({ status: r.statusCode, body: raw }));
    });
    req.setTimeout(8000, () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

async function supa(path, { method = 'GET', body, prefer } = {}) {
  const key = process.env.SUPABASE_SERVICE_KEY;
  const res = await request(`${process.env.SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: {
      'apikey':        key,
      'Authorization': `Bearer ${key}`,
      'Content-Type':  'application/json',
      ...(prefer ? { 'Prefer': prefer } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status >= 300) throw new Error(`Supabase ${res.status}: ${res.body.slice(0, 200)}`);
  return res.body ? JSON.parse(res.body) : null;
}

async function telegram(text) {
  const token  = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return console.warn('[liqpay-callback] Telegram not configured');
  try {
    // Без parse_mode: імена клієнтів із символами _ * [ не ламають повідомлення
    const res = await request(`https://api.telegram.org/bot${token}/sendMessage`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ chat_id: chatId, text }),
    });
    if (res.status >= 300) console.warn('[liqpay-callback] Telegram', res.status, res.body.slice(0, 200));
  } catch (e) {
    console.warn('[liqpay-callback] Telegram error:', e.message);
  }
}

async function logEvent(orderNum, eventType, description, newValues) {
  try {
    await supa('order_events', {
      method: 'POST',
      prefer: 'return=minimal',
      body: {
        order_num: orderNum, entity_type: 'payment', entity_id: orderNum,
        event_type: eventType, actor_type: 'system', description, new_values: newValues,
      },
    });
  } catch (e) {
    console.warn('[liqpay-callback] event log error:', e.message);
  }
}

function readBody(req) {
  if (req.body && typeof req.body === 'object') return Promise.resolve(req.body);
  return new Promise(resolve => {
    let raw = typeof req.body === 'string' ? req.body : '';
    const done = () => resolve(Object.fromEntries(new URLSearchParams(raw)));
    if (raw) return done();
    req.on('data', chunk => raw += chunk);
    req.on('end', done);
  });
}

const money = n => Number(n || 0).toLocaleString('uk-UA') + ' грн';

module.exports = async function handler(req, res) {
  const ok = () => res.status(200).end();
  if (req.method !== 'POST') return ok();

  const privateKey = process.env.LIQPAY_PRIVATE_KEY;
  const { data, signature } = (await readBody(req)) || {};
  if (!privateKey || !data || !signature) return ok();

  const expected = crypto.createHash('sha1').update(privateKey + data + privateKey).digest('base64');
  if (expected !== signature) {
    console.warn('[liqpay-callback] Invalid signature');
    return ok();
  }

  let p;
  try {
    p = JSON.parse(Buffer.from(data, 'base64').toString('utf8'));
  } catch (e) {
    console.warn('[liqpay-callback] Cannot parse data:', e.message);
    return ok();
  }

  const { order_id: num, status, amount, currency, payment_id, err_description } = p;
  console.log(`[liqpay-callback] order=${num} status=${status} amount=${amount} ${currency}`);
  if (!num || !process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_KEY) return ok();

  if (status === 'sandbox') {
    await telegram(`🧪 Тестовий платіж LiqPay за замовленням ${num}: ${money(amount)}. Кошти не списані, статус оплати не змінено.`);
    return ok();
  }
  if (status === 'failure' || status === 'error') {
    await logEvent(num, 'payment_updated', `Оплата LiqPay не пройшла: ${err_description || status}`, { payment_id, status, amount });
    await telegram(`❌ Оплата не пройшла: замовлення ${num}, ${money(amount)}.\n${err_description || status}`);
    return ok();
  }
  if (status !== 'success') return ok(); // проміжні статуси

  try {
    const [order] = await supa(`orders?order_num=eq.${encodeURIComponent(num)}&select=name,company,phone,total,payment,payment_details`);
    if (!order) {
      await telegram(`⚠️ Отримано оплату ${money(amount)} за ${num}, але такого замовлення в базі немає. LiqPay ID: ${payment_id}`);
      return ok();
    }

    // LiqPay може надіслати той самий платіж повторно
    if (String(order.payment_details?.liqpay?.payment_id || '') === String(payment_id)) return ok();

    // Суму задає браузер, тому звіряємо її з сумою замовлення
    const full = currency === 'UAH' && Number(amount) + 0.01 >= Number(order.total);

    await supa(`orders?order_num=eq.${encodeURIComponent(num)}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: {
        // повну оплату не понижуємо
        payment: full || order.payment === 'paid' ? 'paid' : 'partial',
        payment_details: {
          ...(order.payment_details || {}),
          liqpay: { payment_id: String(payment_id), amount, currency, at: new Date().toISOString() },
        },
      },
    });

    const who = [order.company, order.name, order.phone].filter(Boolean).join(', ');
    await logEvent(num, 'payment_received', `Оплата LiqPay: ${amount} ${currency}`, { payment_id, amount, currency, full });
    await telegram(full
      ? `✅ Оплачено замовлення ${num}\n💰 ${money(amount)} (LiqPay)\n👤 ${who}`
      : `⚠️ Сума оплати не збігається: замовлення ${num}\nСплачено ${amount} ${currency}, треба ${money(order.total)}\n👤 ${who}`);
  } catch (e) {
    console.error('[liqpay-callback] record error:', e.message);
    await telegram(`⚠️ Оплата ${money(amount)} за ${num} пройшла, але не записалась у базу. LiqPay ID: ${payment_id}`);
    return res.status(500).end();
  }
  return ok();
};
