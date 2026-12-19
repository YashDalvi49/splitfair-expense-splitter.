import crypto from 'node:crypto';
import { nowIso } from './db.js';

const SESSION_COOKIE = 'sf_session';
const SESSION_DAYS = 30;
const SCRYPT_KEYLEN = 64;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password, stored) {
  if (typeof stored !== 'string') return false;
  const [scheme, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, SCRYPT_KEYLEN);
  const expected = Buffer.from(hash, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

export function validateCredentialsInput({ name, email, password }, { requireName = false } = {}) {
  if (requireName) {
    if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 60) {
      return 'Please enter your name (2–60 characters).';
    }
  }
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || email.trim().length > 120) {
    return 'Please enter a valid email address.';
  }
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    return 'Password must be between 8 and 128 characters.';
  }
  return null;
}

export function createSession(db, res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const created = new Date();
  const expires = new Date(created.getTime() + SESSION_DAYS * 24 * 3600 * 1000);
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
    token,
    userId,
    created.toISOString(),
    expires.toISOString(),
  );
  setSessionCookie(res, token, expires);
  return token;
}

export function setSessionCookie(res, token, expires) {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' && process.env.COOKIE_SECURE !== 'false',
    expires,
    path: '/',
  });
}

export function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

export function destroySession(db, req, res) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  clearSessionCookie(res);
}

/** Attaches req.user when a valid session cookie is present. */
export function attachUser(db) {
  return (req, _res, next) => {
    const token = req.cookies?.[SESSION_COOKIE];
    if (token) {
      const row = db
        .prepare(
          `SELECT u.id, u.name, u.email, s.expires_at
             FROM sessions s JOIN users u ON u.id = s.user_id
            WHERE s.token = ?`,
        )
        .get(token);
      if (row && row.expires_at > nowIso()) {
        req.user = { id: row.id, name: row.name, email: row.email };
        req.sessionToken = token;
      } else if (row) {
        db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
      }
    }
    next();
  };
}

export function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please sign in to continue.' });
  next();
}

/** Simple in-memory throttle for credential attempts. */
export function createLoginThrottle({ limit = 20, windowMs = 10 * 60 * 1000 } = {}) {
  const hits = new Map();
  return {
    check(key) {
      const now = Date.now();
      const entry = hits.get(key);
      if (!entry || entry.reset < now) return true;
      return entry.count < limit;
    },
    fail(key) {
      const now = Date.now();
      const entry = hits.get(key);
      if (!entry || entry.reset < now) hits.set(key, { count: 1, reset: now + windowMs });
      else entry.count += 1;
    },
    reset(key) {
      hits.delete(key);
    },
  };
}
