// Vercel Serverless Function — GET /api/order-doc?num=L260014&t=<token>&doc=invoice|labels-data
// Public, but gated by a signed per-order token (see _doctoken.js).
//   doc=invoice      -> 302 redirect to a short-lived signed URL of the stored invoice PDF
//   doc=labels-data  -> JSON with the raw label data for labels.html (no phone/email/payment data)

const https = require('https');
const { verifyOrderDocToken } = require('./_doctoken');

function req(host, path, key, method, body) {
  return new Promise((resolve, reject) => {
    const headers = { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' };
    if (body) { headers['Content-Type'] = 'application/json'; headers['Content-Length'] = Buffer.byteLength(body); }
    const r = https.request({ hostname: host, path, method: method || 'GET', headers }, resp => {
      let raw = '';
      resp.on('data', c => (raw += c));
      resp.on('end', () => resolve({ status: resp.statusCode, body: raw }));
    });
    r.on('error', reject);
    if (body) r.write(body);
    r.end();
  });
}

const page = (res, code, title, text) =>
  res.status(code).setHeader('Content-Type', 'text/html; charset=utf-8').send(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<title>${title}</title><body style="font-family:Arial,sans-serif;max-width:520px;margin:15vh auto;padding:0 20px;color:#17191b">` +
    `<h2>${title}</h2><p style="color:#60686F;line-height:1.5">${text}</p>` +
    `<p><a href="https://laba.zemlerob.com.ua" style="color:#17191b">laba.zemlerob.com.ua</a> · +380 67 181 99 67</p></body>`);

module.exports = async function handler(r, res) {
  if (r.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const num = String(r.query.num || '').trim().toUpperCase();
  const doc = String(r.query.doc || '');
  if (!/^[LF]\d{6,8}$/.test(num) || !verifyOrderDocToken(num, String(r.query.t || ''))) {
    return doc === 'labels-data'
      ? res.status(403).json({ ok: false, error: 'Недійсне посилання' })
      : page(res, 403, 'Посилання недійсне', 'Перевірте, що посилання скопійовано повністю, або зверніться до LABA.');
  }
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) return res.status(500).json({ ok: false, error: 'Not configured' });
  const host = new URL(url).hostname;

  try {
    if (doc === 'invoice') {
      const d = await req(host, `/rest/v1/documents?document_type=eq.invoice&status=eq.published&order_id=eq.${encodeURIComponent(num)}&select=storage_bucket,storage_path,file_name&order=created_at.desc&limit=1`, key);
      const row = d.status < 300 ? JSON.parse(d.body)[0] : null;
      if (!row) return page(res, 404, 'Рахунок ще формується', 'Спробуйте відкрити посилання за кілька хвилин. Якщо рахунок так і не зʼявився — напишіть нам.');
      const s = await req(host, `/storage/v1/object/sign/${row.storage_bucket}/${row.storage_path}`, key, 'POST', JSON.stringify({ expiresIn: 600 }));
      const p = s.status < 300 ? JSON.parse(s.body) : {};
      let signed = p.signedURL || p.signedUrl || p.signed_url || '';
      if (!signed) return page(res, 502, 'Не вдалося відкрити рахунок', 'Спробуйте пізніше або зверніться до LABA.');
      const base = url.replace(/\/$/, '');
      if (!signed.startsWith('http')) signed = base + (signed.startsWith('/storage/v1') ? '' : '/storage/v1') + (signed.startsWith('/') ? signed : '/' + signed);
      res.setHeader('Cache-Control', 'no-store');
      return res.redirect(302, signed);
    }

    if (doc === 'labels-data') {
      const o = await req(host, `/rest/v1/orders?order_num=eq.${encodeURIComponent(num)}&select=order_num,status,company,name,samples&limit=1`, key);
      const row = o.status < 300 ? JSON.parse(o.body)[0] : null;
      if (!row) return res.status(404).json({ ok: false, error: 'Замовлення не знайдено' });
      if (row.status === 'cancelled') return res.status(410).json({ ok: false, error: 'Замовлення скасоване' });
      const samples = (Array.isArray(row.samples) ? row.samples : []).map(s => ({
        material_id: s.material_id || s.materialId || '',
        sample_id: s.num || '',
        client_sample_name: (s.name && !/^Зразок \d+$/.test(s.name)) ? s.name : null,
        sampling_date: s.samplingDate || s.sampling_date || null,
        values: { field_location: s.field || '', depth: s.depth || '', crop: s.crop || '' },
        packages: s.packageName ? [s.packageName] : [],
        standalone_services: Array.isArray(s.additionals) ? s.additionals.filter(x => typeof x === 'string') : [],
      }));
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({ ok: true, orderNum: row.order_num, client: row.company || row.name || '', samples });
    }
    return res.status(400).json({ ok: false, error: 'Unknown doc' });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message });
  }
};
