// Ідентифікація клієнта за IP для welcome-промо. Зберігаємо тільки HMAC-хеш.
const crypto = require('crypto');

function getIp(req) {
  const fwd = req.headers && req.headers['x-forwarded-for'];
  const first = typeof fwd === 'string' ? fwd.split(',')[0].trim() : '';
  return first || (req.socket && req.socket.remoteAddress) || '';
}

function ipHash(ip) {
  if (!ip) return null;
  const secret = (process.env.SUPABASE_SERVICE_KEY || '') + '|welcome-ip';
  return crypto.createHmac('sha256', secret).update(String(ip)).digest('hex');
}

module.exports = { getIp, ipHash };
