// Менеджерське створення замовлення в адмінці.
// GET  /api/admin-order-create?catalog=1        — пакети й окремі дослідження чинного каталогу
// GET  /api/admin-order-create?drafts=1         — список чернеток;  ?draft=<id> — одна чернетка
// POST /api/admin-order-create                  — { draft:true, ... } зберегти чернетку | { request_id, ... } створити замовлення
// POST /api/admin-order-create {action:'delete_draft', draft_id}
'use strict';
const crypto = require('crypto');
const { sb, cors, readBody } = require('./_adm-sb');
const A = require('./_adm-order');
const { loadClients } = require('./admin-clients');

async function loadCatalog() {
  const [pk, sv] = await Promise.all([
    sb('GET', 'catalog_packages?select=package_id,name,price,material_id,search_keywords&status=eq.active&order=sort_order'),
    sb('GET', 'catalog_services?select=service_id,name,price,material_id,search_keywords&status=eq.active&orderable_standalone=eq.true&order=sort_order'),
  ]);
  const list = [];
  (pk || []).forEach(p => list.push({ kind: 'package', id: p.package_id, name: p.name, price: p.price == null ? null : Number(p.price), material_id: p.material_id, kw: p.search_keywords || '' }));
  (sv || []).forEach(s => list.push({ kind: 'service', id: s.service_id, name: s.name, price: s.price == null ? null : Number(s.price), material_id: s.material_id, kw: s.search_keywords || '' }));
  return list;
}

function catalogMap(list) {
  const m = {};
  list.forEach(i => { m[i.kind + '|' + i.id] = i; });
  return m;
}

function fail(res, fields, message) {
  return res.status(400).json({ ok: false, error: message || 'Перевірте виділені поля', fields });
}

async function saveDraft(body, res) {
  const payload = body.payload;
  if (!payload || typeof payload !== 'object' || JSON.stringify(payload).length > 200000) {
    return res.status(400).json({ ok: false, error: 'Некоректні дані чернетки' });
  }
  const c = payload.client || {};
  const title = (payload.kind === 'field' ? 'Авт. відбір · ' : '') + A.str(c.name || c.contact || 'Без клієнта', 120);
  const row = { title, payload, created_by: A.str(body.created_by, 120) || null, updated_at: new Date().toISOString() };
  let saved;
  if (body.draft_id) {
    saved = await sb('PATCH', 'order_drafts?id=eq.' + encodeURIComponent(body.draft_id), row, 'return=representation');
    if (!saved || !saved[0]) saved = await sb('POST', 'order_drafts', row, 'return=representation');
  } else {
    saved = await sb('POST', 'order_drafts', row, 'return=representation');
  }
  return res.status(200).json({ ok: true, draft_id: saved[0].id });
}

