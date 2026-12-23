// GET /api/privat-sync — cron кожні 10 хв.
// Читає надходження з API «Автоклієнт» ПриватБанку, знаходить номер замовлення
// в призначенні платежу, оновлює статус оплати й пише команді в Telegram.

const https = require('https');
const { isCron, isAdmin } = require('./_auth');

const DAYS_BACK = 3;
const ORDER_RE = /(?<![A-Za-zА-Яа-яІіЇїЄє0-9])([LF])\s?(\d{6})(?!\d)/gi;
const LAB_RE = /лаборатор|досліджен|аналіз/i;
const money = n => Number(n || 0).toLocaleString('uk-UA') + ' грн';

function request(url, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const h = { ...headers };
    if (body) h['Content-Length'] = Buffer.byteLength(body);
    const req = https.request(url, { method, headers: h }, r => {
      const chunks = [];
      r.on('data', c => chunks.push(Buffer.from(c)));
      r.on('end', () => resolve({ status: r.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.setTimeout(8000, () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

async function supa(path, { method = 'GET', body } = {}) {
  const key = process.env.SUPABASE_SERVICE_KEY;
  const res = await request(`${process.env.SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: { 'apikey': key, 'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json', 'Prefer': 'return=minimal' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status >= 300) throw new Error(`Supabase ${res.status}: ${res.body.slice(0, 200)}`);
  return res.body ? JSON.parse(res.body) : null;
}

async function telegram(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN, chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return;
  try {
    await request(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text }),
    });
  } catch (e) {
    console.warn('[privat-sync] Telegram error:', e.message);
  }
}

// ДД-ММ-РРРР за київським часом
function bankDate(ms) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Kyiv', day: '2-digit', month: '2-digit', year: 'numeric' })
    .format(new Date(ms)).replace(/\//g, '-');
}

async function incoming() {
  const out = [];
  let followId = '';
  for (let page = 0; page < 20; page++) {
    const q = new URLSearchParams({ startDate: bankDate(Date.now() - DAYS_BACK * 86400000), limit: '100' });
    if (process.env.PRIVAT_ACC) q.set('acc', process.env.PRIVAT_ACC);
    // потрібен лише для групових токенів (група ФОП)
    if (process.env.PRIVAT_ID) q.set('id', process.env.PRIVAT_ID);
    if (followId) q.set('followId', followId);
    const res = await request(`https://acp.privatbank.ua/api/statements/transactions?${q}`, {
      headers: { 'User-Agent': 'laba-zemlerob', 'token': process.env.PRIVAT_API_TOKEN, 'Content-Type': 'application/json;charset=utf8' },
    });
    const data = res.status === 200 ? JSON.parse(res.body) : null;
    if (!data || data.status !== 'SUCCESS') throw new Error(`PrivatBank ${res.status}: ${res.body.slice(0, 200)}`);
    // лише проведені надходження в гривні
    out.push(...(data.transactions || []).filter(t =>
      t.TRANTYPE === 'C' && t.PR_PR === 'r' && t.FL_REAL === 'r' && t.CCY === 'UAH' && t.REF));
    if (!data.exist_next_page) return out;
    followId = data.next_page_id;
  }
  return out;
}

const logEvent = (orderNum, entityId, eventType, description, newValues) => supa('order_events', {
  method: 'POST',
  body: { order_num: orderNum, entity_type: 'payment', entity_id: entityId, event_type: eventType, actor_type: 'system', description, new_values: newValues },
});

async function seen(entityId) {
  const rows = await supa(`order_events?entity_id=eq.${encodeURIComponent(entityId)}&select=id&limit=1`);
  return rows.length > 0;
}

async function processTx(t) {
  const ref = `bank:${t.REF}${t.REFN || ''}`;
  if (await seen(ref)) return false;

  const amount = Number(t.SUM);
  const purpose = String(t.OSND || '');
  const info = `💰 ${money(amount)}\n🏦 ${t.AUT_CNTR_NAM || '—'}\n📝 ${purpose}`;
  const nums = [...new Set([...purpose.matchAll(ORDER_RE)].map(m => m[1].toUpperCase() + m[2]))];

  const orders = nums.length
    ? await supa(`orders?order_num=in.(${nums.join(',')})&select=order_num,total,payment,payment_details,status`)
    : [];

  if (orders.length !== 1) {
    // рахунок компанії отримує й інші платежі: пишемо лише про схожі на лабораторні
    if (!nums.length && !LAB_RE.test(purpose)) return false;
    await telegram(`⚠️ Надходження треба перевірити вручну\n${info}`);
    await logEvent('BANK', ref, 'payment_updated', 'Надходження без однозначного замовлення', { amount, purpose });
    return true;
  }

  const order = orders[0], num = order.order_num;
  const details = order.payment_details || {};
  const bank = { ...(details.bank || {}), [ref]: { amount, at: t.DAT_OD, payer: t.AUT_CNTR_NAM } };
  const paidSum = Object.values(bank).reduce((s, p) => s + p.amount, Number(details.liqpay?.amount || 0));
  const full = paidSum + 0.01 >= Number(order.total);
  const cancelled = order.status === 'cancelled';

  await supa(`orders?order_num=eq.${num}`, {
    method: 'PATCH',
    body: {
      payment_details: { ...details, bank },
      // повну оплату не понижуємо, скасовані замовлення не чіпаємо
      ...(cancelled ? {} : { payment: full || order.payment === 'paid' ? 'paid' : 'partial' }),
    },
  });
  await logEvent(num, ref, 'payment_received', `Оплата за рахунком: ${amount} грн`, { amount, full, payer: t.AUT_CNTR_NAM });

  const head = cancelled ? `⚠️ Оплата за скасованим замовленням ${num}`
    : full ? `✅ Оплачено замовлення ${num} (за рахунком)`
    : `🟡 Часткова оплата ${num}: ${money(paidSum)} з ${money(order.total)}`;
  await telegram(`${head}\n${info}`);
  return true;
}

module.exports = async function handler(req, res) {
  if (!isCron(req) && !isAdmin(req)) return res.status(401).json({ ok: false, error: 'Unauthorized' });
  if (!process.env.PRIVAT_API_TOKEN) return res.status(200).json({ ok: true, skipped: 'PRIVAT_API_TOKEN not set' });

  try {
    const txs = await incoming();
    let processed = 0;
    for (const t of txs) if (await processTx(t)) processed++;
    console.log(`[privat-sync] incoming=${txs.length} processed=${processed}`);
    return res.status(200).json({ ok: true, incoming: txs.length, processed });
  } catch (e) {
    console.error('[privat-sync]', e.message);
    return res.status(502).json({ ok: false, error: e.message });
  }
};
