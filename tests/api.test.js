import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/index.js';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'splitfair-test-'));
const dbPath = path.join(tmpDir, 'test.db');
const app = createApp({ dbPath, seed: true });

const server = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const base = `http://127.0.0.1:${server.address().port}`;

test.after(() => {
  server.close();
  app.locals.db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

/** Small cookie-jar client: the server's session cookie is persisted across calls. */
function makeClient() {
  let cookie = '';
  return async function call(method, urlPath, body) {
    const res = await fetch(`${base}${urlPath}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const sc of setCookies) {
      const pair = sc.split(';')[0];
      if (pair.startsWith('sf_session=')) {
        cookie = pair.endsWith('sf_session=') ? '' : pair;
      }
    }
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    return { status: res.status, data };
  };
}

const balanceOf = (group, memberId) => group.balances.find((b) => b.id === memberId);

test('health check and unauthenticated access are guarded', async () => {
  const anon = makeClient();
  const health = await anon('GET', '/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.ok, true);

  const groups = await anon('GET', '/api/groups');
  assert.equal(groups.status, 401);
  const me = await anon('GET', '/api/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.data.user, null);
});

test('signup validation, account creation, duplicate email and login', async () => {
  const c = makeClient();
  assert.equal((await c('POST', '/api/auth/signup', { name: 'A', email: 'bad', password: 'longenough1' })).status, 400);
  assert.equal((await c('POST', '/api/auth/signup', { name: 'Kabir', email: 'kabir@example.com', password: '123' })).status, 400);
  assert.equal((await c('POST', '/api/auth/signup', { name: '', email: 'kabir@example.com', password: 'longenough1' })).status, 400);

  const ok = await c('POST', '/api/auth/signup', { name: 'Kabir', email: 'Kabir@Example.com', password: 'longenough1' });
  assert.equal(ok.status, 201);
  assert.equal(ok.data.user.email, 'kabir@example.com');

  const me = await c('GET', '/api/auth/me');
  assert.equal(me.data.user.name, 'Kabir');

  const dup = makeClient();
  const dupe = await dup('POST', '/api/auth/signup', { name: 'Other', email: 'kabir@example.com', password: 'longenough1' });
  assert.equal(dupe.status, 409);

  const login = await dup('POST', '/api/auth/login', { email: 'kabir@example.com', password: 'wrongpass' });
  assert.equal(login.status, 401);
  const loginOk = await dup('POST', '/api/auth/login', { email: 'kabir@example.com', password: 'longenough1' });
  assert.equal(loginOk.status, 200);

  await dup('POST', '/api/auth/logout');
  assert.equal((await dup('GET', '/api/groups')).status, 401);
});

test('full workflow: group, members, bills, exact balances, minimum settlements', async () => {
  const c = makeClient();
  const signup = await c('POST', '/api/auth/signup', { name: 'Kabir', email: 'flow@example.com', password: 'longenough1' });
  assert.equal(signup.status, 201);

  // Group with 3 extra participants + self = 4
  const created = await c('POST', '/api/groups', {
    name: 'Goa Trip',
    description: 'Beach weekend',
    currency: '₹',
    emoji: '🏖️',
    members: ['Asha', 'Rohan', 'Meera', 'Asha'],
  });
  assert.equal(created.status, 201);
  let group = created.data.group;
  assert.equal(group.members.length, 4, 'duplicate participant names are ignored');
  assert.deepEqual(group.plan, []);
  assert.ok(group.balances.every((b) => b.netCents === 0));

  const byName = (n) => group.members.find((m) => m.name === n);
  const kabir = byName('Kabir');
  const asha = byName('Asha');
  const rohan = byName('Rohan');
  const meera = byName('Meera');

  // Add a 5th participant, reject duplicate, then remove the unused one
  let r = await c('POST', `/api/groups/${group.id}/members`, { name: 'Dev' });
  assert.equal(r.status, 201);
  assert.equal(r.data.group.members.length, 5);
  assert.equal((await c('POST', `/api/groups/${group.id}/members`, { name: 'asha' })).status, 409);
  const dev = r.data.group.members.find((m) => m.name === 'Dev');
  r = await c('PATCH', `/api/members/${dev.id}`, { name: 'Devika' });
  assert.equal(r.data.group.members.find((m) => m.id === dev.id).name, 'Devika');
  r = await c('DELETE', `/api/members/${dev.id}`);
  assert.equal(r.data.group.members.length, 4);
  group = r.data.group;

  // ---- validation ----
  const bad = async (payload) => (await c('POST', `/api/groups/${group.id}/bills`, payload)).status;
  assert.equal(await bad({ title: 'x', items: [{ name: 'A', priceCents: -100, shares: [{ memberId: asha.id, weight: 1 }] }], payers: [{ memberId: asha.id, amountCents: 100 }] }), 400, 'negative price');
  assert.equal(await bad({ title: 'x', items: [{ name: 'A', priceCents: 100, shares: [] }], payers: [{ memberId: asha.id, amountCents: 100 }] }), 400, 'no consumers');
  assert.equal(await bad({ title: 'x', items: [{ name: 'A', priceCents: 100, shares: [{ memberId: 999999, weight: 1 }] }], payers: [{ memberId: asha.id, amountCents: 100 }] }), 400, 'unknown consumer');
  assert.equal(await bad({ title: 'x', items: [{ name: 'A', priceCents: 100, shares: [{ memberId: asha.id, weight: 0 }] }], payers: [{ memberId: asha.id, amountCents: 100 }] }), 400, 'zero weight');
  assert.equal(await bad({ title: 'x', items: [{ name: 'A', priceCents: 100, shares: [{ memberId: asha.id, weight: 1 }] }], payers: [{ memberId: asha.id, amountCents: 99 }] }), 400, 'payers do not cover the bill');
  assert.equal(await bad({ title: 'x', items: [{ name: 'A', priceCents: 100, shares: [{ memberId: asha.id, weight: 1 }] }], payers: [{ memberId: asha.id, amountCents: 101 }] }), 400, 'payers exceed the bill');
  assert.equal(await bad({ title: 'x', items: [{ name: 'A', priceCents: 0, shares: [{ memberId: asha.id, weight: 1 }] }], payers: [{ memberId: asha.id, amountCents: 0 }] }), 400, 'zero total');
  assert.equal(await bad({ title: '', items: [{ name: 'A', priceCents: 100, shares: [{ memberId: asha.id, weight: 1 }] }], payers: [{ memberId: asha.id, amountCents: 100 }] }), 400, 'missing title');

  // ---- Bill 1: shared + unequal + individual item, split payment between two payers ----
  // Paneer Tikka 520.00 split equally by 4 -> 130.00 each
  // Mango Lassi 180.00 split Asha:Rohan = 2:1 -> 120.00 / 60.00
  // Grilled Fish 460.00 eaten only by Rohan -> 460.00
  // Total 1160.00, paid Asha 700.00 + Rohan 460.00
  r = await c('POST', `/api/groups/${group.id}/bills`, {
    title: 'Dinner at Souza Lobo',
    note: 'Saturday night',
    billDate: '2026-12-18',
    items: [
      { name: 'Paneer Tikka', priceCents: 52000, shares: [kabir, asha, rohan, meera].map((m) => ({ memberId: m.id, weight: 1 })) },
      { name: 'Mango Lassi', priceCents: 18000, shares: [{ memberId: asha.id, weight: 2 }, { memberId: rohan.id, weight: 1 }] },
      { name: 'Grilled Fish', priceCents: 46000, shares: [{ memberId: rohan.id, weight: 1 }] },
    ],
    payers: [
      { memberId: asha.id, amountCents: 70000 },
      { memberId: rohan.id, amountCents: 46000 },
    ],
  });
  assert.equal(r.status, 201);
  group = r.data.group;
  assert.equal(group.totals.totalCents, 116000);
  assert.equal(group.totals.itemCount, 3);
  assert.equal(group.totals.billCount, 1);

  assert.equal(balanceOf(group, asha.id).paidCents, 70000);
  assert.equal(balanceOf(group, asha.id).shareCents, 25000);
  assert.equal(balanceOf(group, asha.id).netCents, 45000);
  assert.equal(balanceOf(group, rohan.id).paidCents, 46000);
  assert.equal(balanceOf(group, rohan.id).shareCents, 65000);
  assert.equal(balanceOf(group, rohan.id).netCents, -19000);
  assert.equal(balanceOf(group, meera.id).shareCents, 13000);
  assert.equal(balanceOf(group, meera.id).netCents, -13000);
  assert.equal(balanceOf(group, kabir.id).shareCents, 13000);
  assert.equal(balanceOf(group, kabir.id).netCents, -13000);
  assert.equal(group.balances.reduce((a, b) => a + b.netCents, 0), 0);

  // Single creditor Asha +450: every debtor pays Asha once -> exactly 3 transfers
  assert.equal(group.plan.length, 3);
  assert.ok(group.plan.every((t) => t.toMemberId === asha.id && t.amountCents > 0));
  assert.equal(group.plan.reduce((a, t) => a + t.amountCents, 0), 45000);
  assert.equal(group.plan.find((t) => t.fromMemberId === rohan.id).amountCents, 19000);
  assert.equal(group.plan.find((t) => t.fromMemberId === meera.id).amountCents, 13000);
  assert.equal(group.plan.find((t) => t.fromMemberId === kabir.id).amountCents, 13000);

  // ---- Bill 2: rounding (100.00 among 3 -> 33.34 / 33.33 / 33.33) + second payer team ----
  r = await c('POST', `/api/groups/${group.id}/bills`, {
    title: 'Cafe coffee',
    items: [
      { name: 'Cold Brew', priceCents: 10000, shares: [{ memberId: kabir.id, weight: 1 }, { memberId: meera.id, weight: 1 }, { memberId: rohan.id, weight: 1 }] },
      { name: 'Sparkling Water', priceCents: 4500, shares: [{ memberId: kabir.id, weight: 1 }, { memberId: meera.id, weight: 1 }, { memberId: rohan.id, weight: 1 }] },
    ],
    payers: [{ memberId: meera.id, amountCents: 14500 }],
  });
  assert.equal(r.status, 201);
  group = r.data.group;
  assert.equal(group.totals.totalCents, 116000 + 14500);
  // each item distributes its own cents; sum of shares must equal item price exactly
  const coffee = group.bills.find((b) => b.title === 'Cafe coffee');
  assert.equal(coffee.totalCents, 14500);
  // conservation: net balances still sum to zero
  assert.equal(group.balances.reduce((a, b) => a + b.netCents, 0), 0);
  // Largest-remainder tie-break gives the extra cent to the first consumer listed (Kabir),
  // so Meera's coffee share is 33.33 + 15.00 = 48.33.
  const meeraShare = balanceOf(group, meera.id).shareCents;
  assert.equal(meeraShare, 13000 + 3333 + 1500);
  assert.equal(balanceOf(group, meera.id).paidCents, 14500);
  assert.equal(balanceOf(group, meera.id).netCents, 14500 - meeraShare);

  // After coffee: Kabir share 13000 + 3334 + 1500 = 17834, paid 0 -> still owes
  // Verify the plan settles every balance exactly
  const netBefore = new Map(group.balances.map((b) => [b.id, b.netCents]));
  for (const t of group.plan) {
    // net > 0 means "should receive": paying lifts the debtor toward 0, receiving lowers the creditor toward 0.
    netBefore.set(t.fromMemberId, netBefore.get(t.fromMemberId) + t.amountCents);
    netBefore.set(t.toMemberId, netBefore.get(t.toMemberId) - t.amountCents);
  }
  assert.ok([...netBefore.values()].every((v) => v === 0), 'applying the plan zeroes all balances');
  assert.ok(group.plan.every((t) => t.fromMemberId !== t.toMemberId && t.amountCents > 0));

  // ---- Edit bill (PUT) and delete bill ----
  const dinner = group.bills.find((b) => b.title === 'Dinner at Souza Lobo');
  r = await c('PUT', `/api/bills/${dinner.id}`, {
    title: 'Dinner at Souza Lobo (fixed)',
    billDate: '2026-12-18',
    items: [
      { name: 'Paneer Tikka', priceCents: 52000, shares: [kabir, asha, rohan, meera].map((m) => ({ memberId: m.id, weight: 1 })) },
      { name: 'Mango Lassi', priceCents: 18000, shares: [{ memberId: asha.id, weight: 2 }, { memberId: rohan.id, weight: 1 }] },
      { name: 'Grilled Fish', priceCents: 46000, shares: [{ memberId: rohan.id, weight: 1 }] },
    ],
    payers: [
      { memberId: asha.id, amountCents: 70000 },
      { memberId: rohan.id, amountCents: 46000 },
    ],
  });
  assert.equal(r.status, 200);
  group = r.data.group;
  assert.equal(group.bills.find((b) => b.id === dinner.id).title, 'Dinner at Souza Lobo (fixed)');
  assert.equal(group.totals.totalCents, 130500);

  // Removing a participant who is part of bills is refused
  assert.equal((await c('DELETE', `/api/members/${kabir.id}`)).status, 409);

  // ---- Record a partial settlement and verify balances/plan update ----
  const nextTransfer = group.plan.find((t) => t.fromMemberId === rohan.id);
  assert.ok(nextTransfer);
  r = await c('POST', `/api/groups/${group.id}/settlements`, {
    fromMemberId: rohan.id,
    toMemberId: nextTransfer.toMemberId,
    amountCents: 10000,
    note: 'UPI part payment',
  });
  assert.equal(r.status, 201);
  group = r.data.group;
  assert.equal(group.totals.settlementCount, 1);
  const transfer = group.settlements[0];
  assert.equal((await c('POST', `/api/groups/${group.id}/settlements`, { fromMemberId: rohan.id, toMemberId: rohan.id, amountCents: 100 })).status, 400, 'same payer/receiver');
  assert.equal((await c('POST', `/api/groups/${group.id}/settlements`, { fromMemberId: rohan.id, toMemberId: asha.id, amountCents: 0 })).status, 400, 'zero amount');
  assert.equal((await c('POST', `/api/groups/${group.id}/settlements`, { fromMemberId: rohan.id, toMemberId: 999999, amountCents: 100 })).status, 400, 'outsider');
  // Undo the settlement
  r = await c('DELETE', `/api/settlements/${transfer.id}`);
  assert.equal(r.status, 200);
  assert.equal(r.data.group.settlements.length, 0);
  group = r.data.group; // refresh: the plan changed after deleting the partial settlement

  // Settle everything with the computed plan and confirm zero transfers remain
  for (const t of group.plan) {
    const settled = await c('POST', `/api/groups/${group.id}/settlements`, {
      fromMemberId: t.fromMemberId,
      toMemberId: t.toMemberId,
      amountCents: t.amountCents,
    });
    assert.equal(settled.status, 201);
  }
  group = (await c('GET', `/api/groups/${group.id}`)).data.group;
  assert.equal(group.plan.length, 0, 'no unnecessary transfers remain after settling');
  assert.ok(group.balances.every((b) => b.netCents === 0));

  // Deleting a bill recalculates (and restores obligations)
  r = await c('DELETE', `/api/bills/${coffee.id}`);
  assert.equal(r.status, 200);
  assert.equal(r.data.group.totals.billCount, 1);
  assert.equal(r.data.group.balances.reduce((a, b) => a + b.netCents, 0), 0);
});

test('groups are isolated between users; group update/delete works', async () => {
  const a = makeClient();
  await a('POST', '/api/auth/signup', { name: 'Owner', email: 'owner@example.com', password: 'longenough1' });
  const created = await a('POST', '/api/groups', { name: 'Flat 4B', members: ['Sam', 'Priya', 'Neha'] });
  assert.equal(created.status, 201);
  const groupId = created.data.group.id;

  const b = makeClient();
  await b('POST', '/api/auth/signup', { name: 'Stranger', email: 'stranger@example.com', password: 'longenough1' });
  assert.equal((await b('GET', `/api/groups/${groupId}`)).status, 404);
  assert.equal((await b('DELETE', `/api/groups/${groupId}`)).status, 404);
  assert.equal((await b('PATCH', `/api/groups/${groupId}`, { name: 'Hacked' })).status, 404);

  const patched = await a('PATCH', `/api/groups/${groupId}`, { name: 'Flat 4B – Koramangala', currency: '₹' });
  assert.equal(patched.status, 200);
  assert.equal(patched.data.group.name, 'Flat 4B – Koramangala');

  const list = await a('GET', '/api/groups');
  assert.equal(list.data.groups.length, 1);
  assert.equal(list.data.groups[0].memberCount, 4);

  const del = await a('DELETE', `/api/groups/${groupId}`);
  assert.equal(del.status, 200);
  assert.equal((await a('GET', '/api/groups')).data.groups.length, 0);
});

test('demo account is seeded with realistic data and a ready settlement plan', async () => {
  const c = makeClient();
  const login = await c('POST', '/api/auth/login', { email: 'demo@splitfair.app', password: 'demo1234' });
  assert.equal(login.status, 200);
  assert.equal(login.data.user.name, 'Aarav Mehta');

  const list = await c('GET', '/api/groups');
  assert.ok(list.data.groups.length >= 2, 'demo has multiple groups');
  assert.ok(list.data.groups.every((g) => g.memberCount >= 4), 'every demo group has at least 4 people');
  assert.ok(list.data.groups.some((g) => g.totalCents > 0));

  const detail = (await c('GET', `/api/groups/${list.data.groups[0].id}`)).data.group;
  assert.ok(detail.bills.length > 0);
  assert.ok(detail.bills[0].items.length > 0);
  assert.equal(detail.balances.reduce((a, b) => a + b.netCents, 0), 0);
  assert.ok(detail.plan.length > 0 && detail.plan.length <= detail.members.length - 1);

  // Applying the demo plan zeroes balances
  const net = new Map(detail.balances.map((b) => [b.id, b.netCents]));
  for (const t of detail.plan) {
    net.set(t.fromMemberId, net.get(t.fromMemberId) + t.amountCents);
    net.set(t.toMemberId, net.get(t.toMemberId) - t.amountCents);
  }
  assert.ok([...net.values()].every((v) => v === 0));
});
