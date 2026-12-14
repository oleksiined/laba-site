// POST /api/admin-order-docs { order_num, invoice, labels, to? }
// Надсилає клієнту лист лише з вибраними документами після створення замовлення.
'use strict';
const { sb, cors, readBody } = require('./_adm-sb');
const { sendConfirmationEmail } = require('./send-confirmation-email');

module.exports = async function handler(req, res) {
  cors(req, res, 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!require('./_auth').requireAdmin(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });
  const body = readBody(req);
  const num = String((body && body.order_num) || '').toUpperCase();
  const invoice = !!(body && body.invoice), labels = !!(body && body.labels);
  if (!/^[LF]\d{6,8}$/.test(num)) return res.status(400).json({ ok: false, error: 'Некоректний номер замовлення' });
  if (!invoice && !labels) return res.status(400).json({ ok: false, error: 'Не вибрано документи' });
  try {
    const rows = await sb('GET', 'orders?order_num=eq.' + encodeURIComponent(num) + '&select=*&limit=1');
    const o = rows && rows[0];
    if (!o) return res.status(404).json({ ok: false, error: 'Замовлення не знайдено' });
    const to = String((body && body.to) || o.email || '').trim();
    if (!to) return res.status(400).json({ ok: false, error: 'У клієнта немає email', field: 'client.email' });
    if (invoice) {
      const d = await sb('GET', 'documents?document_type=eq.invoice&status=eq.published&order_id=eq.' + encodeURIComponent(num) + '&select=id&limit=1');
      if (!d || !d[0]) return res.status(409).json({ ok: false, error: 'Рахунок ще не сформовано', code: 'invoice_missing' });
    }
    const order = {
      orderNum: o.order_num, items: o.items || [], samples: o.samples || [], delivery: o.delivery || {},
      payment: o.payment, total: o.total, discount: o.discount,
      client: { name: o.name, company: o.company, email: to, phone: o.phone },
    };
    await sendConfirmationEmail(order, { invoice, labels });
    const what = [invoice ? 'рахунок' : null, labels ? 'інструкцію та етикетки' : null].filter(Boolean).join(' і ');
    await sb('POST', 'order_events', {
      order_num: num, entity_type: 'document', entity_id: num, event_type: 'document_added', actor_type: 'employee',
      description: 'Клієнту надіслано ' + what + ' на ' + to, new_values: { invoice, labels, to },
    }, 'return=minimal').catch(() => {});
    return res.status(200).json({ ok: true, to });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message });
  }
};
