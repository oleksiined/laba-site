// POST /api/protocol-action   (admin only)
// Body: { id, action: 'confirm'|'publish'|'unpublish'|'void', sample?: '<номер зразка замовлення>' }
//   confirm   — draft → approved; sample — необов'язково, щоб вказати зразок вручну. Зразок стає «Готовий».
//   publish   — approved → published (видно клієнту)
//   unpublish — published → approved
//   void      — анулювати протокол (зникає зі списків)
'use strict';
const { requireAdmin, applyCors } = require('./_auth');
const { make } = require('./_protocol-sb');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

module.exports = async function handler(req, res) {
  applyCors(req, res, 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!requireAdmin(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) return res.status(500).json({ ok: false, error: 'Supabase not configured' });
  const sb = make(new URL(url).hostname, key);

  let body; try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; } catch { return res.status(400).json({ ok: false, error: 'Invalid JSON' }); }
  const { id, action } = body || {};
  const sampleArg = body && typeof body.sample === 'string' ? body.sample : '';
  if (!UUID_RE.test(String(id || ''))) return res.status(400).json({ ok: false, error: 'Invalid id' });
  if (!['confirm', 'publish', 'unpublish', 'void'].includes(action)) return res.status(400).json({ ok: false, error: 'Invalid action' });

  try {
    const g = await sb.call(`/rest/v1/documents?id=eq.${id}&document_type=eq.protocol&select=id,order_id,sample_id,status,meta&limit=1`, 'GET');
    const doc = (sb.json(g.body) || [])[0];
    if (!doc) return res.status(404).json({ ok: false, error: 'Протокол не знайдено' });
    const num = (doc.meta && doc.meta.protocol_num) || '';
    const patch = {};
    let desc = '', extra = {};

    if (action === 'confirm') {
      if (doc.status !== 'draft') return res.status(409).json({ ok: false, error: 'Підтвердити можна лише чернетку' });
      const oRes = await sb.call(`/rest/v1/orders?order_num=eq.${encodeURIComponent(doc.order_id)}&select=id,samples&limit=1`, 'GET');
      const order = (sb.json(oRes.body) || [])[0];
      if (!order) return res.status(404).json({ ok: false, error: 'Замовлення не знайдено' });
      const target = sampleArg || doc.sample_id || '';
      const exists = (order.samples || []).some(s => s && s.num === target);
      if (!target || !exists) return res.status(400).json({ ok: false, error: 'Вкажіть зразок замовлення, до якого належить протокол' });
      patch.sample_id = target; patch.status = 'approved';
      patch.meta = { ...(doc.meta || {}), match: 'manual' };
      desc = `Підтверджено протокол №${num} для зразка ${target}`;
      const u = await sb.call(`/rest/v1/documents?id=eq.${id}`, 'PATCH', patch);
      if (u.status >= 300) return res.status(500).json({ ok: false, error: `БД ${u.status}: ${u.body}` });
      const r = await sb.call('/rest/v1/rpc/mark_sample_done', 'POST', { p_order_id: order.id, p_sample_num: target });
      const sr = r.status < 300 ? sb.json(r.body) : null;
      if (sr && sr.changed) desc += ' → зразок готовий' + (sr.new_status !== sr.old_status ? ', замовлення готове' : '');
      extra = { sample: target, sample_done: !!(sr && sr.changed), order_done: !!(sr && sr.new_status !== sr.old_status) };
    } else {
      if (action === 'publish') {
        if (doc.status !== 'approved') return res.status(409).json({ ok: false, error: 'Опублікувати можна лише підтверджений протокол' });
        patch.status = 'published'; patch.visible_to_client = true; patch.published_at = new Date().toISOString();
        desc = `Протокол №${num} опубліковано для клієнта`;
      } else if (action === 'unpublish') {
        if (doc.status !== 'published') return res.status(409).json({ ok: false, error: 'Протокол не опублікований' });
        patch.status = 'approved'; patch.visible_to_client = false;
        desc = `Публікацію протоколу №${num} знято`;
      } else {
        patch.status = 'void'; patch.visible_to_client = false;
        desc = `Протокол №${num} анульовано`;
      }
      const u = await sb.call(`/rest/v1/documents?id=eq.${id}`, 'PATCH', patch);
      if (u.status >= 300) return res.status(500).json({ ok: false, error: `БД ${u.status}: ${u.body}` });
    }

    await sb.logEvent(doc.order_id, { entity_type: 'document', entity_id: doc.sample_id || doc.order_id, event_type: 'protocol_' + action, description: desc, new_values: { protocol_num: num, status: patch.status } });
    return res.status(200).json({ ok: true, status: patch.status, ...extra });
  } catch (e) { return res.status(500).json({ ok: false, error: e.message }); }
};
