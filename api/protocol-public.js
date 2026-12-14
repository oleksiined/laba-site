// GET /api/protocol-public?num=L260082&t=<token>[&id=<uuid>]
// Публічна, але захищена підписаним токеном замовлення (_doctoken.js). Видає лише опубліковані протоколи.
//   з id    -> 302 на коротку підписану адресу PDF протоколу
//   без id  -> сторінка зі списком усіх опублікованих протоколів замовлення
'use strict';
const { verifyProtocolToken } = require('./_doctoken');
const { make } = require('./_protocol-sb');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const SHELL = (title, inner) =>
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">` +
  `<title>${esc(title)}</title><body style="font-family:Arial,sans-serif;max-width:560px;margin:10vh auto;padding:0 20px;color:#17191b">${inner}` +
  `<p style="margin-top:28px;font-size:13px"><a href="https://laba.zemlerob.com.ua" style="color:#17191b">laba.zemlerob.com.ua</a> · +380 67 181 99 67</p></body>`;
const page = (res, code, title, text) => {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(code).setHeader('Content-Type', 'text/html; charset=utf-8')
    .send(SHELL(title, `<h2>${esc(title)}</h2><p style="color:#60686F;line-height:1.5">${esc(text)}</p>`));
};

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ ok: false, error: 'Method not allowed' });
  const q = new URL('https://x' + (req.url || '/')).searchParams;
  const num = String(q.get('num') || '').trim().toUpperCase();
  const id = String(q.get('id') || '');
  if (!/^[LF]\d{6,8}$/.test(num) || !verifyProtocolToken(num, String(q.get('t') || ''))) {
    return page(res, 403, 'Посилання недійсне', 'Перевірте, що посилання скопійовано повністю, або зверніться до LABA.');
  }
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) return page(res, 500, 'Сервіс недоступний', 'Спробуйте пізніше.');
  const sb = make(new URL(url).hostname, key);

  try {
    const base = `/rest/v1/documents?document_type=eq.protocol&status=eq.published&visible_to_client=eq.true&order_id=eq.${encodeURIComponent(num)}`;
    if (id) {
      if (!UUID_RE.test(id)) return page(res, 404, 'Протокол недоступний', 'Зверніться до LABA.');
      const d = await sb.call(`${base}&id=eq.${id}&select=storage_bucket,storage_path&limit=1`, 'GET');
      const row = d.status < 300 ? (sb.json(d.body) || [])[0] : null;
      if (!row) return page(res, 404, 'Протокол недоступний', 'Його могли замінити або відкликати. Зверніться до LABA.');
      const s = await sb.call(`/storage/v1/object/sign/${row.storage_bucket}/${row.storage_path}`, 'POST', { expiresIn: 600 });
      const j = sb.json(s.body) || {};
      let signed = j.signedURL || j.signedUrl || j.signed_url || '';
      if (s.status >= 300 || !signed) return page(res, 502, 'Не вдалося відкрити протокол', 'Спробуйте пізніше або зверніться до LABA.');
      const b = url.replace(/\/$/, '');
      if (!signed.startsWith('http')) signed = b + (signed.startsWith('/storage/v1') ? '' : '/storage/v1') + (signed.startsWith('/') ? signed : '/' + signed);
      res.setHeader('Cache-Control', 'no-store');
      return res.redirect(302, signed);
    }
    const d = await sb.call(`${base}&select=id,sample_id,meta&order=created_at.asc&limit=100`, 'GET');
    const rows = d.status < 300 ? (sb.json(d.body) || []) : [];
    if (!rows.length) return page(res, 404, 'Протоколів поки немає', 'Опубліковані протоколи цього замовлення зʼявляться тут.');
    const tok = String(q.get('t'));
    const items = rows.map(r => {
      const m = r.meta || {};
      const href = `/api/protocol-public?num=${encodeURIComponent(num)}&t=${encodeURIComponent(tok)}&id=${r.id}`;
      return `<li style="margin:0 0 10px"><a href="${esc(href)}" style="color:#17191b;font-weight:700">Протокол № ${esc(m.protocol_num || '—')}</a>` +
        `<div style="color:#60686F;font-size:13px">${esc(m.sample_name || '')}${m.sample_name && r.sample_id ? ' · ' : ''}${r.sample_id ? 'зразок ' + esc(r.sample_id) : ''}</div></li>`;
    }).join('');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8')
      .send(SHELL('Протоколи ' + num, `<h2>Протоколи досліджень</h2><p style="color:#60686F">Замовлення № ${esc(num)}</p><ul style="padding-left:18px;line-height:1.5">${items}</ul>`));
  } catch (e) {
    return page(res, 500, 'Помилка', 'Спробуйте пізніше або зверніться до LABA.');
  }
};
