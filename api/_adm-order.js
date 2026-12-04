'use strict';

const MATERIALS = {
  'MAT-01': { id: 'soil', label: 'Ґрунт' },
  'MAT-02': { id: 'fertilizer', label: 'Добрива' },
  'MAT-03': { id: 'plants', label: 'Рослини' },
  'MAT-04': { id: 'seeds', label: 'Насіння' },
  'MAT-05': { id: 'grain', label: 'Зерно' },
  'MAT-06': { id: 'water', label: 'Вода' },
};

const SAMPLE_VALUE_KEYS = new Set([
  'field_location', 'depth', 'previous_crop', 'planned_crop', 'target_yield',
  'product_name', 'fertilizer_type', 'batch_reference', 'manufacturer', 'declared_composition', 'production_date',
  'water_source', 'sampling_point', 'sampling_time', 'water_purpose',
  'crop', 'plant_part', 'growth_stage', 'variety_hybrid', 'symptoms', 'treatments',
  'seed_treatment_status', 'harvest_year', 'seed_treatment_product',
  'storage_location', 'storage_conditions',
]);

const PAYMENT_METHODS = ['invoice', 'bank', 'cash'];
const HANDOVER = ['nova_poshta', 'pickup', 'later'];

const digits = s => String(s == null ? '' : s).replace(/\D/g, '');
const phoneKey = s => { const d = digits(s); return d.length > 9 ? d.slice(-9) : d; };

function normalizePhone(s) {
  const d = digits(s);
  if (d.length === 10 && d[0] === '0') return '+38' + d;
  if (d.length === 12 && d.startsWith('380')) return '+' + d;
  if (d.length === 9) return '+380' + d;
  return null;
}

const cents = n => Math.round(Number(n) * 100);
const fromCents = c => c / 100;

function calcDiscount(subtotal, type, value) {
  const subC = cents(subtotal);
  const v = value === '' || value == null ? 0 : Number(value);
  if (!Number.isFinite(v) || v < 0) return { error: 'Знижка не може бути від’ємною' };
  let dC = 0;
  if (type === 'percent') {
    if (v > 100) return { error: 'Відсоткова знижка має бути від 0 до 100%' };
    dC = Math.round(subC * v / 100);
  } else if (type === 'fixed') {
    dC = cents(v);
    if (dC > subC) return { error: 'Знижка перевищує вартість досліджень. Виправте суму знижки', exceeds: true };
  } else {
    return { error: 'Невідомий тип знижки' };
  }
  return { amount: fromCents(dC), total: fromCents(subC - dC), subtotal: fromCents(subC) };
}

function mergeRows(rows) {
  const map = new Map();
  for (const r of rows) {
    const kind = r && r.kind === 'package' ? 'package' : 'service';
    const id = String((r && r.id) || '');
    const qty = Number(r && r.qty);
    const key = kind + '|' + id;
    if (!map.has(key)) map.set(key, { kind, id, qty: 0, bad: false });
    const e = map.get(key);
    if (!Number.isInteger(qty) || qty < 1 || qty > 9999) e.bad = true;
    else e.qty += qty;
  }
  return [...map.values()];
}

function buildLines(rows, catalog, fields) {
  const lines = [];
  rows.forEach((r, i) => {
    const hit = catalog[r.kind + '|' + r.id];
    if (!hit) { fields['rows.' + i] = 'Дослідження немає в чинному каталозі'; return; }
    if (r.bad || r.qty < 1 || r.qty > 9999) { fields['rows.' + i] = 'Кількість зразків: ціле число від 1 до 9999'; return; }
    if (hit.price == null) { fields['rows.' + i] = 'Для цього дослідження не вказана ціна (за запитом)'; return; }
    const price = Number(hit.price);
    const m = MATERIALS[hit.material_id] || { id: String(hit.material_id || '').toLowerCase(), label: '' };
    lines.push({
      kind: r.kind, id: hit.id, name: hit.name, qty: r.qty, price,
      subtotal: fromCents(cents(price) * r.qty),
      material_id: m.id, material: m.label, order: i,
    });
  });
  return lines;
}

