// Vercel Serverless Function — PATCH /api/order-update
// Updates order fields in Supabase, then logs an event to order_events.
//
// Body: { id, ...fields, _event?: { event_type, description, old_values, new_values, entity_type, entity_id, actor_type } }
// _event is optional — if absent, no event is logged.

const https = require('https');

function httpsReq(hostname, path, key, method = 'PATCH', body = null) {
  return new Promise((resolve, reject) => {
    const headers = {
      'apikey':        key,
      'Authorization': `Bearer ${key}`,
      'Accept':        'application/json',
      'Prefer':        'return=minimal',
    };
    if (body) {
      headers['Content-Type']   = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(body);
    }
    const req = https.request({ hostname, path, method, headers }, r => {
      let raw = '';
      r.on('data', c => raw += c);
      r.on('end', () => resolve({ status: r.statusCode, body: raw }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

async function logEvent(host, key, orderNum, event) {
  if (!event || !orderNum) return;
  const payload = JSON.stringify({
    order_num:   orderNum,
    entity_type: event.entity_type  || 'order',
    entity_id:   event.entity_id    || orderNum,
    event_type:  event.event_type,
    actor_type:  event.actor_type   || 'employee',
    description: event.description  || null,
    old_values:  event.old_values   || null,
    new_values:  event.new_values   || null,
  });
  try {
    await httpsReq(host, '/rest/v1/order_events', key, 'POST', payload);
  } catch (e) {
    console.warn('logEvent error (non-fatal):', e.message);
  }
}

module.exports = async function handler(req, res) {
  const allowedOrigins = [
    'https://admin.laba.zemlerob.com.ua',
    'http://localhost:3000',
    'http://localhost:5500',
  ];
  const origin = req.headers.origin || '';
  if (allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }
  res.setHeader('Access-Control-Allow-Methods', 'PATCH, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!require('./_auth').requireAdmin(req, res)) return;
  if (req.method !== 'PATCH') return res.status(405).json({ error: 'Method not allowed' });

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) return res.status(500).json({ ok: false, error: 'Supabase not configured' });

  let body;
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  } catch {
    return res.status(400).json({ error: 'Invalid JSON' });
  }

  const { id, _event, ...fields } = body || {};
  if (!id) return res.status(400).json({ error: 'Missing order id' });

  // Only allow updating specific fields for safety
  const allowed = ['status', 'samples', 'payment', 'company', 'name', 'edrpou', 'phone', 'email', 'payer_type', 'notes'];
  const update = {};
  for (const k of allowed) {
    if (k in fields) update[k] = fields[k];
  }
  // payment_status is an alias for payment (DB column name)
  if ('payment_status' in fields) update['payment'] = fields['payment_status'];
  // Дані відправлення (вводяться вручну в адмінці): лише відомі ключі, рядки з обмеженою довжиною
  if ('shipment' in fields) {
    const sh = fields.shipment;
    if (sh === null) {
      update.shipment = null;
    } else if (sh && typeof sh === 'object' && !Array.isArray(sh)) {
      const clean = {};
      for (const k of ['ttn', 'sender', 'shipped_at', 'received_at']) {
        const v = sh[k];
        if (v == null || v === '') { clean[k] = ''; continue; }
        if (typeof v !== 'string' || v.length > 200) return res.status(400).json({ error: 'Invalid shipment.' + k });
        clean[k] = v.trim();
      }
      if (clean.ttn && !/^\d{14}$/.test(clean.ttn)) return res.status(400).json({ error: 'Invalid shipment.ttn (потрібно 14 цифр)' });
      for (const k of ['shipped_at', 'received_at']) {
        if (clean[k] && !/^\d{4}-\d{2}-\d{2}$/.test(clean[k])) return res.status(400).json({ error: 'Invalid shipment.' + k });
      }
      update.shipment = clean;
    } else {
      return res.status(400).json({ error: 'Invalid shipment' });
    }
  }
  if (!Object.keys(update).length) return res.status(400).json({ error: 'No fields to update' });

  const host = new URL(url).hostname;
  const payload = JSON.stringify(update);

  try {
    const result = await httpsReq(
      host,
      `/rest/v1/orders?id=eq.${encodeURIComponent(id)}`,
      key, 'PATCH', payload,
    );

    if (result.status >= 300) {
      return res.status(500).json({ ok: false, error: `Supabase ${result.status}: ${result.body}` });
    }

    // Resolve text order_num (e.g. "L260009") for event logging — id may be a UUID
    let orderNum = id;
    try {
      const numRes = await httpsReq(host, `/rest/v1/orders?id=eq.${encodeURIComponent(id)}&select=order_num`, key, 'GET');
      if (numRes.status < 300) {
        const rows = JSON.parse(numRes.body);
        if (rows[0]?.order_num) orderNum = rows[0].order_num;
      }
    } catch (_) {}

    // Log event server-side — non-fatal
    await logEvent(host, key, orderNum, _event);

    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
};
