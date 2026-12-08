const crypto = require('crypto');
const {
  getSql,
  ensureTables,
  getSessionUser,
  setSessionCookie,
  clearSessionCookie,
} = require('./_db');

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(derived, 'hex'));
}

module.exports = async function handler(req, res) {
  try {
    const sql = getSql();
    await ensureTables(sql);

    if (req.method === 'GET') {
      const user = getSessionUser(req);
      return res.status(200).json({ user: user ? { id: user.userId, username: user.username } : null });
    }

    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Method not allowed' });
    }

    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const { action, username, password } = body;

    if (action === 'logout') {
      clearSessionCookie(res);
      return res.status(200).json({ ok: true });
    }

    if (!username || !password || typeof username !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: '請輸入帳號與密碼' });
    }

    const cleanName = username.trim();
    if (cleanName.length < 2 || password.length < 4) {
      return res.status(400).json({ error: '帳號至少 2 個字、密碼至少 4 個字' });
    }

    if (action === 'register') {
      const existing = await sql`SELECT id FROM users WHERE username = ${cleanName}`;
      if (existing.length > 0) {
        return res.status(409).json({ error: '這個帳號已經被註冊過了' });
      }
      const pwHash = hashPassword(password);
      const inserted = await sql`
        INSERT INTO users (username, password_hash)
        VALUES (${cleanName}, ${pwHash})
        RETURNING id, username
      `;
      const user = inserted[0];
      setSessionCookie(res, user);
      return res.status(201).json({ user });
    }

    if (action === 'login') {
      const rows = await sql`SELECT id, username, password_hash FROM users WHERE username = ${cleanName}`;
      if (rows.length === 0 || !verifyPassword(password, rows[0].password_hash)) {
        return res.status(401).json({ error: '帳號或密碼錯誤' });
      }
      const user = { id: rows[0].id, username: rows[0].username };
      setSessionCookie(res, user);
      return res.status(200).json({ user });
    }

    return res.status(400).json({ error: '未知的操作' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: '伺服器發生錯誤，請稍後再試' });
  }
};
