// Vercel Serverless Function — POST /api/protocol-intake   (admin only)
// Приймає PDF протоколу LABA, розпізнає його, прив'язує до замовлення й зразка, зберігає у сховище
// (bucket laba-documents, protocols/<замовлення>/) і створює запис у `documents` (document_type = 'protocol').
//
// Прив'язка до зразка:
//   exact       — номер зразка в протоколі збігається зі зразком замовлення → статус 'approved',
//                 зразок «Готовий», замовлення «Готове», якщо готові всі зразки
//   by_package  — номер не збігся, але код пакета в протоколі збігається рівно з одним зразком без протоколу →
//                 статус 'draft' (потрібне підтвердження в адмінці)
//   order_only  — зразок визначити не вдалося → 'draft', прив'язка лише до замовлення
// Клієнту протокол не видно, доки адмін не опублікує його (protocol-action).
//
// Body: { fileName, pdfBase64 }

'use strict';
const { requireAdmin, applyCors } = require('./_auth');
const { make } = require('./_protocol-sb');
const { extractText, parseProtocolText } = require('./_protocol-parse');

const MAX_BYTES = 3.3 * 1024 * 1024;
const BUCKET = 'laba-documents';

module.exports = async function handler(req, res) {
  applyCors(req, res, 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!requireAdmin(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) return res.status(500).json({ ok: false, error: 'Supabase not configured' });
  const host = new URL(url).hostname;
  const sb = make(host, key);

  let body;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; } catch { return res.status(400).json({ ok: false, error: 'Invalid JSON' }); }
  const originalName = String((body && body.fileName) || 'protocol.pdf').slice(0, 200);
  const b64 = body && typeof body.pdfBase64 === 'string' ? body.pdfBase64 : '';
  if (!b64) return res.status(400).json({ ok: false, error: 'Немає файлу', code: 'no_file' });

  const buf = Buffer.from(b64, 'base64');
  if (!buf.length || buf.slice(0, 5).toString('latin1') !== '%PDF-') {
    return res.status(400).json({ ok: false, error: 'Це не PDF-файл', code: 'not_pdf' });
  }
  if (buf.length > MAX_BYTES) {
    return res.status(413).json({ ok: false, error: 'Файл завеликий (максимум ~3 МБ)', code: 'too_large' });
  }

  try {
    // 1. Розбір
    let parsed;
    try {
      const { text } = await extractText(buf);
      parsed = parseProtocolText(text);
    } catch (e) {
      return res.status(422).json({ ok: false, error: 'Не вдалося прочитати PDF: ' + e.message, code: 'unreadable' });
    }
    if (parsed.missing.length) {
      return res.status(422).json({ ok: false, code: 'not_a_protocol', error: 'Не схоже на протокол LABA: не знайдено — ' + parsed.missing.join(', ') });
    }
    const f = parsed.fields;

    // 2. Замовлення
    const oRes = await sb.call(`/rest/v1/orders?order_num=eq.${encodeURIComponent(f.order_num)}&select=id,order_num,status,company,name,samples&limit=1`, 'GET');
    const orders = oRes.status < 300 ? sb.json(oRes.body) : null;
    const order = Array.isArray(orders) ? orders[0] : null;
    if (!order) return res.status(404).json({ ok: false, code: 'order_not_found', error: `Замовлення ${f.order_num} не знайдено`, fields: f });
    if (order.status === 'cancelled') return res.status(409).json({ ok: false, code: 'order_cancelled', error: `Замовлення ${f.order_num} скасоване`, fields: f });

    const samples = Array.isArray(order.samples) ? order.samples : [];

    // 3. Існуючі протоколи цього замовлення (для дублікатів і для перевірки «пакет уже має протокол»)
    const dRes = await sb.call(`/rest/v1/documents?document_type=eq.protocol&order_id=eq.${encodeURIComponent(order.order_num)}&status=neq.void&select=id,sample_id,status,version,storage_path,meta&limit=200`, 'GET');
    const existingDocs = dRes.status < 300 ? (sb.json(dRes.body) || []) : [];
    const sameNum = existingDocs.find(d => d.meta && d.meta.protocol_num === f.protocol_num);
    if (sameNum && sameNum.status === 'published') {
      return res.status(409).json({ ok: false, code: 'already_published', error: `Протокол №${f.protocol_num} уже опублікований клієнту. Спершу зніміть публікацію.`, fields: f });
    }
    const takenSamples = new Set(existingDocs.filter(d => d.sample_id && (!sameNum || d.id !== sameNum.id)).map(d => d.sample_id));

    // 4. Прив'язка до зразка
    let match = 'order_only', sampleNum = null, sampleIdx = -1;
    const exactIdx = samples.findIndex(s => s && s.num === f.parsed_sample_id);
    if (exactIdx >= 0) {
      match = 'exact'; sampleNum = samples[exactIdx].num; sampleIdx = exactIdx;
    } else if (f.package_code) {
      const cands = samples.map((s, i) => ({ s, i })).filter(x => x.s && x.s.packageId === f.package_code && !takenSamples.has(x.s.num));
      if (cands.length === 1) { match = 'by_package'; sampleNum = cands[0].s.num; sampleIdx = cands[0].i; }
    }

    // 5. Файл у сховище
    const ver = sameNum ? (Number(sameNum.version) || 1) + 1 : 1;
    const safeNum = f.protocol_num.replace(/[^0-9A-Za-z_-]/g, '_');
    const storagePath = `protocols/${order.order_num}/${safeNum}_v${ver}.pdf`;
    const fileName = `Протокол_LABA_${f.protocol_num}_${f.parsed_sample_id}.pdf`;
    const up = await sb.call(`/storage/v1/object/${BUCKET}/${storagePath}`, 'POST', buf, { 'Content-Type': 'application/pdf', 'x-upsert': 'true' });
    if (up.status >= 300) return res.status(500).json({ ok: false, error: `Сховище ${up.status}: ${up.body}`, code: 'storage' });

    // 6. Запис у documents
    const status = match === 'exact' ? 'approved' : 'draft';
    const meta = { ...f, match, original_name: originalName };
    const row = {
      document_type: 'protocol', order_id: order.order_num, sample_id: sampleNum,
      file_name: fileName, storage_bucket: BUCKET, storage_path: storagePath, version: ver,
      status, visible_to_client: false, meta, source: 'upload',
    };
    let docId;
    if (sameNum) {
      const u = await sb.call(`/rest/v1/documents?id=eq.${sameNum.id}`, 'PATCH', row, { Prefer: 'return=representation' });
      if (u.status >= 300) return res.status(500).json({ ok: false, error: `БД ${u.status}: ${u.body}`, code: 'db' });
      docId = sameNum.id;
    } else {
      const ins = await sb.call('/rest/v1/documents', 'POST', row, { Prefer: 'return=representation' });
      if (ins.status >= 300) return res.status(500).json({ ok: false, error: `БД ${ins.status}: ${ins.body}`, code: 'db' });
      const j = sb.json(ins.body); docId = Array.isArray(j) ? j[0] && j[0].id : j && j.id;
    }

    // 7. Автоматика: зразок «Готовий» (лише при точному збігу)
    let sampleResult = null;
    if (match === 'exact') {
      const r = await sb.call('/rest/v1/rpc/mark_sample_done', 'POST', { p_order_id: order.id, p_sample_num: sampleNum });
      sampleResult = r.status < 300 ? sb.json(r.body) : { ok: false, error: r.body };
    }

    await sb.logEvent(order.order_num, {
      entity_type: 'sample', entity_id: sampleNum || order.order_num, event_type: 'protocol_added',
      description: `Додано протокол №${f.protocol_num}` + (sampleNum ? ` до зразка ${sampleNum}` : '') +
        (match === 'by_package' ? ' (прив\'язка за пакетом, потребує підтвердження)' : match === 'order_only' ? ' (зразок не визначено)' : '') +
        (sampleResult && sampleResult.changed ? ' → зразок готовий' : '') +
        (sampleResult && sampleResult.new_status !== sampleResult.old_status ? ' → замовлення готове' : ''),
      new_values: { protocol_num: f.protocol_num, match, status },
    });

    return res.status(200).json({
      ok: true, id: docId, protocol_num: f.protocol_num, order_num: order.order_num, match, status,
      sample: sampleNum, parsed_sample_id: f.parsed_sample_id, package_code: f.package_code, replaced: !!sameNum,
      sample_done: !!(sampleResult && sampleResult.changed), order_done: !!(sampleResult && sampleResult.new_status !== sampleResult.old_status),
    });
  } catch (err) {
    console.error('[protocol-intake]', err);
    return res.status(500).json({ ok: false, error: err.message });
  }
};
