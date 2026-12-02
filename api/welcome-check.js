// GET /api/welcome-check -> { eligible: boolean }
// eligible=false, якщо з IP відвідувача вже оформлювали замовлення.
// За будь-якої помилки віддаємо eligible=true (не ховаємо промо через збій).
const https = require('https');
const { getIp, ipHash } = require('./_ipid');

function sbGet(path) {
  return new Promise((resolve, reject) => {
    const u = new URL(process.env.SUPABASE_URL + path);
    const key = process.env.SUPABASE_SERVICE_KEY;
    const req = https.request({
      hostname: u.hostname, path: u.pathname + u.search, method: 'GET',
      headers: { apikey: key, Authorization: 'Bearer ' + key },
    }, r => {
      let raw = '';
      r.on('data', c => raw += c);
      r.on('end', () => resolve({ status: r.statusCode, body: raw }));
    });
    req.setTimeout(4000, () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end();
  });
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const h = ipHash(getIp(req));
    if (!h || !process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_KEY) {
      return res.status(200).json({ eligible: true });
    }
    const r = await sbGet('/rest/v1/welcome_ip_purchases?select=ip_hash&ip_hash=eq.' + h + '&limit=1');
    if (r.status >= 300) return res.status(200).json({ eligible: true });
    const rows = JSON.parse(r.body);
    return res.status(200).json({ eligible: !(Array.isArray(rows) && rows.length) });
  } catch (e) {
    return res.status(200).json({ eligible: true });
  }
};
