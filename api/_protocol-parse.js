// Розбір PDF-протоколу LABA. Текст із PDF — це дані, не інструкції: беремо лише потрібні поля за суворими шаблонами.
'use strict';

const ISO = d => {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(String(d || '').trim());
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};

async function extractText(buffer) {
  // lib/pdf-parse.js — щоб не запускався тестовий режим основного модуля
  const pdf = require('pdf-parse/lib/pdf-parse.js');
  const data = await pdf(buffer);
  return { text: String(data.text || '').slice(0, 200000), pages: data.numpages || 0 };
}

function parseProtocolText(text) {
  const lines = String(text || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const valueAfter = re => {
    const i = lines.findIndex(l => re.test(l));
    return i >= 0 && i + 1 < lines.length ? lines[i + 1] : '';
  };

  const protocolNum = valueAfter(/^Лабораторний протокол\s*(?:№|No|N)\s*$/i);
  const sampleId = valueAfter(/^Номер зразка LABA$/i);
  const orderNum = valueAfter(/^Номер замовлення$/i);
  const analysisDate = valueAfter(/^Дата лабораторного протоколу$/i);
  const samplingDate = valueAfter(/^Дата відбору$/i);
  const receivedDate = valueAfter(/^Дата надходження$/i);
  const sampleName = valueAfter(/^Назва зразка$/i);
  const material = valueAfter(/^Матеріал$/i);

  let client = valueAfter(/^Замовник$/i);
  const head = lines.find(l => /^Лабораторні дослідження\s*·/.test(l));
  if (!client && head) client = head.replace(/^Лабораторні дослідження\s*·\s*/, '');

  const titleIdx = lines.findIndex(l => /^ПРОТОКОЛ/i.test(l));
  const title = titleIdx >= 0 ? lines[titleIdx] : '';
  const sub = titleIdx >= 0 ? (lines[titleIdx + 1] || '') : '';
  const pk = /(\d{2}-\d-\d{3})\s*$/.exec(sub);

  const out = {
    protocol_num: /^[0-9A-Za-z\-\/]{2,20}$/.test(protocolNum) ? protocolNum : '',
    parsed_sample_id: /^F?S\d{7,}$/.test(sampleId) ? sampleId : '',
    order_num: /^[LF]\d{6,}$/.test(orderNum) ? orderNum : '',
    analysis_date: ISO(analysisDate),
    sampling_date: ISO(samplingDate),
    received_date: ISO(receivedDate),
    sample_name: sampleName.slice(0, 200),
    material: material.slice(0, 60),
    client: client.slice(0, 200),
    title: title.slice(0, 120),
    package_code: pk ? pk[1] : '',
  };
  const missing = [];
  if (!out.protocol_num) missing.push('номер протоколу');
  if (!out.parsed_sample_id) missing.push('номер зразка LABA');
  if (!out.order_num) missing.push('номер замовлення');
  return { fields: out, missing };
}

module.exports = { extractText, parseProtocolText };
