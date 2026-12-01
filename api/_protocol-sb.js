'use strict';
const https = require('https');

function make(host, key) {
  const call = (path, method, body, extra) => new Promise((resolve, reject) => {
    const isBuf = Buffer.isBuffer(body);
    const payload = body == null ? null : (isBuf ? body : JSON.stringify(body));
    const headers = { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json', ...(extra || {}) };
    if (payload != null) {
      if (!headers['Content-Type']) headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    }
    const r = https.request({ hostname: host, path, method, headers }, resp => {
      let raw = '';
      resp.on('data', c => (raw += c));
      resp.on('end', () => resolve({ status: resp.statusCode, body: raw }));
    });
    r.on('error', reject);
    if (payload != null) r.write(payload);
    r.end();
  });
  const json = s => { try { return JSON.parse(s); } catch { return null; } };
  return {
    call, json,
    async logEvent(orderNum, ev) {
      try {
        await call('/rest/v1/order_events', 'POST', {
          order_num: orderNum, entity_type: ev.entity_type || 'document', entity_id: ev.entity_id || orderNum,
          event_type: ev.event_type, actor_type: 'employee', description: ev.description || null,
          old_values: ev.old_values || null, new_values: ev.new_values || null,
        });
      } catch (e) { console.warn('logEvent failed (non-fatal):', e.message); }
    },
  };
}
module.exports = { make };