// Прив'язка досліджень до зразків. Один зразок = один фізичний зразок із пакетом та/або окремими показниками.
function autoSamples(lines) {
  const mats = [];
  lines.forEach(l => { if (!mats.includes(l.material_id)) mats.push(l.material_id); });
  const out = [];
  for (const mat of mats) {
    const group = [];
    const ml = lines.filter(l => l.material_id === mat);
    ml.filter(l => l.kind === 'package').forEach(l => {
      for (let k = 0; k < l.qty; k++) group.push({ material_id: mat, material: l.material, packageId: l.id, packageName: l.name, additionals: [], additionalIndicatorIds: [] });
    });
    ml.filter(l => l.kind === 'service').forEach(l => {
      let left = l.qty;
      for (const s of group) {
        if (!left) break;
        if (!s.additionalIndicatorIds.includes(l.id)) { s.additionals.push(l.name); s.additionalIndicatorIds.push(l.id); left--; }
      }
      while (left > 0) {
        group.push({ material_id: mat, material: l.material, packageId: '', packageName: '', additionals: [l.name], additionalIndicatorIds: [l.id] });
        left--;
      }
    });
    out.push(...group);
  }
  return out;
}

function str(v, max) {
  if (v == null) return '';
  return String(v).trim().slice(0, max || 200);
}

function applySampleData(samples, data, fields) {
  const arr = Array.isArray(data) ? data : [];
  return samples.map((s, i) => {
    const d = arr[i] && typeof arr[i] === 'object' ? arr[i] : {};
    const name = str(d.name, 200);
    const values = {};
    if (d.values && typeof d.values === 'object') {
      for (const k of Object.keys(d.values)) {
        if (!SAMPLE_VALUE_KEYS.has(k)) continue;
        const v = str(d.values[k], 200);
        if (v) values[k] = v;
      }
    }
    const date = str(d.sampling_date, 10);
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) fields['samples.' + i + '.sampling_date'] = 'Дата у форматі РРРР-ММ-ДД';
    const out = Object.assign({}, s, { label: name || 'Зразок ' + (i + 1) });
    if (name) out.name = name;
    if (Object.keys(values).length) {
      out.values = values;
      if (values.field_location) out.field = values.field_location;
      if (values.depth) out.depth = values.depth;
      if (values.crop) out.crop = values.crop;
      if (values.previous_crop) out.predecessor = values.previous_crop;
      if (values.planned_crop) out.planned_crop = values.planned_crop;
      if (values.target_yield) out.planned_yield = values.target_yield;
    }
    if (date) out.sampling_date = date;
    return out;
  });
}

function validateClient(c, opts, fields) {
  const out = {};
  if (!c || typeof c !== 'object') { fields.client = 'Оберіть або додайте клієнта'; return null; }
  const type = c.type === 'company' ? 'company' : 'person';
  out.type = type;
  out.name = str(c.name, 200);
  out.contact = str(c.contact, 200);
  out.email = str(c.email, 200).toLowerCase();
  const phone = normalizePhone(c.phone);
  if (!phone) fields['client.phone'] = 'Вкажіть телефон у форматі +380XXXXXXXXX';
  out.phone = phone;
  if (out.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(out.email)) fields['client.email'] = 'Некоректний email';
  if (type === 'person') {
    if (!out.name) fields['client.name'] = 'Вкажіть ПІБ';
    out.payer_type = 'private';
    out.company = null; out.edrpou = null; out.rnokpp = null;
    out.person = out.name;
  } else {
    const code = digits(c.code);
    if (!out.name) fields['client.name'] = 'Вкажіть назву компанії або ФОП';
    if (code.length === 8) { out.payer_type = 'legal'; out.edrpou = code; out.rnokpp = null; }
    else if (code.length === 10) { out.payer_type = 'fop'; out.rnokpp = code; out.edrpou = null; }
    else fields['client.code'] = 'ЄДРПОУ — 8 цифр, РНОКПП — 10 цифр';
    if (!out.contact) fields['client.contact'] = 'Вкажіть контактну особу';
    out.company = out.name;
    out.person = out.contact;
  }
  if (opts.needEmail && !out.email) fields['client.email'] = 'Для надсилання документів потрібен email клієнта';
  return out;
}

module.exports = {
  MATERIALS, PAYMENT_METHODS, HANDOVER, digits, phoneKey, normalizePhone,
  cents, fromCents, calcDiscount, mergeRows, buildLines, autoSamples, applySampleData, validateClient, str,
};
