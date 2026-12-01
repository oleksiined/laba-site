// GET /api/protocol-file?id=<uuid>   (admin only) — коротка (5 хв) підписана адреса для перегляду PDF протоколу.
'use strict';
const { requireAdmin, applyCors } = require('./_auth');
const { make } = require('./_protocol-sb');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

module.exports = async function handler(req, res) {
  applyCors(req, res, 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!requireAdmin(req, res)) return;
  if (req.method !== 'GET') return res.status(405).json({ ok: false, error: 'Method not allowed' });
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) return res.status(500).json({ ok: false, error: 'Supabase not configured' });
  const sb = make(new URL(url).hostname, key);
  const id = new URL('https://x' + (req.url || '/')).searchParams.get('id') || '';
  if (!UUID_RE.test(id)) return res.status(400).json({ ok: false, error: 'Invalid id' });
  try {
    const d = await sb.call(`/rest/v1/documents?id=eq.${id}&document_type=eq.protocol&select=storage_bucket,storage_path,file_name&limit=1`, 'GET');
    const row = (sb.json(d.body) || [])[0];
    if (!row) return res.status(404).json({ ok: false, error: 'Не знайдено' });
    const s = await sb.call(`/storage/v1/object/sign/${row.storage_bucket}/${row.storage_path}`, 'POST', { expiresIn: 300 });
    const j = sb.json(s.body) || {};
    const rel = j.signedURL || j.signedUrl || '';
    if (s.status >= 300 || !rel) return res.status(500).json({ ok: false, error: 'Не вдалося підписати адресу' });
    const base = url.replace(/\/$/, '');
    const full = rel.startsWith('http') ? rel : rel.startsWith('/storage/v1') ? base + rel : base + '/storage/v1' + (rel.startsWith('/') ? rel : '/' + rel);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ ok: true, url: full, file_name: row.file_name });
  } catch (e) { return res.status(500).json({ ok: false, error: e.message }); }
};
