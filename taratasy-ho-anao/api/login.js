const crypto = require('crypto');

module.exports = async function (req, res) {
  if (req.method !== 'POST') return res.status(405).end();

  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  globalThis.__loginAttempts ||= new Map();
  const now = Date.now();
  const entry = globalThis.__loginAttempts.get(ip) || { count: 0, until: 0 };
  if (entry.until > now) return res.status(429).json({ error: 'Too many attempts' });

  const code = String(req.body?.code || '');
  const adminCode = process.env.ADMIN_CODE;
  const sisterCode = process.env.SOEUR_CODE;
  const familyCode = process.env.FAMILLE_CODE;
  const secret = process.env.SESSION_SECRET;
  if (!adminCode || !secret) return res.status(500).end();

  const matches = (candidate, expected) => {
    if (!expected) return false;
    const a = Buffer.from(candidate);
    const b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };

  const adminMatch = matches(code, adminCode);
  const sisterMatch = matches(code, sisterCode);
  const familyMatch = matches(code, familyCode);
  if (!adminMatch && !sisterMatch && !familyMatch) {
    entry.count++;
    if (entry.count >= 5) {
      entry.count = 0;
      entry.until = now + 300000;
    }
    globalThis.__loginAttempts.set(ip, entry);
    return res.status(401).end();
  }

  globalThis.__loginAttempts.delete(ip);
  const role = adminMatch ? 'admin' : sisterMatch ? 'soeur' : 'famille';
  const redirect = role === 'admin' ? '/noel/' : role === 'soeur' ? '/soeur/' : '/famille/';
  const b64 = value => Buffer.from(value).toString('base64url');
  const payload = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' })) + '.' +
    b64(JSON.stringify({ role, exp: Math.floor(now / 1000) + 1209600 }));
  const signature = crypto.createHmac('sha256', secret).update(payload).digest('base64url');

  res.setHeader('Set-Cookie', 'taratasy_session=' + payload + '.' + signature +
    '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=1209600');
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({ ok: true, redirect });
};