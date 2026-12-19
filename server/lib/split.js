/**
 * SplitFair calculation engine.
 * All money is handled in integer cents so rounding can never drift.
 */

export class SplitError extends Error {}

const WEIGHT_SCALE = 1000;

/** Normalise a user-supplied weight to a positive integer (3 decimal places). */
export function toScaledWeight(value) {
  const n = typeof value === 'string' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n)) {
    throw new SplitError('Consumption amount must be a positive number.');
  }
  if (n <= 0) throw new SplitError('Consumption amount must be greater than zero.');
  if (n > 1000) throw new SplitError('Consumption amount is unreasonably large.');
  const scaled = Math.round(n * WEIGHT_SCALE);
  if (scaled <= 0) throw new SplitError('Consumption amount must be greater than zero.');
  return scaled;
}

/**
 * Allocate `totalCents` across weights so the parts sum exactly to the total.
 * Uses the largest-remainder method (ties broken by larger weight, then order).
 *
 * @param {number} totalCents non-negative integer
 * @param {number[]} weights positive finite numbers
 * @returns {number[]} integer cents, same length as weights, summing to totalCents
 */
export function allocateCents(totalCents, weights) {
  if (!Number.isInteger(totalCents) || totalCents < 0) {
    throw new SplitError('Amount must be a non-negative whole number of cents.');
  }
  if (!Array.isArray(weights) || weights.length === 0) {
    throw new SplitError('At least one consumer is required to split an item.');
  }
  const scaled = weights.map(toScaledWeight);
  const sumW = scaled.reduce((a, b) => a + b, 0);
  if (sumW <= 0) throw new SplitError('Weights must sum to a positive number.');

  const base = new Array(scaled.length);
  const remainders = new Array(scaled.length);
  let allocated = 0;
  for (let i = 0; i < scaled.length; i++) {
    const numerator = totalCents * scaled[i];
    const whole = Math.floor(numerator / sumW);
    base[i] = whole;
    remainders[i] = numerator - whole * sumW; // fractional part * sumW
    allocated += whole;
  }
  let left = totalCents - allocated;
  const order = scaled
    .map((_, i) => i)
    .sort(
      (a, b) =>
        remainders[b] - remainders[a] || scaled[b] - scaled[a] || a - b,
    );
  for (let k = 0; left > 0; k++, left--) {
    base[order[k % order.length]] += 1;
  }
  return base;
}

/**
 * Sum of each member's share of every item of a bill.
 * @param {{items: {priceCents:number, shares:{memberId:number, weight:number}[]}[]}} bill
 * @returns {Map<number, number>} memberId -> share cents
 */
export function billShares(bill) {
  const map = new Map();
  for (const item of bill.items) {
    const ids = item.shares.map((s) => s.memberId);
    const parts = allocateCents(item.priceCents, item.shares.map((s) => s.weight));
    ids.forEach((id, i) => map.set(id, (map.get(id) || 0) + parts[i]));
  }
  return map;
}

/**
 * Net balances for every member.
 * net > 0  => should receive money
 * net < 0  => owes money
 * net = paid - share + settledOut - settledIn
 */
export function computeBalances(members, bills, settlements) {
  const state = new Map();
  for (const m of members) {
    state.set(m.id, { id: m.id, name: m.name, paidCents: 0, shareCents: 0, settledOutCents: 0, settledInCents: 0, netCents: 0 });
  }
  const touch = (id) => {
    if (!state.has(id)) {
      state.set(id, { id, name: '', paidCents: 0, shareCents: 0, settledOutCents: 0, settledInCents: 0, netCents: 0 });
    }
    return state.get(id);
  };
  for (const bill of bills) {
    for (const [id, cents] of billShares(bill)) touch(id).shareCents += cents;
    for (const p of bill.payers || []) touch(p.memberId).paidCents += p.amountCents;
  }
  for (const s of settlements || []) {
    touch(s.fromMemberId).settledOutCents += s.amountCents;
    touch(s.toMemberId).settledInCents += s.amountCents;
  }
  for (const row of state.values()) {
    row.netCents = row.paidCents - row.shareCents + row.settledOutCents - row.settledInCents;
  }
  return [...state.values()];
}

