import { computeBalances, minSettlements, toScaledWeight } from './split.js';
import { nowIso } from './db.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const cleanText = (value, max) =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';

export const todayIso = () => new Date().toISOString().slice(0, 10);

/** Validate and normalise a bill payload against the group's members. */
export function validateBillPayload(body, memberIds, currency = '₹') {
  const memberSet = new Set(memberIds);
  const money = (cents) => `${currency}${(Math.trunc(cents) / 100).toFixed(2)}`;
  const title = cleanText(body?.title, 80);
  if (!title) throw new HttpError(400, 'Bill title is required.');

  const note = cleanText(body?.note, 160);
  const billDate =
    typeof body?.bill_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.bill_date)
      ? body.bill_date
      : todayIso();

  const rawItems = Array.isArray(body?.items) ? body.items : [];
  if (rawItems.length === 0) throw new HttpError(400, 'Add at least one item to the bill.');
  if (rawItems.length > 60) throw new HttpError(400, 'A bill can contain at most 60 items.');

  const items = rawItems.map((raw, index) => {
    const name = cleanText(raw?.name, 80);
    if (!name) throw new HttpError(400, `Item ${index + 1} needs a name.`);
    const priceCents = raw?.priceCents;
    if (!Number.isInteger(priceCents)) {
      throw new HttpError(400, `Enter a valid price for "${name}".`);
    }
    if (priceCents < 0) throw new HttpError(400, `Price for "${name}" cannot be negative.`);
    if (priceCents > 10_000_000_000) {
      throw new HttpError(400, `Price for "${name}" is too large.`);
    }
    const rawShares = Array.isArray(raw?.shares) ? raw.shares : [];
    if (rawShares.length === 0) {
      throw new HttpError(400, `Select at least one person who consumed "${name}".`);
    }
    const seen = new Set();
    const shares = rawShares.map((s) => {
      const memberId = Number(s?.memberId);
      if (!Number.isInteger(memberId) || !memberSet.has(memberId)) {
        throw new HttpError(400, `"${name}" includes someone who is not in this group.`);
      }
      if (seen.has(memberId)) {
        throw new HttpError(400, `"${name}" lists the same person more than once.`);
      }
      seen.add(memberId);
      let scaled;
      try {
        scaled = toScaledWeight(s?.weight ?? 1);
      } catch (err) {
        throw new HttpError(400, `"${name}": ${err.message}`);
      }
      return { memberId, weight: scaled / 1000 };
    });
    return { name, priceCents, shares };
  });

  const totalCents = items.reduce((a, i) => a + i.priceCents, 0);
  if (totalCents <= 0) throw new HttpError(400, 'The bill total must be greater than zero.');

  const rawPayers = Array.isArray(body?.payers) ? body.payers : [];
  if (rawPayers.length === 0) throw new HttpError(400, 'Say who paid the bill.');
  const seenPayers = new Set();
  const payers = [];
  for (const p of rawPayers) {
    const memberId = Number(p?.memberId);
    if (!Number.isInteger(memberId) || !memberSet.has(memberId)) {
      throw new HttpError(400, 'A payment references someone who is not in this group.');
    }
    if (seenPayers.has(memberId)) {
      throw new HttpError(400, 'Each person can only appear once as a payer on a bill.');
    }
    seenPayers.add(memberId);
    const amountCents = p?.amountCents ?? 0;
    if (!Number.isInteger(amountCents)) throw new HttpError(400, 'Enter valid payment amounts.');
    if (amountCents < 0) throw new HttpError(400, 'Payment amounts cannot be negative.');
    if (amountCents > 0) payers.push({ memberId, amountCents });
  }
  if (payers.length === 0) throw new HttpError(400, 'At least one person must have paid a positive amount.');
  const paidCents = payers.reduce((a, p) => a + p.amountCents, 0);
  if (paidCents !== totalCents) {
    throw new HttpError(
      400,
      `Payments (${money(paidCents)}) must add up to the bill total (${money(totalCents)}).`,
    );
  }

  return { title, note, billDate, items, payers, totalCents };
}

