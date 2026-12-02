// Signed links for client-facing order documents (email buttons).
// token = first 24 hex chars of HMAC-SHA256(secret, "orderdoc:" + orderNum).
// Not guessable from the order number; carries no data and gives access only to that order's documents.
const crypto = require('crypto');

function secret() {
  return (process.env.SUPABASE_SERVICE_KEY || '') + '|' + (process.env.ADMIN_PASSWORD || '') + '|orderdoc';
}
function orderDocToken(orderNum) {
  return crypto.createHmac('sha256', secret()).update('orderdoc:' + String(orderNum)).digest('hex').slice(0, 24);
}
function verifyOrderDocToken(orderNum, token) {
  if (!orderNum || !token || typeof token !== 'string' || token.length !== 24) return false;
  const a = Buffer.from(orderDocToken(orderNum));
  const b = Buffer.from(token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Протоколи: окремий секрет, не залежить від ADMIN_PASSWORD, щоб посилання з листів не вмирали при зміні пароля адмінки.
function protocolSecret() {
  return (process.env.SUPABASE_SERVICE_KEY || '') + '|protocol';
}
function protocolToken(orderNum) {
  return crypto.createHmac('sha256', protocolSecret()).update('protocol:' + String(orderNum)).digest('hex').slice(0, 24);
}
function verifyProtocolToken(orderNum, token) {
  if (!orderNum || !token || typeof token !== 'string' || token.length !== 24) return false;
  const a = Buffer.from(protocolToken(orderNum));
  const b = Buffer.from(token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
module.exports = { orderDocToken, verifyOrderDocToken, protocolToken, verifyProtocolToken };
