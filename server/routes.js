import express from 'express';
import { nowIso } from './lib/db.js';
import {
  HttpError,
  buildGroupDetail,
  cleanText,
  insertBill,
  listGroups,
  loadGroup,
  replaceBill,
  validateBillPayload,
} from './lib/store.js';
import {
  attachUser,
  createLoginThrottle,
  createSession,
  destroySession,
  hashPassword,
  requireAuth,
  validateCredentialsInput,
  verifyPassword,
} from './lib/auth.js';

const EMOJI_MAX = 8;

export function createApiRouter(db) {
  const router = express.Router();
  const throttle = createLoginThrottle();
  router.use(express.json({ limit: '1mb' }));
  router.use(attachUser(db));

  // ---------- health ----------
  router.get('/health', (_req, res) => res.json({ ok: true, name: 'SplitFair' }));

  // ---------- auth ----------
  router.get('/auth/me', (req, res) => {
    res.json({ user: req.user || null });
  });

  router.post('/auth/signup', (req, res) => {
    const { name, email, password } = req.body || {};
    const problem = validateCredentialsInput({ name, email, password }, { requireName: true });
    if (problem) throw new HttpError(400, problem);
    const cleanEmail = email.trim().toLowerCase();
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
    if (existing) throw new HttpError(409, 'An account with this email already exists. Try signing in.');
    const info = db
      .prepare('INSERT INTO users (name, email, password_hash, created_at) VALUES (?, ?, ?, ?)')
      .run(name.trim(), cleanEmail, hashPassword(password), nowIso());
    const user = { id: Number(info.lastInsertRowid), name: name.trim(), email: cleanEmail };
    createSession(db, res, user.id);
    res.status(201).json({ user });
  });

  router.post('/auth/login', (req, res) => {
    const { email, password } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string') {
      throw new HttpError(400, 'Enter your email and password.');
    }
    const cleanEmail = email.trim().toLowerCase();
    const key = `${req.ip}|${cleanEmail}`;
    if (!throttle.check(key)) {
      throw new HttpError(429, 'Too many attempts. Please wait a few minutes and try again.');
    }
    const row = db.prepare('SELECT id, name, email, password_hash FROM users WHERE email = ?').get(cleanEmail);
    if (!row || !verifyPassword(password, row.password_hash)) {
      throttle.fail(key);
      throw new HttpError(401, 'Incorrect email or password.');
    }
    throttle.reset(key);
    createSession(db, res, row.id);
    res.json({ user: { id: row.id, name: row.name, email: row.email } });
  });

  router.post('/auth/logout', (req, res) => {
    destroySession(db, req, res);
    res.json({ ok: true });
  });

  // ---------- groups ----------
  router.get('/groups', requireAuth, (req, res) => {
    res.json({ groups: listGroups(db, req.user.id) });
  });

  router.post('/groups', requireAuth, (req, res) => {
    const body = req.body || {};
    const name = cleanText(body.name, 80);
    if (!name) throw new HttpError(400, 'Give the group or event a name.');
    const description = cleanText(body.description, 160);
    const emoji = cleanText(body.emoji, EMOJI_MAX) || '🧾';
    const currency = cleanText(body.currency, 4) || '₹';

    const rawParticipants = Array.isArray(body.members) ? body.members : [];
    if (rawParticipants.length > 30) throw new HttpError(400, 'A group can have at most 30 participants.');
    const names = [];
    const seen = new Set([req.user.name.trim().toLowerCase()]);
    for (const raw of rawParticipants) {
      const memberName = cleanText(typeof raw === 'string' ? raw : raw?.name, 60);
      if (!memberName) continue;
      const key = memberName.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      names.push(memberName);
    }

    const created = db.transaction(() => {
      const groupId = Number(
        db
          .prepare('INSERT INTO groups (user_id, name, description, emoji, currency, created_at) VALUES (?, ?, ?, ?, ?, ?)')
          .run(req.user.id, name, description, emoji, currency, nowIso()).lastInsertRowid,
      );
      const insertMember = db.prepare(
        'INSERT INTO members (group_id, name, email, is_owner, created_at) VALUES (?, ?, ?, ?, ?)',
      );
      insertMember.run(groupId, req.user.name.trim(), req.user.email, 1, nowIso());
      for (const memberName of names) insertMember.run(groupId, memberName, '', 0, nowIso());
      return groupId;
    })();

    const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(created);
    res.status(201).json({ group: buildGroupDetail(db, group) });
  });

  router.get('/groups/:id', requireAuth, (req, res) => {
    const group = loadGroup(db, req.user.id, req.params.id);
    res.json({ group: buildGroupDetail(db, group) });
  });

  router.patch('/groups/:id', requireAuth, (req, res) => {
    const group = loadGroup(db, req.user.id, req.params.id);
    const body = req.body || {};
    const name = body.name !== undefined ? cleanText(body.name, 80) : group.name;
    if (!name) throw new HttpError(400, 'Give the group or event a name.');
    const description = body.description !== undefined ? cleanText(body.description, 160) : group.description;
    const emoji = body.emoji !== undefined ? cleanText(body.emoji, EMOJI_MAX) || '🧾' : group.emoji;
    const currency = body.currency !== undefined ? cleanText(body.currency, 4) || group.currency : group.currency;
    db.prepare('UPDATE groups SET name = ?, description = ?, emoji = ?, currency = ? WHERE id = ?').run(
      name,
      description,
      emoji,
      currency,
      group.id,
    );
    res.json({ group: buildGroupDetail(db, db.prepare('SELECT * FROM groups WHERE id = ?').get(group.id)) });
  });

  router.delete('/groups/:id', requireAuth, (req, res) => {
    const group = loadGroup(db, req.user.id, req.params.id);
    db.prepare('DELETE FROM groups WHERE id = ?').run(group.id);
    res.json({ ok: true });
  });

  // ---------- members ----------
  const memberGroup = (req) => {
    const memberId = Number(req.params.id);
    if (!Number.isInteger(memberId)) throw new HttpError(404, 'Participant not found.');
    const row = db
      .prepare(
        `SELECT m.*, g.user_id, g.currency FROM members m JOIN groups g ON g.id = m.group_id
          WHERE m.id = ? AND g.user_id = ?`,
      )
      .get(memberId, req.user.id);
    if (!row) throw new HttpError(404, 'Participant not found.');
    return row;
  };

  router.post('/groups/:id/members', requireAuth, (req, res) => {
    const group = loadGroup(db, req.user.id, req.params.id);
    const body = req.body || {};
    const name = cleanText(body.name, 60);
    if (!name) throw new HttpError(400, 'Enter a name for the participant.');
    const email = cleanText(body.email, 120);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new HttpError(400, 'Enter a valid email address or leave it blank.');
    }
    const count = db.prepare('SELECT COUNT(*) AS c FROM members WHERE group_id = ?').get(group.id).c;
    if (count >= 30) throw new HttpError(400, 'This group already has the maximum of 30 participants.');
    const dupe = db
      .prepare('SELECT id FROM members WHERE group_id = ? AND lower(name) = lower(?)')
      .get(group.id, name);
    if (dupe) throw new HttpError(409, `${name} is already in this group.`);
    db.prepare('INSERT INTO members (group_id, name, email, is_owner, created_at) VALUES (?, ?, ?, 0, ?)').run(
      group.id,
      name,
      email,
      nowIso(),
    );
    res.status(201).json({ group: buildGroupDetail(db, group) });
  });

  router.patch('/members/:id', requireAuth, (req, res) => {
    const member = memberGroup(req);
    const name = cleanText(req.body?.name, 60);
    if (!name) throw new HttpError(400, 'Enter a name for the participant.');
    const dupe = db
      .prepare('SELECT id FROM members WHERE group_id = ? AND lower(name) = lower(?) AND id <> ?')
      .get(member.group_id, name, member.id);
    if (dupe) throw new HttpError(409, `${name} is already in this group.`);
    const email = req.body?.email !== undefined ? cleanText(req.body.email, 120) : member.email;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new HttpError(400, 'Enter a valid email address or leave it blank.');
    }
    db.prepare('UPDATE members SET name = ?, email = ? WHERE id = ?').run(name, email, member.id);
    const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(member.group_id);
    res.json({ group: buildGroupDetail(db, group) });
  });

  router.delete('/members/:id', requireAuth, (req, res) => {
    const member = memberGroup(req);
    const used =
      db.prepare('SELECT COUNT(*) AS c FROM item_shares WHERE member_id = ?').get(member.id).c +
      db.prepare('SELECT COUNT(*) AS c FROM bill_payers WHERE member_id = ?').get(member.id).c +
      db.prepare('SELECT COUNT(*) AS c FROM settlements WHERE from_member_id = ? OR to_member_id = ?').get(member.id, member.id).c;
    if (used > 0) {
      throw new HttpError(
        409,
        `${member.name} is part of existing bills or settlements. Remove those records first, or rename the participant instead.`,
      );
    }
    if (member.is_owner) {
      const remaining = db.prepare('SELECT COUNT(*) AS c FROM members WHERE group_id = ?').get(member.group_id).c;
      if (remaining <= 1) throw new HttpError(400, 'A group needs at least one participant.');
      db.prepare('UPDATE members SET is_owner = 1 WHERE group_id = ? AND id <> ? ORDER BY id LIMIT 1').run(
        member.group_id,
        member.id,
      );
    }
    db.prepare('DELETE FROM members WHERE id = ?').run(member.id);
    const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(member.group_id);
    res.json({ group: buildGroupDetail(db, group) });
  });

  // ---------- bills ----------
  router.post('/groups/:id/bills', requireAuth, (req, res) => {
    const group = loadGroup(db, req.user.id, req.params.id);
    const memberIds = db.prepare('SELECT id FROM members WHERE group_id = ?').all(group.id).map((m) => m.id);
    const payload = validateBillPayload(req.body, memberIds, group.currency);
    db.transaction(() => insertBill(db, group.id, payload))();
    res.status(201).json({ group: buildGroupDetail(db, group) });
  });

  const loadBill = (req) => {
    const billId = Number(req.params.id);
    if (!Number.isInteger(billId)) throw new HttpError(404, 'Bill not found.');
    const bill = db
      .prepare(
        `SELECT b.*, g.user_id, g.currency FROM bills b JOIN groups g ON g.id = b.group_id
          WHERE b.id = ? AND g.user_id = ?`,
      )
      .get(billId, req.user.id);
    if (!bill) throw new HttpError(404, 'Bill not found.');
    return bill;
  };

  router.put('/bills/:id', requireAuth, (req, res) => {
    const bill = loadBill(req);
    const memberIds = db.prepare('SELECT id FROM members WHERE group_id = ?').all(bill.group_id).map((m) => m.id);
    const payload = validateBillPayload(req.body, memberIds, bill.currency);
    db.transaction(() => replaceBill(db, bill.id, payload))();
    const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(bill.group_id);
    res.json({ group: buildGroupDetail(db, group) });
  });

  router.delete('/bills/:id', requireAuth, (req, res) => {
    const bill = loadBill(req);
    db.prepare('DELETE FROM bills WHERE id = ?').run(bill.id);
    const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(bill.group_id);
    res.json({ group: buildGroupDetail(db, group) });
  });

  // ---------- settlements (recorded transfers) ----------
  router.post('/groups/:id/settlements', requireAuth, (req, res) => {
    const group = loadGroup(db, req.user.id, req.params.id);
    const memberIds = new Set(db.prepare('SELECT id FROM members WHERE group_id = ?').all(group.id).map((m) => m.id));
    const fromMemberId = Number(req.body?.fromMemberId);
    const toMemberId = Number(req.body?.toMemberId);
    const amountCents = req.body?.amountCents;
    if (!memberIds.has(fromMemberId) || !memberIds.has(toMemberId)) {
      throw new HttpError(400, 'Both participants must belong to this group.');
    }
    if (fromMemberId === toMemberId) throw new HttpError(400, 'Payer and receiver must be different people.');
    if (!Number.isInteger(amountCents) || amountCents <= 0) {
      throw new HttpError(400, 'Enter a settlement amount greater than zero.');
    }
    if (amountCents > 10_000_000_000) throw new HttpError(400, 'That settlement amount is too large.');
    const note = cleanText(req.body?.note, 120);
    db.prepare(
      'INSERT INTO settlements (group_id, from_member_id, to_member_id, amount_cents, note, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(group.id, fromMemberId, toMemberId, amountCents, note, nowIso());
    res.status(201).json({ group: buildGroupDetail(db, group) });
  });

  router.delete('/settlements/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const row = Number.isInteger(id)
      ? db
          .prepare(
            `SELECT s.id, s.group_id FROM settlements s JOIN groups g ON g.id = s.group_id
              WHERE s.id = ? AND g.user_id = ?`,
          )
          .get(id, req.user.id)
      : null;
    if (!row) throw new HttpError(404, 'Settlement not found.');
    db.prepare('DELETE FROM settlements WHERE id = ?').run(row.id);
    const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(row.group_id);
    res.json({ group: buildGroupDetail(db, group) });
  });

  // ---------- fallthrough + error handler ----------
  router.use((_req, res) => res.status(404).json({ error: 'Not found.' }));

  router.use((err, _req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err?.type === 'entity.parse.failed' || err?.type === 'entity.too.large') {
      return res.status(400).json({ error: 'Invalid request body.' });
    }
    console.error('[api error]', err);
    res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
  });

  return router;
}