async function createOrder(body, res) {
  const fields = {};
  const plan = Array.isArray(body.plan) && body.plan.length ? body.plan : null;
  const rowsIn = plan ? A.planRows(plan) : (Array.isArray(body.rows) ? body.rows : []);
  const sendInvoice = !!body.send_invoice;
  const sendLabels = !!body.send_labels;
  const kind = body.kind === 'field' ? 'field' : 'lab';
  const client = A.validateClient(body.client, { needEmail: sendInvoice || sendLabels }, fields);

  if (!/^[0-9a-f-]{16,64}$/i.test(String(body.request_id || ''))) return res.status(400).json({ ok: false, error: 'Відсутній ідентифікатор запиту' });

  if (!rowsIn.length) fields.rows = 'Додайте принаймні одне дослідження';
  const catalog = catalogMap(await loadCatalog());
  const rows = A.mergeRows(rowsIn);
  const lines = A.buildLines(rows, catalog, fields);

  const subtotal = lines.reduce((s, l) => s + A.cents(l.subtotal), 0) / 100;
  const dType = body.discount && body.discount.type === 'fixed' ? 'fixed' : 'percent';
  const dValue = body.discount && body.discount.value != null && body.discount.value !== '' ? Number(body.discount.value) : 0;
  const disc = A.calcDiscount(subtotal, dType, dValue);
  if (disc.error) fields.discount = disc.error;

  const handover = A.HANDOVER.includes(body.handover) ? body.handover : 'later';
  const method = A.PAYMENT_METHODS.includes(body.payment && body.payment.method) ? body.payment.method : null;
  if (!method) fields['payment.method'] = 'Оберіть спосіб оплати';

  let paid = 0, paidAt = null;
  const rec = body.payment && body.payment.received;
  if (rec && rec.amount !== '' && rec.amount != null) {
    paid = Number(rec.amount);
    if (!Number.isFinite(paid) || paid < 0) fields['payment.received_amount'] = 'Некоректна сума оплати';
    else if (disc.total != null && A.cents(paid) > A.cents(disc.total)) fields['payment.received_amount'] = 'Сума оплати більша за суму до сплати';
    paidAt = A.str(rec.date, 10) || new Date().toISOString().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paidAt)) fields['payment.received_date'] = 'Дата у форматі РРРР-ММ-ДД';
  }

  const manager = A.str(body.manager, 120);
  if (!manager) fields.manager = 'Вкажіть відповідального менеджера';

  if (Object.keys(fields).length) return fail(res, fields);

  if (client && !body.client.existing && !body.client.confirm_duplicate) {
    const all = await loadClients();
    const pk = A.phoneKey(client.phone);
    const code = client.edrpou || client.rnokpp || '';
    const dup = all.filter(c => (pk.length >= 9 && A.phoneKey(c.phone) === pk) || (code && c.code === code));
    if (dup.length) {
      return res.status(409).json({ ok: false, error: 'Клієнт із таким телефоном або кодом уже існує. Оберіть його зі списку', fields: { client: 'Знайдено дублікат', 'client.phone': 'Збіг із наявним клієнтом' }, duplicates: dup.slice(0, 5) });
    }
  }

  let samples;
  if (plan) {
    samples = A.planSamples(plan, catalog, fields);
  } else {
    samples = A.autoSamples(lines);
    samples = A.applySampleData(samples, body.samples, fields);
  }
  if (Object.keys(fields).length) return fail(res, fields);

  const items = lines.map(l => ({ qty: l.qty, code: l.id, name: l.name, price: l.price, subtotal: l.subtotal, kind: l.kind, material_id: l.material_id, material: l.material }));
  samples = samples.map(s => Object.assign({ material: s.material, material_id: s.material_id }, s));

  let payment = method;
  if (paid > 0) payment = A.cents(paid) >= A.cents(disc.total) ? 'paid' : 'partial';
  const discountMeta = { type: dType, value: dValue, amount: disc.amount };

  const order = {
    name: client.person || null,
    phone: client.phone,
    email: client.email || null,
    company: client.company,
    payer_type: client.payer_type,
    edrpou: client.edrpou, rnokpp: client.rnokpp,
    send_docs: (sendInvoice || sendLabels) ? true : null,
    items, samples,
    delivery: { type: handover },
    payment,
    discount: disc.amount, total: disc.total, subtotal,
    discount_meta: discountMeta,
    payment_details: { method, received_amount: paid > 0 ? paid : null, received_at: paid > 0 ? paidAt : null },
    manager, manager_note: A.str(body.manager_note, 2000) || null,
    created_by: A.str(body.created_by, 120) || manager,
    source: kind === 'field' ? 'admin_field' : 'admin',
  };

  const result = await sb('POST', 'rpc/admin_create_order', { p: { request_id: body.request_id, created_by: order.created_by, kind, order } });
  if (!result || result.ok === false) return res.status(500).json({ ok: false, error: (result && result.error) || 'Не вдалося створити замовлення' });

  if (body.draft_id && !result.duplicate) {
    try { await sb('DELETE', 'order_drafts?id=eq.' + encodeURIComponent(body.draft_id)); } catch (_) {}
  }
  return res.status(200).json({ ok: true, duplicate: !!result.duplicate, id: result.id, order_num: result.order_num, total: disc.total, discount: disc.amount });
}

module.exports = async function handler(req, res) {
  cors(req, res, 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!require('./_auth').requireAdmin(req, res)) return;
  try {
    if (req.method === 'GET') {
      const qs = new URL(req.url || '/', 'http://x').searchParams;
      if (qs.get('catalog')) {
        const list = await loadCatalog();
        return res.status(200).json({ ok: true, items: list.map(i => Object.assign({}, i, { material: (A.MATERIALS[i.material_id] || {}).label || '' })) });
      }
      if (qs.get('drafts')) {
        const rows = await sb('GET', 'order_drafts?select=id,title,created_by,updated_at&order=updated_at.desc&limit=50');
        return res.status(200).json({ ok: true, drafts: rows || [] });
      }
      if (qs.get('draft')) {
        const rows = await sb('GET', 'order_drafts?id=eq.' + encodeURIComponent(qs.get('draft')) + '&select=*');
        if (!rows || !rows[0]) return res.status(404).json({ ok: false, error: 'Чернетку не знайдено' });
        return res.status(200).json({ ok: true, draft: rows[0] });
      }
      return res.status(400).json({ ok: false, error: 'Unknown request' });
    }
    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });
    const body = readBody(req);
    if (!body) return res.status(400).json({ ok: false, error: 'Invalid JSON' });
    if (body.action === 'delete_draft') {
      await sb('DELETE', 'order_drafts?id=eq.' + encodeURIComponent(String(body.draft_id || '')));
      return res.status(200).json({ ok: true });
    }
    if (body.draft) return await saveDraft(body, res);
    return await createOrder(body, res);
  } catch (e) {
    console.error('[admin-order-create]', e.message);
    return res.status(500).json({ ok: false, error: e.message });
  }
};
