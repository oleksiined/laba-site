// POST /api/protocol-send   (admin only)
// Body: { order: 'L260082', ids?: [uuid, ...], all?: true, to?: 'client@mail.ua', dry?: true }
//   ids  — надіслати вибрані протоколи (один або кілька); all — усі опубліковані протоколи замовлення
//   to   — адреса, якщо не вказана, береться orders.email
//   dry  — нічого не надсилати, лише повернути адресу і перелік протоколів для підтвердження в адмінці
// Лист містить лише посилання (підписані токеном замовлення), без вкладень. Надсилати можна лише опубліковані протоколи.
'use strict';
const { requireAdmin, applyCors } = require('./_auth');
const { make } = require('./_protocol-sb');
const { protocolToken } = require('./_doctoken');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,}$/;

const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function buildEmail(orderNum, docs, site) {
  const tok = protocolToken(orderNum);
  const link = id => `${site}/api/protocol-public?num=${encodeURIComponent(orderNum)}&t=${tok}&id=${id}`;
  const allLink = `${site}/api/protocol-public?num=${encodeURIComponent(orderNum)}&t=${tok}`;
  const phone = process.env.SUPPORT_PHONE_DISPLAY || '+380 67 181 99 67';
  const tel = process.env.SUPPORT_PHONE_TEL || '+380671819967';
  const hours = process.env.SUPPORT_HOURS || 'Пн–Пт 9:00–18:00';
  const one = docs.length === 1;
  const items = docs.map(d => {
    const m = d.meta || {};
    const sub = [m.sample_name, d.sample_id ? 'зразок ' + d.sample_id : ''].filter(Boolean).join(' · ');
    return `<tr><td style="padding:12px 0;border-top:1px solid #DEE2E5;">
      <div style="font-size:14px;line-height:20px;font-weight:700;">Протокол № ${esc(m.protocol_num || '—')}</div>
      ${sub ? `<div style="font-size:12px;line-height:18px;color:#737A80;">${esc(sub)}</div>` : ''}
      <a href="${link(d.id)}" style="display:inline-block;margin-top:8px;padding:9px 16px;background:#202326;color:#FFFFFF;border-radius:6px;font-size:13px;font-weight:700;text-decoration:none;">Відкрити протокол</a>
    </td></tr>`;
  }).join('');
  const html = `<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>LABA: протоколи досліджень</title></head>
<body style="margin:0;padding:0;background:#F2F4F5;font-family:Arial,Helvetica,sans-serif;color:#202326;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F2F4F5;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background:#FFFFFF;border-radius:8px;">
<tr><td style="padding:24px 28px 8px;"><img src="https://laba.zemlerob.com.ua/laba-logo.png" width="116" height="41" alt="LABA" style="display:block;width:116px;height:41px;font-size:28px;font-weight:700;color:#202326;"></td></tr>
<tr><td style="padding:8px 28px 0;">
<h1 style="margin:0 0 8px;font-size:24px;line-height:30px;letter-spacing:-0.5px;">${one ? 'Протокол досліджень готовий' : 'Протоколи досліджень готові'}</h1>
<p style="margin:0;font-size:14px;line-height:21px;color:#202326;">Замовлення № <strong>${esc(orderNum)}</strong>. ${one ? 'Протокол можна відкрити за посиланням нижче.' : 'Протоколи можна відкрити за посиланнями нижче.'}</p>
</td></tr>
<tr><td style="padding:16px 28px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${items}</table></td></tr>
${one ? '' : `<tr><td style="padding:14px 28px 0;font-size:13px;line-height:20px;"><a href="${allLink}" style="color:#202326;font-weight:700;">Усі протоколи замовлення на одній сторінці</a></td></tr>`}
<tr><td style="padding:18px 28px 0;font-size:12px;line-height:19px;color:#737A80;">Посилання особисте, не пересилайте його стороннім. Якщо посилання не відкривається, зверніться до нас.</td></tr>
<tr><td style="padding:22px 28px 26px;font-size:12px;line-height:19px;color:#737A80;border-top:0;">LABA · <a href="tel:${esc(tel)}" style="color:#737A80;">${esc(phone)}</a> · ${esc(hours)}<br><a href="${site}" style="color:#737A80;">laba.zemlerob.com.ua</a></td></tr>
</table></td></tr></table></body></html>`;
  const text = [
    one ? 'Протокол досліджень готовий' : 'Протоколи досліджень готові',
    `Замовлення № ${orderNum}`, '',
    ...docs.map(d => `Протокол № ${(d.meta || {}).protocol_num || '—'}${d.sample_id ? ' (зразок ' + d.sample_id + ')' : ''}: ${link(d.id)}`),
    ...(one ? [] : ['', `Усі протоколи: ${allLink}`]), '',
    'Посилання особисте, не пересилайте його стороннім.',
    `LABA · ${phone} · ${hours}`,
  ].join('\n');
  const nums = docs.map(d => (d.meta || {}).protocol_num).filter(Boolean);
  const subject = one
    ? `LABA: протокол${nums[0] ? ' № ' + nums[0] : ''}, замовлення № ${orderNum}`
    : `LABA: протоколи досліджень, замовлення № ${orderNum}`;
  return { html, text, subject, nums };
}

