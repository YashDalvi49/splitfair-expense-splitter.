import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateCents,
  computeBalances,
  minSettlements,
  SplitError,
} from '../server/lib/split.js';

test('allocateCents splits evenly and keeps every cent', () => {
  assert.deepEqual(allocateCents(1000, [1, 1, 1]), [334, 333, 333]);
  assert.equal(
    allocateCents(1001, [1, 1, 1]).reduce((a, b) => a + b, 0),
    1001,
  );
});

test('allocateCents handles unequal consumption weights', () => {
  const parts = allocateCents(1000, [2, 1, 1]);
  assert.deepEqual(parts, [500, 250, 250]);
  const odd = allocateCents(100, [3, 1]);
  assert.deepEqual(odd, [75, 25]);
  assert.equal(allocateCents(999, [1, 1, 1, 1, 1, 1, 1]).reduce((a, b) => a + b, 0), 999);
  assert.deepEqual(allocateCents(1, [1, 1, 1]), [1, 0, 0]);
  assert.deepEqual(allocateCents(0, [1, 2]), [0, 0]);
});

test('allocateCents rejects invalid input', () => {
  assert.throws(() => allocateCents(-5, [1]), SplitError);
  assert.throws(() => allocateCents(100, []), SplitError);
  assert.throws(() => allocateCents(100, [0, 0]), SplitError);
  assert.throws(() => allocateCents(100, [-1, 2]), SplitError);
  assert.throws(() => allocateCents(100, [1, NaN]), SplitError);
  assert.throws(() => allocateCents(100.5, [1]), SplitError);
});

test('individual + shared items produce correct shares, paid and net', () => {
  const members = [
    { id: 1, name: 'A' },
    { id: 2, name: 'B' },
    { id: 3, name: 'C' },
    { id: 4, name: 'D' },
  ];
  const bills = [
    {
      items: [
        { priceCents: 500, shares: [{ memberId: 1, weight: 1 }] }, // A only
        { priceCents: 900, shares: [{ memberId: 2, weight: 1 }, { memberId: 3, weight: 1 }, { memberId: 4, weight: 1 }] },
      ],
      payers: [{ memberId: 2, amountCents: 1000 }, { memberId: 4, amountCents: 400 }],
    },
  ];
  const rows = computeBalances(members, bills, []);
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
  assert.equal(byId[1].shareCents, 500);
  assert.equal(byId[2].shareCents, 300);
  assert.equal(byId[2].paidCents, 1000);
  assert.equal(byId[2].netCents, 700);
  assert.equal(byId[3].netCents, -300);
  assert.equal(byId[4].netCents, 100);
  assert.equal(rows.reduce((a, r) => a + r.netCents, 0), 0);
});

test('minimum settlements: no unnecessary transfers', () => {
  // A owes 50, B owes 50, C is owed 100 -> 2 transfers
  const plan = minSettlements([
    { id: 1, netCents: -5000 },
    { id: 2, netCents: -5000 },
    { id: 3, netCents: 10000 },
  ]);
  assert.equal(plan.length, 2);
  assert.equal(plan.reduce((a, t) => a + t.amountCents, 0), 10000);

  // Exact subset: [ +5, -5, +5, -5 ] -> 2 transfers, never 3
  const plan2 = minSettlements([
    { id: 1, netCents: 500 },
    { id: 2, netCents: -500 },
    { id: 3, netCents: 500 },
    { id: 4, netCents: -500 },
  ]);
  assert.equal(plan2.length, 2);
});

test('minimum settlements: subset-sum beating naive greedy', () => {
  // 10 + 5 + 2 = 17 owed by 3 people; a single -17 creditor and -10, ... construct
  // balances: credits 8, 7, 5 ; debts -10, -10  => greedy would take 3 transfers (10 from 8+2...)
  // exact: 8+7 = 15? use 8,7,5 and -10,-10 : groups {8,?}. Optimal is 3 transfers anyway (5 people with 2 groups? no zero-sum subset)
  // Classic case where greedy needs 4 but optimum needs 3:
  // credits: 10, 10, 10 ; debts: -15, -15  => greedy: 10,5 then 5,10 then 5,10 = 3. Fine.
  // credits: 6,6,4,4 ; debts: -10,-10 : 4 credits + 2 debtors, exact zero-sum groups {6,4},{6,4} => 2 groups => 6-2 = 4 transfers.
  const plan = minSettlements([
    { id: 1, netCents: 600 },
    { id: 2, netCents: 600 },
    { id: 3, netCents: 400 },
    { id: 4, netCents: 400 },
    { id: 5, netCents: -1000 },
    { id: 6, netCents: -1000 },
  ]);
  assert.equal(plan.length, 4);
  assertBalancesPreserved(
    [1, 2, 3, 4, 5, 6],
    [600, 600, 400, 400, -1000, -1000],
    plan,
  );
});

test('allocation edge cases: 1 cent among 7 people, zero balances excluded', () => {
  const parts = allocateCents(1, [1, 1, 1, 1, 1, 1, 1]);
  assert.equal(parts.reduce((a, b) => a + b, 0), 1);
  const plan = minSettlements([
    { id: 1, netCents: 0 },
    { id: 2, netCents: 0 },
    { id: 3, netCents: 0 },
  ]);
  assert.deepEqual(plan, []);
});

test('plan never changes final balances and respects solver limits', () => {
  const nets = [1234, -4567, 8901, -2100, 3000, -6468, 0, 0];
  const plan = minSettlements(nets.map((netCents, i) => ({ id: i + 1, netCents })));
  assertBalancesPreserved(
    nets.map((_, i) => i + 1),
    nets,
    plan,
  );
  for (const t of plan) {
    assert.ok(t.amountCents > 0);
    assert.notEqual(t.fromId, t.toId);
  }
  assert.ok(plan.length <= nets.filter((n) => n !== 0).length - 1);
});

test('large groups fall back to greedy and still conserve balances', () => {
  const nets = [];
  for (let i = 0; i < 12; i++) nets.push(1000 - i * 10); // credits
  const totalCredit = nets.reduce((a, b) => a + b, 0);
  const debtCount = 6;
  const base = Math.floor(totalCredit / debtCount);
  for (let i = 0; i < debtCount; i++) nets.push(-base);
  const diff = 0 - nets.reduce((a, b) => a + b, 0);
  nets[nets.length - 1] -= diff;
  const plan = minSettlements(nets.map((netCents, i) => ({ id: i + 1, netCents })));
  assertBalancesPreserved(
    nets.map((_, i) => i + 1),
    nets,
    plan,
  );
  assert.ok(plan.length <= 17);
});

function assertBalancesPreserved(ids, nets, plan) {
  const bal = new Map(ids.map((id, i) => [id, nets[i]]));
  for (const t of plan) {
    bal.set(t.fromId, bal.get(t.fromId) + t.amountCents);
    bal.set(t.toId, bal.get(t.toId) - t.amountCents);
  }
  for (const id of ids) assert.equal(bal.get(id), 0, `member ${id} not settled`);
}
