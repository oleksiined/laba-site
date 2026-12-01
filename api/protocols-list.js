// GET /api/protocols-list   (admin only)  — протоколи з таблиці documents (document_type = 'protocol').
// Query: order=<order_num> — лише одного замовлення. Видалені (void) не повертаються.
'use strict';
const { requireAdmin, applyCors } = require('./_auth');
const { make } = require('./_protocol-sb');

module.exports = async function handler(req, res) {
  applyCors(req, res, 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!requireAdmin(req, res)) return;
  if (req.method !== 'GET') return res.status(405).json({ ok: false, error: 'Method not allowed' });
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) return res.status(500).json({ ok: false, error: 'Supabase not configured' });
  const sb = make(new URL(url).hostname, key);

  const order = new URL('https://x' + (req.url || '/')).searchParams.get('order') || '';
  let q = '/rest/v1/documents?document_type=eq.protocol&status=neq.void&order=created_at.desc&limit=500' +
    '&select=id,order_id,sample_id,file_name,status,visible_to_client,version,created_at,published_at,meta';
  if (order) {
    if (!/^[A-Za-z0-9_-]{3,40}$/.test(order)) return res.status(400).json({ ok: false, error: 'Invalid order' });
    q += `&order_id=eq.${encodeURIComponent(order)}`;
  }
  try {
    const r = await sb.call(q, 'GET');
    if (r.status >= 300) return res.status(500).json({ ok: false, error: `Supabase ${r.status}: ${r.body}` });
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ ok: true, protocols: sb.json(r.body) || [] });
  } catch (e) { return res.status(500).json({ ok: false, error: e.message }); }
};