export function insertBill(db, groupId, payload) {
  const billId = db
    .prepare('INSERT INTO bills (group_id, title, note, bill_date, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(groupId, payload.title, payload.note, payload.billDate, nowIso()).lastInsertRowid;
  const insertItem = db.prepare(
    'INSERT INTO bill_items (bill_id, name, price_cents, position) VALUES (?, ?, ?, ?)',
  );
  const insertShare = db.prepare(
    'INSERT INTO item_shares (item_id, member_id, weight) VALUES (?, ?, ?)',
  );
  const insertPayer = db.prepare(
    'INSERT INTO bill_payers (bill_id, member_id, amount_cents) VALUES (?, ?, ?)',
  );
  payload.items.forEach((item, index) => {
    const itemId = insertItem.run(billId, item.name, item.priceCents, index).lastInsertRowid;
    for (const s of item.shares) insertShare.run(itemId, s.memberId, s.weight);
  });
  for (const p of payload.payers) insertPayer.run(billId, p.memberId, p.amountCents);
  return Number(billId);
}

export function replaceBill(db, billId, payload) {
  db.prepare('DELETE FROM bill_items WHERE bill_id = ?').run(billId);
  db.prepare('DELETE FROM bill_payers WHERE bill_id = ?').run(billId);
  db.prepare('UPDATE bills SET title = ?, note = ?, bill_date = ? WHERE id = ?').run(
    payload.title,
    payload.note,
    payload.billDate,
    billId,
  );
  const insertItem = db.prepare(
    'INSERT INTO bill_items (bill_id, name, price_cents, position) VALUES (?, ?, ?, ?)',
  );
  const insertShare = db.prepare(
    'INSERT INTO item_shares (item_id, member_id, weight) VALUES (?, ?, ?)',
  );
  const insertPayer = db.prepare(
    'INSERT INTO bill_payers (bill_id, member_id, amount_cents) VALUES (?, ?, ?)',
  );
  payload.items.forEach((item, index) => {
    const itemId = insertItem.run(billId, item.name, item.priceCents, index).lastInsertRowid;
    for (const s of item.shares) insertShare.run(itemId, s.memberId, s.weight);
  });
  for (const p of payload.payers) insertPayer.run(billId, p.memberId, p.amountCents);
}

export function loadGroup(db, userId, groupId) {
  const id = Number(groupId);
  if (!Number.isInteger(id)) throw new HttpError(404, 'Group not found.');
  const group = db.prepare('SELECT * FROM groups WHERE id = ? AND user_id = ?').get(id, userId);
  if (!group) throw new HttpError(404, 'Group not found.');
  return group;
}

export function buildGroupDetail(db, group) {
  const members = db
    .prepare(
      'SELECT id, name, email, is_owner FROM members WHERE group_id = ? ORDER BY is_owner DESC, id ASC',
    )
    .all(group.id);
  const memberName = new Map(members.map((m) => [m.id, m.name]));

  const bills = db
    .prepare('SELECT id, title, note, bill_date, created_at FROM bills WHERE group_id = ? ORDER BY bill_date DESC, id DESC')
    .all(group.id);
  const items = db
    .prepare(
      `SELECT i.id, i.bill_id, i.name, i.price_cents, i.position
         FROM bill_items i JOIN bills b ON b.id = i.bill_id
        WHERE b.group_id = ? ORDER BY i.position ASC, i.id ASC`,
    )
    .all(group.id);
  const shares = db
    .prepare(
      `SELECT s.item_id, s.member_id, s.weight
         FROM item_shares s
         JOIN bill_items i ON i.id = s.item_id
         JOIN bills b ON b.id = i.bill_id
        WHERE b.group_id = ? ORDER BY s.id ASC`,
    )
    .all(group.id);
  const payers = db
    .prepare(
      `SELECT p.bill_id, p.member_id, p.amount_cents
         FROM bill_payers p JOIN bills b ON b.id = p.bill_id
        WHERE b.group_id = ? ORDER BY p.id ASC`,
    )
    .all(group.id);

  const sharesByItem = new Map();
  for (const s of shares) {
    if (!sharesByItem.has(s.item_id)) sharesByItem.set(s.item_id, []);
    sharesByItem.get(s.item_id).push({ memberId: s.member_id, weight: s.weight });
  }
  const itemsByBill = new Map();
  for (const i of items) {
    if (!itemsByBill.has(i.bill_id)) itemsByBill.set(i.bill_id, []);
    itemsByBill.get(i.bill_id).push({
      id: i.id,
      name: i.name,
      priceCents: i.price_cents,
      shares: sharesByItem.get(i.id) || [],
    });
  }
  const payersByBill = new Map();
  for (const p of payers) {
    if (!payersByBill.has(p.bill_id)) payersByBill.set(p.bill_id, []);
    payersByBill.get(p.bill_id).push({ memberId: p.member_id, amountCents: p.amount_cents });
  }

  const billModels = bills.map((b) => {
    const billItems = itemsByBill.get(b.id) || [];
    return {
      id: b.id,
      title: b.title,
      note: b.note,
      billDate: b.bill_date,
      items: billItems,
      payers: payersByBill.get(b.id) || [],
      totalCents: billItems.reduce((a, i) => a + i.priceCents, 0),
    };
  });

  const settlementRows = db
    .prepare(
      'SELECT id, from_member_id, to_member_id, amount_cents, note, created_at FROM settlements WHERE group_id = ? ORDER BY created_at DESC, id DESC',
    )
    .all(group.id);
  const settlements = settlementRows.map((s) => ({
    id: s.id,
    fromMemberId: s.from_member_id,
    toMemberId: s.to_member_id,
    amountCents: s.amount_cents,
    note: s.note,
    createdAt: s.created_at,
  }));

  const balances = computeBalances(members, billModels, settlements).map((row) => ({
    ...row,
    name: memberName.get(row.id) || 'Member',
  }));
  const plan = minSettlements(balances).map((t) => ({
    fromMemberId: t.fromId,
    fromName: memberName.get(t.fromId) || 'Member',
    toMemberId: t.toId,
    toName: memberName.get(t.toId) || 'Member',
    amountCents: t.amountCents,
  }));

  const owner = members.find((m) => m.is_owner) || null;
  const totalCents = billModels.reduce((a, b) => a + b.totalCents, 0);
  const itemCount = items.length;

  return {
    id: group.id,
    name: group.name,
    description: group.description,
    emoji: group.emoji,
    currency: group.currency,
    createdAt: group.created_at,
    ownerMemberId: owner ? owner.id : null,
    members: members.map((m) => ({
      id: m.id,
      name: m.name,
      email: m.email,
      isOwner: !!m.is_owner,
    })),
    bills: billModels,
    settlements,
    balances,
    plan,
    totals: { totalCents, itemCount, billCount: billModels.length, settlementCount: settlements.length },
  };
}

export function listGroups(db, userId) {
  const groups = db
    .prepare('SELECT * FROM groups WHERE user_id = ? ORDER BY created_at DESC, id DESC')
    .all(userId);
  return groups.map((group) => {
    const detail = buildGroupDetail(db, group);
    const mine = detail.balances.find((b) => b.id === detail.ownerMemberId);
    return {
      id: detail.id,
      name: detail.name,
      description: detail.description,
      emoji: detail.emoji,
      currency: detail.currency,
      createdAt: detail.createdAt,
      memberCount: detail.members.length,
      billCount: detail.totals.billCount,
      totalCents: detail.totals.totalCents,
      yourBalanceCents: mine ? mine.netCents : 0,
      settlementCount: detail.plan.length,
      memberNames: detail.members.map((m) => m.name),
    };
  });
}
