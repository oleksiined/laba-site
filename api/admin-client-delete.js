// Vercel Serverless Function — POST /api/admin-client-delete   (admin only)
// Permanently deletes clients together with all of their orders.
// A client is not a separate table: it is the set of orders sharing one client name,
// so deleting a client means deleting those orders and everything attached to them
// (samples by FK cascade, order_events, document_orders, documents and their files).
//
// Body: { clients: [{ name, ids: [<order uuid>, ...] }, ...] }
//
// Safety rule: a client is deleted only if EVERY one of its orders is either
//   - cancelled, or
//   - new and not paid (payment is not paid / partial).
// A client with a done, closed, in-work, waiting or paid order is skipped untouched.
// The order delete itself is conditional on the same status, so an order that
// changed meanwhile is not removed.
//
// Response: { ok, deleted: [{name, orders:[order_num]}], skipped: [{name, reason}] }

const { requireAdmin, applyCors } = require('./_auth');
const { sb, cfg } = require('./_adm-sb');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_CLIENTS = 50;
const MAX_ORDERS = 200;

function paymentState(p) {
  if (p == null) return '';
  if (typeof p === 'string') {
    const t = p.trim();
    if (t.startsWith('{')) { try { return String(JSON.parse(t).status || ''); } catch (_) { return ''; } }
    return t;
  }
  if (typeof p === 'object') return String(p.status || '');
  return '';
}

function blockReason(o) {
  if (o.status === 'cancelled') return null;
  if (o.status === 'new') {
    const pay = paymentState(o.payment);
    if (pay === 'paid' || pay === 'partial') return `${o.order_num}: замовлення оплачене`;
    return null;
  }
  const labels = { waiting: 'очікує зразки', work: 'у роботі', done: 'виконане', closed: 'закрите' };
  return `${o.order_num}: замовлення ${labels[o.status] || o.status}`;
}

async function removeStorageObjects(docs) {
  const c = cfg();
  const byBucket = {};
  for (const d of docs) {
    if (d.storage_bucket && d.storage_path) (byBucket[d.storage_bucket] = byBucket[d.storage_bucket] || []).push(d.storage_path);
  }
  for (const [bucket, prefixes] of Object.entries(byBucket)) {
    try {
      await fetch(`${c.url}/storage/v1/object/${encodeURIComponent(bucket)}`, {
        method: 'DELETE',
        headers: { apikey: c.key, Authorization: 'Bearer ' + c.key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefixes }),
      });
    } catch (e) {
      console.warn('admin-client-delete storage cleanup failed (non-fatal):', bucket, e.message);
    }
  }
}

async function cleanupOrderData(nums) {
  const list = nums.map(n => encodeURIComponent('"' + n.replace(/"/g, '') + '"')).join(',');
  const direct = (await sb('GET', `documents?order_id=in.(${list})&select=id,order_id,storage_bucket,storage_path`)) || [];
  const links = (await sb('GET', `document_orders?order_id=in.(${list})&select=document_id,order_id`)) || [];
  const ids = [...new Set([...direct.map(d => d.id), ...links.map(l => l.document_id)])];

  let docs = direct.slice();
  const extra = ids.filter(id => !direct.some(d => d.id === id));
  if (extra.length) {
    const more = (await sb('GET', `documents?id=in.(${extra.join(',')})&select=id,order_id,storage_bucket,storage_path`)) || [];
    docs = docs.concat(more);
  }

  const shared = new Set();
  if (ids.length) {
    const others = (await sb('GET', `document_orders?document_id=in.(${ids.join(',')})&select=document_id,order_id`)) || [];
    for (const l of others) if (!nums.includes(l.order_id)) shared.add(l.document_id);
    for (const d of docs) if (d.order_id && !nums.includes(d.order_id)) shared.add(d.id);
  }
  const removable = docs.filter(d => !shared.has(d.id));

  if (ids.length) await sb('DELETE', `document_orders?document_id=in.(${ids.join(',')})&order_id=in.(${list})`);
  if (removable.length) {
    await removeStorageObjects(removable);
    await sb('DELETE', `documents?id=in.(${removable.map(d => d.id).join(',')})`);
  }
  await sb('DELETE', `order_events?order_num=in.(${list})`);
}

module.exports = async function handler(req, res) {
  applyCors(req, res, 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!requireAdmin(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });
  if (!cfg()) return res.status(500).json({ ok: false, error: 'Supabase not configured' });

  let body;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; }
  catch (_) { return res.status(400).json({ ok: false, error: 'Invalid JSON' }); }

  const clients = body && Array.isArray(body.clients) ? body.clients : null;
  if (!clients || !clients.length || clients.length > MAX_CLIENTS) {
    return res.status(400).json({ ok: false, error: 'Invalid clients' });
  }
  let total = 0;
  for (const c of clients) {
    if (!c || typeof c.name !== 'string' || !c.name.trim() || !Array.isArray(c.ids) || !c.ids.length
        || !c.ids.every(i => UUID_RE.test(String(i)))) {
      return res.status(400).json({ ok: false, error: 'Invalid clients' });
    }
    total += c.ids.length;
  }
  if (total > MAX_ORDERS) return res.status(400).json({ ok: false, error: 'Too many orders' });

  try {
    const allIds = [...new Set(clients.flatMap(c => c.ids.map(String)))];
    const rows = (await sb('GET', `orders?id=in.(${allIds.join(',')})&select=id,order_num,status,payment`)) || [];
    const byId = new Map(rows.map(r => [r.id, r]));

    const deleted = [];
    const skipped = [];

    for (const c of clients) {
      const ids = [...new Set(c.ids.map(String))];
      const orders = ids.map(i => byId.get(i));
      if (orders.some(o => !o)) {
        skipped.push({ name: c.name, reason: 'замовлення не знайдено, оновіть сторінку' });
        continue;
      }
      const reasons = orders.map(blockReason).filter(Boolean);
      if (reasons.length) {
        skipped.push({ name: c.name, reason: reasons.join('; ') });
        continue;
      }

      // conditional delete: an order whose status changed meanwhile is left in place
      const removed = (await sb(
        'DELETE',
        `orders?id=in.(${ids.join(',')})&status=in.(cancelled,new)&select=id,order_num`,
        undefined,
        'return=representation',
      )) || [];
      if (removed.length !== ids.length) {
        skipped.push({ name: c.name, reason: 'статус замовлень змінили паралельно, видалено частково (' + removed.length + ' з ' + ids.length + ')' });
      }
      const nums = removed.map(r => r.order_num).filter(Boolean);
      if (nums.length) {
        try { await cleanupOrderData(nums); }
        catch (e) { console.warn('admin-client-delete cleanup failed (non-fatal):', e.message); }
        deleted.push({ name: c.name, orders: nums });
        console.log('admin-client-delete', JSON.stringify({ client: c.name, orders: nums }));
      }
    }

    return res.status(200).json({ ok: true, deleted, skipped });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
};
