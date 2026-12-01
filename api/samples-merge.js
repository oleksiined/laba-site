// Vercel Serverless Function — POST /api/samples-merge   (admin only)
// Об'єднує кілька зразків одного замовлення в один під новим номером.
// Вся логіка перевірок і блокування рядка замовлення — у DB-функції public.merge_order_samples.
//
// Body: { id: <order uuid>, indices: [int, int, ...] }

const https = require('https');
const { requireAdmin, applyCors } = require('./_auth');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function httpsReq(host, path, key, method, body) {
  return new Promise((resolve, reject) => {
    const headers = { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' };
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

  const { id } = body;
  const indices = Array.isArray(body.indices) ? body.indices : null;
  if (!UUID_RE.test(String(id || ''))) return res.status(400).json({ ok: false, error: 'Invalid order id' });
  if (!indices || indices.length < 2 || indices.length > 500 || !indices.every(n => Number.isInteger(n) && n >= 0 && n < 10000)) {
    return res.status(400).json({ ok: false, error: 'Оберіть щонайменше два зразки' });
  }

  const host = new URL(url).hostname;
  try {
    const rpc = await httpsReq(host, '/rest/v1/rpc/merge_order_samples', key, 'POST',
      JSON.stringify({ p_order_id: id, p_indices: indices }));
    if (rpc.status >= 300) return res.status(500).json({ ok: false, error: `Supabase ${rpc.status}: ${rpc.body}` });
    const out = JSON.parse(rpc.body);
    if (!out || !out.ok) return res.status(409).json({ ok: false, error: (out && out.error) || 'Merge failed' });

    try {
      await httpsReq(host, '/rest/v1/order_events', key, 'POST', JSON.stringify({
        order_num: out.order_num,
        entity_type: 'sample',
        entity_id: out.new_num,
        event_type: 'samples_merged',
        actor_type: 'employee',
        description: `Об'єднано зразки ${(out.merged || []).join(', ')} → ${out.new_num}`,
        old_values: { samples: out.merged },
        new_values: { sample: out.new_num },
      }));
    } catch (e) {
      console.warn('samples-merge event log failed (non-fatal):', e.message);
    }

    return res.status(200).json({ ok: true, new_num: out.new_num, merged: out.merged, order_num: out.order_num });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
};
