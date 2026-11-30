// Vercel Serverless Function — POST /api/orders-bulk   (admin only)
// Bulk status change for several orders at once.
//
// Body: { action: 'confirm' | 'cancel', ids: [<order uuid>, ...] }
//   confirm: new       -> waiting
//   cancel : new / waiting / work / done -> cancelled   (closed and cancelled are skipped)
//
// Each status change is a conditional PATCH (id in (...) AND status = <current>),
// so an order that changed meanwhile is skipped instead of being overwritten.
// Order events are written for every order that really changed.
//
// Response: { ok, changed: [{id, order_num, from}], skipped: [{id, order_num, status, reason}] }

const https = require('https');
const { requireAdmin, applyCors } = require('./_auth');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ACTIONS = {
  confirm: {
    from: ['new'],
    to: 'waiting',
    event: 'order_confirmed',
    desc: n => `Замовлення ${n} підтверджено — статус змінено на «очікує зразки»`,
    skipReason: s => 'підтвердити можна лише «Нове»',
  },
  cancel: {
    from: ['new', 'waiting', 'work', 'done'],
    to: 'cancelled',
    event: 'order_cancelled',
    desc: n => `Замовлення ${n} скасовано`,
    skipReason: s => (s === 'cancelled' ? 'вже скасоване' : 'завершені замовлення не скасовуються'),
  },
};

function httpsReq(host, path, key, method, body, extraHeaders) {
  return new Promise((resolve, reject) => {
    const headers = { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json', ...(extraHeaders || {}) };
    if (body) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(body);
    }
    const r = https.request({ hostname: host, path, method, headers }, resp => {
      let raw = '';
      resp.on('data', c => (raw += c));
      resp.on('end', () => resolve({ status: resp.statusCode, body: raw }));
    });
    r.on('error', reject);
    if (body) r.write(body);
    r.end();
  });
}

module.exports = async function handler(req, res) {
  applyCors(req, res, 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!requireAdmin(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) return res.status(500).json({ ok: false, error: 'Supabase not configured' });

  let body;
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  } catch {
    return res.status(400).json({ ok: false, error: 'Invalid JSON' });
  }
  body = body || {};

  const cfg = ACTIONS[body.action];
  if (!cfg) return res.status(400).json({ ok: false, error: 'Invalid action' });
  const ids = Array.isArray(body.ids) ? [...new Set(body.ids.map(String))] : null;
  if (!ids || !ids.length || ids.length > 200 || !ids.every(i => UUID_RE.test(i))) {
    return res.status(400).json({ ok: false, error: 'Invalid ids' });
  }

  const host = new URL(url).hostname;
  try {
    // 1) current state of the requested orders
    const cur = await httpsReq(host, `/rest/v1/orders?id=in.(${ids.join(',')})&select=id,order_num,status`, key, 'GET');
    if (cur.status >= 300) return res.status(500).json({ ok: false, error: `Supabase ${cur.status}: ${cur.body}` });
    const rows = JSON.parse(cur.body);
    const byId = new Map(rows.map(r => [r.id, r]));

    const skipped = [];
    const groups = {}; // current status -> [ids]
    for (const id of ids) {
      const r = byId.get(id);
      if (!r) {
        skipped.push({ id, order_num: null, status: null, reason: 'замовлення не знайдено' });
      } else if (!cfg.from.includes(r.status)) {
        skipped.push({ id, order_num: r.order_num, status: r.status, reason: cfg.skipReason(r.status) });
      } else {
        (groups[r.status] = groups[r.status] || []).push(id);
      }
    }

    // 2) conditional update per current status (never overwrites a concurrent change)
    const changed = [];
    for (const [from, group] of Object.entries(groups)) {
      const upd = await httpsReq(
        host,
        `/rest/v1/orders?id=in.(${group.join(',')})&status=eq.${encodeURIComponent(from)}&select=id,order_num`,
        key,
        'PATCH',
        JSON.stringify({ status: cfg.to }),
        { Prefer: 'return=representation' },
      );
      if (upd.status >= 300) {
        return res.status(500).json({ ok: false, error: `Supabase ${upd.status}: ${upd.body}`, changed });
      }
      const done = JSON.parse(upd.body);
      const doneIds = new Set(done.map(d => d.id));
      for (const d of done) changed.push({ id: d.id, order_num: d.order_num, from });
      for (const id of group) {
        if (!doneIds.has(id)) {
          const r = byId.get(id);
          skipped.push({ id, order_num: r.order_num, status: from, reason: 'статус змінили паралельно' });
        }
      }
    }

    // 3) order events for everything that really changed (non-fatal)
    if (changed.length) {
      const events = changed.map(c => ({
        order_num: c.order_num,
        entity_type: 'order',
        entity_id: c.order_num,
        event_type: cfg.event,
        actor_type: 'employee',
        description: cfg.desc(c.order_num),
        old_values: { status: c.from },
        new_values: { status: cfg.to },
      }));
      try {
        await httpsReq(host, '/rest/v1/order_events', key, 'POST', JSON.stringify(events));
      } catch (e) {
        console.warn('orders-bulk event log failed (non-fatal):', e.message);
      }
    }

    return res.status(200).json({ ok: true, to: cfg.to, changed, skipped });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
};