/**
 * Minimum-transfer settlement plan.
 * Matches debtors with creditors; a member with net 0 is never included.
 * For up to 15 unbalanced members an exact search finds the maximum number of
 * zero-sum groups, which yields the provably minimum number of transfers
 * (memberCount - zeroSumGroups). Larger groups fall back to greedy matching.
 *
 * @param {{id:number, name?:string, netCents:number}[]} balances
 * @returns {{fromId:number, toId:number, amountCents:number}[]}
 */
export function minSettlements(balances) {
  const people = balances
    .map((b) => ({ id: b.id, net: Math.trunc(b.netCents) }))
    .filter((b) => b.net !== 0);
  const total = people.reduce((a, b) => a + b.net, 0);
  if (total !== 0) {
    throw new SplitError(`Balances do not sum to zero (off by ${total} cents).`);
  }
  if (people.length < 2) return [];

  const groups =
    people.length <= 15 ? exactZeroSumGroups(people.map((p) => p.net)) : [people.map((_, i) => i)];

  const transfers = [];
  for (const group of groups) {
    const members = group.map((i) => people[i]);
    transfers.push(...greedySettle(members));
  }
  return transfers;
}

/** Partition indices into the maximum number of zero-sum groups. */
function exactZeroSumGroups(values) {
  const n = values.length;
  const size = 1 << n;
  const sums = new Float64Array(size);
  for (let mask = 1; mask < size; mask++) {
    const bit = mask & -mask;
    const idx = 31 - Math.clz32(bit);
    sums[mask] = sums[mask ^ bit] + values[idx];
  }
  if (sums[size - 1] !== 0) {
    throw new SplitError('Balances do not sum to zero.');
  }
  const memo = new Map();
  const partition = (mask) => {
    if (mask === 0) return [];
    if (memo.has(mask)) return memo.get(mask);
    const lowest = mask & -mask;
    const rest = mask ^ lowest;
    let best = null;
    for (let sub = rest; ; sub = (sub - 1) & rest) {
      const group = sub | lowest;
      if (group !== mask && sums[group] === 0) {
        const remainder = mask ^ group;
        if (sums[remainder] === 0) {
          const candidate = [bitsOf(group), ...partition(remainder)];
          if (!best || candidate.length > best.length) best = candidate;
        }
      }
      if (sub === 0) break;
    }
    if (!best) best = [bitsOf(mask)];
    memo.set(mask, best);
    return best;
  };
  const bitsOf = (mask) => {
    const out = [];
    for (let i = 0; i < n; i++) if (mask & (1 << i)) out.push(i);
    return out;
  };
  return partition(size - 1);
}

/** Greedy settle inside one balanced set: each transfer zeroes someone out. */
function greedySettle(members) {
  const debtors = members
    .filter((m) => m.net < 0)
    .map((m) => ({ id: m.id, amt: -m.net }))
    .sort((a, b) => b.amt - a.amt);
  const creditors = members
    .filter((m) => m.net > 0)
    .map((m) => ({ id: m.id, amt: m.net }))
    .sort((a, b) => b.amt - a.amt);
  const out = [];
  let d = 0;
  let c = 0;
  while (d < debtors.length && c < creditors.length) {
    const debtor = debtors[d];
    const creditor = creditors[c];
    const amount = Math.min(debtor.amt, creditor.amt);
    if (amount > 0) out.push({ fromId: debtor.id, toId: creditor.id, amountCents: amount });
    debtor.amt -= amount;
    creditor.amt -= amount;
    if (debtor.amt === 0) d++;
    if (creditor.amt === 0) c++;
  }
  return out;
}

/** Format cents for text output, e.g. 1234 -> "12.34". */
export function centsToPlain(cents) {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(cents));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}
