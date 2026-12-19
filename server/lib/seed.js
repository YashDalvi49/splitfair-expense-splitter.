import { nowIso } from './db.js';
import { hashPassword } from './auth.js';
import { insertBill, validateBillPayload } from './store.js';

export const DEMO_EMAIL = 'demo@splitfair.app';
export const DEMO_PASSWORD = 'demo1234';

/** Insert a group with participants and validated bills. Used by the demo seed. */
export function seedGroup(db, userId, config) {
  const groupId = Number(
    db
      .prepare('INSERT INTO groups (user_id, name, description, emoji, currency, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(userId, config.name, config.description || '', config.emoji || '🧾', config.currency || '₹', config.createdAt || nowIso())
      .lastInsertRowid,
  );
  const insertMember = db.prepare(
    'INSERT INTO members (group_id, name, email, is_owner, created_at) VALUES (?, ?, ?, ?, ?)',
  );
  const byName = new Map();
  config.members.forEach((m, index) => {
    const id = Number(
      insertMember.run(groupId, m.name, m.email || '', index === 0 ? 1 : 0, nowIso()).lastInsertRowid,
    );
    byName.set(m.name, id);
  });
  const ids = [...byName.values()];

  for (const bill of config.bills) {
    const payload = validateBillPayload(
      {
        title: bill.title,
        note: bill.note,
        bill_date: bill.billDate,
        items: bill.items.map((item) => ({
          name: item.name,
          priceCents: item.priceCents,
          shares: item.shares.map(([name, weight = 1]) => {
            if (!byName.has(name)) throw new Error(`Seed error: unknown member ${name}`);
            return { memberId: byName.get(name), weight };
          }),
        })),
        payers: bill.payers.map(([name, amountCents]) => {
          if (!byName.has(name)) throw new Error(`Seed error: unknown payer ${name}`);
          return { memberId: byName.get(name), amountCents };
        }),
      },
      ids,
      config.currency || '₹',
    );
    insertBill(db, groupId, payload);
  }

  for (const s of config.settlements || []) {
    db.prepare(
      'INSERT INTO settlements (group_id, from_member_id, to_member_id, amount_cents, note, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(groupId, byName.get(s.from), byName.get(s.to), s.amountCents, s.note || '', s.createdAt || nowIso());
  }
  return groupId;
}

export function demoConfigs(owner) {
  return [
    {
      name: 'Goa Trip',
      description: '4 days in Goa with the gang',
      emoji: '🌴',
      currency: '₹',
      createdAt: '2026-12-01T09:15:00.000Z',
      members: [
        { name: owner.name, email: owner.email },
        { name: 'Priya Nair', email: 'priya@example.com' },
        { name: 'Rohan Kulkarni', email: 'rohan@example.com' },
        { name: 'Sneha Iyer', email: 'sneha@example.com' },
        { name: 'Kabir Shah', email: 'kabir@example.com' },
      ],
      bills: [
        {
          title: 'Beach Shack Dinner',
          note: 'Shack 21, Baga Beach',
          billDate: '2026-12-05',
          items: [
            { name: 'Prawn Curry', priceCents: 52000, shares: [['Priya Nair'], ['Rohan Kulkarni']] },
            { name: 'Fish Thali', priceCents: 38000, shares: [[owner.name]] },
            { name: 'Veg Pasta', priceCents: 34000, shares: [['Sneha Iyer'], ['Kabir Shah']] },
            {
              name: 'Kingfisher Beers',
              priceCents: 49000,
              shares: [[owner.name, 1], ['Priya Nair', 1], ['Rohan Kulkarni', 2]],
            },
            {
              name: 'Mocktails',
              priceCents: 30000,
              shares: [[owner.name, 1], ['Priya Nair', 1], ['Rohan Kulkarni', 1], ['Sneha Iyer', 1], ['Kabir Shah', 1]],
            },
          ],
          payers: [['Rohan Kulkarni', 120000], ['Priya Nair', 83000]],
        },
        {
          title: 'Sunset Cruise',
          note: 'Tickets + photo package',
          billDate: '2026-12-06',
          items: [
            {
              name: 'Cruise Tickets',
              priceCents: 240000,
              shares: [[owner.name, 1], ['Priya Nair', 1], ['Rohan Kulkarni', 1], ['Sneha Iyer', 1], ['Kabir Shah', 1]],
            },
            {
              name: 'Photo Package',
              priceCents: 35000,
              shares: [['Priya Nair', 1], ['Sneha Iyer', 1], ['Kabir Shah', 1]],
            },
          ],
          payers: [[owner.name, 275000]],
        },
        {
          title: 'Airport Cab',
          note: 'Kabir carried 2 bags',
          billDate: '2026-12-07',
          items: [
            {
              name: 'Cab Fare',
              priceCents: 90000,
              shares: [[owner.name, 1], ['Priya Nair', 1], ['Rohan Kulkarni', 1], ['Sneha Iyer', 1], ['Kabir Shah', 2]],
            },
          ],
          payers: [['Sneha Iyer', 90000]],
        },
      ],
      settlements: [
        {
          from: 'Rohan Kulkarni',
          to: 'Priya Nair',
          amountCents: 50000,
          note: 'UPI transfer on 8 Dec',
          createdAt: '2026-12-08T10:00:00.000Z',
        },
      ],
    },
    {
      name: 'Flat 302 · December',
      description: 'Rent, groceries and utilities',
      emoji: '🏠',
      currency: '₹',
      createdAt: '2026-12-02T08:00:00.000Z',
      members: [
        { name: owner.name, email: owner.email },
        { name: 'Sneha Iyer', email: 'sneha@example.com' },
        { name: 'Rohan Kulkarni', email: 'rohan@example.com' },
        { name: 'Priya Nair', email: 'priya@example.com' },
      ],
      bills: [
        {
          title: 'BigBasket Groceries',
          note: 'Monthly stock-up',
          billDate: '2026-12-03',
          items: [
            { name: 'Milk & Eggs', priceCents: 48000, shares: [[owner.name, 1], ['Sneha Iyer', 1], ['Rohan Kulkarni', 1], ['Priya Nair', 1]] },
            { name: 'Whey Protein', priceCents: 185000, shares: [['Rohan Kulkarni']] },
            { name: 'Coffee Beans', priceCents: 65000, shares: [[owner.name, 1], ['Sneha Iyer', 1]] },
            { name: 'Cleaning Supplies', priceCents: 42000, shares: [[owner.name, 1], ['Sneha Iyer', 1], ['Rohan Kulkarni', 1], ['Priya Nair', 1]] },
            { name: 'Late-night Snacks', priceCents: 36000, shares: [['Rohan Kulkarni', 2], ['Priya Nair', 1]] },
          ],
          payers: [['Sneha Iyer', 200000], [owner.name, 176000]],
        },
        {
          title: 'Electricity Bill (Nov)',
          note: 'BESCOM',
          billDate: '2026-12-01',
          items: [
            { name: 'Units consumed', priceCents: 286000, shares: [[owner.name, 1], ['Sneha Iyer', 1], ['Rohan Kulkarni', 1], ['Priya Nair', 1]] },
          ],
          payers: [[owner.name, 286000]],
        },
        {
          title: 'Act Fibernet Internet',
          note: 'Monthly plan',
          billDate: '2026-12-02',
          items: [
            { name: 'Unlimited 300 Mbps', priceCents: 99900, shares: [[owner.name, 1], ['Sneha Iyer', 1], ['Rohan Kulkarni', 1], ['Priya Nair', 1]] },
          ],
          payers: [['Priya Nair', 99900]],
        },
      ],
      settlements: [],
    },
  ];
}

/** Populate the demo account once, when the database has no users. */
export function seedDemo(db) {
  const existing = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  if (existing > 0) return false;
  const owner = { name: 'Aarav Mehta', email: DEMO_EMAIL };
  db.transaction(() => {
    const userId = Number(
      db
        .prepare('INSERT INTO users (name, email, password_hash, created_at) VALUES (?, ?, ?, ?)')
        .run(owner.name, owner.email, hashPassword(DEMO_PASSWORD), nowIso()).lastInsertRowid,
    );
    for (const config of demoConfigs(owner)) seedGroup(db, userId, config);
  })();
  return true;
}