module.exports = async function handler(req, res) {
  applyCors(req, res, 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!requireAdmin(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) return res.status(500).json({ ok: false, error: 'Supabase not configured' });
  const sb = make(new URL(url).hostname, key);

  let body; try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; } catch { return res.status(400).json({ ok: false, error: 'Invalid JSON' }); }
  body = body || {};
  const order = String(body.order || '').trim().toUpperCase();
  if (!/^[LF]\d{6,8}$/.test(order)) return res.status(400).json({ ok: false, error: 'Invalid order' });
  const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
  if (!body.all && !ids.length) return res.status(400).json({ ok: false, error: 'Оберіть протоколи' });
  if (ids.length > 50 || ids.some(i => !UUID_RE.test(i))) return res.status(400).json({ ok: false, error: 'Invalid ids' });

  try {
    const oRes = await sb.call(`/rest/v1/orders?order_num=eq.${encodeURIComponent(order)}&select=order_num,email&limit=1`, 'GET');
    const ord = (sb.json(oRes.body) || [])[0];
    if (!ord) return res.status(404).json({ ok: false, error: 'Замовлення не знайдено' });

    let q = `/rest/v1/documents?document_type=eq.protocol&order_id=eq.${encodeURIComponent(order)}&select=id,sample_id,status,meta,created_at&order=created_at.asc&limit=200`;
    if (!body.all) q += `&id=in.(${ids.join(',')})`;
    const dRes = await sb.call(q, 'GET');
    if (dRes.status >= 300) return res.status(500).json({ ok: false, error: `БД ${dRes.status}: ${dRes.body}` });
    let docs = sb.json(dRes.body) || [];
    if (body.all) docs = docs.filter(d => d.status === 'published');
    else {
      const missing = ids.filter(i => !docs.some(d => d.id === i));
      if (missing.length) return res.status(404).json({ ok: false, error: 'Протокол не належить цьому замовленню' });
      const notPub = docs.filter(d => d.status !== 'published');
      if (notPub.length) return res.status(409).json({ ok: false, error: `Спочатку опублікуйте: №${notPub.map(d => (d.meta || {}).protocol_num || '—').join(', №')}` });
    }
    if (!docs.length) return res.status(409).json({ ok: false, error: 'Немає опублікованих протоколів для відправки' });

    const to = String(body.to || ord.email || '').trim();
    const list = docs.map(d => ({ id: d.id, protocol_num: (d.meta || {}).protocol_num || '', sample_id: d.sample_id || '', last_emailed_at: (d.meta || {}).last_emailed_at || null }));
    if (body.dry) return res.status(200).json({ ok: true, dry: true, to: ord.email || '', protocols: list });
    if (!EMAIL_RE.test(to)) return res.status(400).json({ ok: false, error: 'Вкажіть коректну email-адресу' });

    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) return res.status(500).json({ ok: false, error: 'RESEND_API_KEY не налаштовано' });
    const site = (process.env.SITE_URL || 'https://laba.zemlerob.com.ua').replace(/\/$/, '');
    const fromEmail = process.env.FROM_EMAIL || 'laba@zemlerob.com.ua';
    const mail = buildEmail(order, docs, site);

    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: `LABA Агро <${fromEmail}>`, to: [to], subject: mail.subject, text: mail.text, html: mail.html }),
    });
    if (!r.ok) {
      const err = await r.text();
      await sb.logEvent(order, { entity_type: 'document', entity_id: order, event_type: 'protocol_email_failed', description: `Не вдалося надіслати протоколи №${mail.nums.join(', №')} на ${to}`, new_values: { protocol_nums: mail.nums, to, error: err.slice(0, 300) } });
      return res.status(502).json({ ok: false, error: `Пошта: ${r.status} ${err.slice(0, 200)}` });
    }

    const at = new Date().toISOString();
    await Promise.all(docs.map(d => {
      const m = d.meta || {};
      return sb.call(`/rest/v1/documents?id=eq.${d.id}`, 'PATCH', { meta: { ...m, last_emailed_at: at, last_emailed_to: to, email_count: (Number(m.email_count) || 0) + 1 } }).catch(() => null);
    }));
    await sb.logEvent(order, { entity_type: 'document', entity_id: order, event_type: 'protocol_emailed', description: `Протоколи №${mail.nums.join(', №')} надіслано на ${to}`, new_values: { protocol_nums: mail.nums, to, count: docs.length } });
    return res.status(200).json({ ok: true, sent: docs.length, to, protocol_nums: mail.nums });
  } catch (e) { return res.status(500).json({ ok: false, error: e.message }); }
};
