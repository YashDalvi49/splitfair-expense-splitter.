import { useEffect, useMemo, useState } from 'react';
import Modal from './Modal.jsx';
import { Avatar } from './Avatar.jsx';
import { centsToInput, formatMoney, parseAmount } from '../lib/format.js';
import { allocateCents } from '../../server/lib/split.js';

let keySeq = 0;
const nextKey = () => `item-${++keySeq}`;

const todayIso = () => new Date().toISOString().slice(0, 10);

function itemShares(item) {
  return Object.entries(item.shares).map(([memberId, weight]) => ({ memberId: Number(memberId), weight: Number(weight) }));
}

export default function BillForm({ open, group, bill, onClose, onSubmit }) {
  const members = group.members;
  const cur = group.currency || '₹';
  const editing = Boolean(bill);

  const [title, setTitle] = useState('');
  const [billDate, setBillDate] = useState(todayIso());
  const [note, setNote] = useState('');
  const [items, setItems] = useState([]);
  const [payers, setPayers] = useState([]);
  const [autoSingle, setAutoSingle] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError('');
    setBusy(false);
    if (bill) {
      setTitle(bill.title || '');
      setBillDate(bill.billDate || todayIso());
      setNote(bill.note || '');
      setItems(
        bill.items.map((it) => ({
          key: nextKey(),
          name: it.name,
          price: centsToInput(it.priceCents),
          shares: Object.fromEntries(it.shares.map((s) => [s.memberId, String(s.weight ?? 1)])),
        })),
      );
      setPayers(bill.payers.map((p) => ({ memberId: p.memberId, amount: centsToInput(p.amountCents) })));
      setAutoSingle(bill.payers.length === 1);
    } else {
      const allShares = {};
      for (const m of members) allShares[m.id] = '1';
      setTitle('');
      setBillDate(todayIso());
      setNote('');
      setItems([{ key: nextKey(), name: '', price: '', shares: allShares }]);
      setPayers([{ memberId: members[0]?.id ?? '', amount: '' }]);
      setAutoSingle(true);
    }
  }, [open, bill, group.id]);

  const totalCents = useMemo(() => items.reduce((sum, it) => sum + (parseAmount(it.price) ?? 0), 0), [items]);

  const effectivePayers = useMemo(() => {
    if (autoSingle) {
      const pid = Number(payers[0]?.memberId ?? members[0]?.id);
      return pid ? [{ memberId: pid, amountCents: totalCents }] : [];
    }
    return payers.map((p) => ({ memberId: Number(p.memberId), amountCents: parseAmount(p.amount) ?? 0 }));
  }, [autoSingle, payers, totalCents, members]);

  const assignedCents = effectivePayers.reduce((s, p) => s + p.amountCents, 0);
  const remainingCents = totalCents - assignedCents;

  function updateItem(key, patch) {
    setItems((prev) => prev.map((it) => (it.key === key ? { ...it, ...patch } : it)));
  }

  function addItem() {
    const shares = {};
    for (const m of members) shares[m.id] = '1';
    setItems((prev) => [...prev, { key: nextKey(), name: '', price: '', shares }]);
  }

  function removeItem(key) {
    setItems((prev) => (prev.length > 1 ? prev.filter((it) => it.key !== key) : prev));
  }

  function toggleConsumer(itemKey, memberId) {
    setItems((prev) =>
      prev.map((it) => {
        if (it.key !== itemKey) return it;
        const shares = { ...it.shares };
        if (shares[memberId] !== undefined) delete shares[memberId];
        else shares[memberId] = '1';
        return { ...it, shares };
      }),
    );
  }

  function setWeight(itemKey, memberId, raw) {
    setItems((prev) =>
      prev.map((it) => {
        if (it.key !== itemKey) return it;
        return { ...it, shares: { ...it.shares, [memberId]: raw } };
      }),
    );
  }

  function selectAll(itemKey) {
    setItems((prev) =>
      prev.map((it) => {
        if (it.key !== itemKey) return it;
        const shares = {};
        for (const m of members) shares[m.id] = it.shares[m.id] !== undefined && Number(it.shares[m.id]) > 0 ? String(it.shares[m.id]) : '1';
        return { ...it, shares };
      }),
    );
  }

  function clearConsumers(itemKey) {
    setItems((prev) => prev.map((it) => (it.key === itemKey ? { ...it, shares: {} } : it)));
  }

  function allocateItem(item) {
    const price = parseAmount(item.price);
    const entries = Object.entries(item.shares);
    const weights = entries.map(([, w]) => Number(w));
    if (price == null || price <= 0 || entries.length === 0 || weights.some((w) => !Number.isFinite(w) || w <= 0)) return null;
    try {
      const parts = allocateCents(price, weights);
      const map = {};
      entries.forEach(([mid], i) => {
        map[mid] = parts[i];
      });
      return map;
    } catch {
      return null;
    }
  }

  function splitEquallyRows(rows) {
    if (rows.length <= 1 || totalCents <= 0) return rows;
    const base = Math.floor(totalCents / rows.length);
    const rem = totalCents - base * rows.length;
    return rows.map((r, i) => ({ ...r, amount: centsToInput(base + (i < rem ? 1 : 0)) }));
  }

  function addPayerRow() {
    const currentRows = autoSingle
      ? [{ memberId: Number(payers[0]?.memberId ?? members[0]?.id), amount: centsToInput(totalCents) }]
      : payers.map((p) => ({ memberId: Number(p.memberId), amount: p.amount }));
    const used = new Set(currentRows.map((r) => r.memberId));
    const nextMember = members.find((m) => !used.has(m.id)) || members[0];
    const rows = [...currentRows, { memberId: nextMember.id, amount: '' }];
    setAutoSingle(false);
    setPayers(splitEquallyRows(rows));
  }

  function updatePayerRow(index, patch) {
    setPayers((prev) => prev.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  }

  function removePayerRow(index) {
    setPayers((prev) => {
      const rows = prev.filter((_, i) => i !== index);
      if (rows.length <= 1) {
        setAutoSingle(true);
        return [{ memberId: rows[0]?.memberId ?? members[0]?.id, amount: '' }];
      }
      return rows;
    });
  }

  function splitEqually() {
    setPayers((prev) => splitEquallyRows(prev.map((p) => ({ memberId: Number(p.memberId), amount: centsToInput(parseAmount(p.amount) ?? 0) }))));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const problems = [];
    if (title.trim().length < 2) problems.push('Add a bill title.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(billDate)) problems.push('Choose a valid bill date.');
    if (items.length === 0) problems.push('Add at least one item.');

    const payloadItems = [];
    items.forEach((it, idx) => {
      const label = it.name.trim() ? `"${it.name.trim()}"` : `Item ${idx + 1}`;
      const name = it.name.trim();
      const price = parseAmount(it.price);
      const shares = itemShares(it);
      if (!name) problems.push(`Item ${idx + 1}: add a name.`);
      if (price == null) problems.push(`${label}: enter a valid price (numbers only, up to 2 decimals).`);
      if (shares.length === 0) problems.push(`${label}: tick at least one person who consumed it.`);
      if (shares.some((s) => !Number.isFinite(s.weight) || s.weight <= 0)) problems.push(`${label}: consumption amounts must be greater than 0.`);
      payloadItems.push({ name, priceCents: price, shares });
    });

    if (totalCents <= 0) problems.push('The bill total must be greater than zero.');
    if (effectivePayers.length === 0 || effectivePayers.some((p) => !p.memberId)) problems.push('Choose who paid.');
    if (totalCents > 0 && assignedCents !== totalCents) {
      problems.push(`Payments assigned (${formatMoney(assignedCents, cur)}) must equal the bill total (${formatMoney(totalCents, cur)}).`);
    }
    if (problems.length > 0) {
      setError(problems.join(' '));
      return;
    }

    setError('');
    setBusy(true);
    try {
      await onSubmit({
        title: title.trim(),
        note: note.trim(),
        bill_date: billDate,
        items: payloadItems,
        payers: effectivePayers,
      });
    } catch (err) {
      setError(err.message || 'Could not save the bill.');
      setBusy(false);
    }
  }

  const usedMemberIds = new Set(payers.map((p) => Number(p.memberId)));

  return (
    <Modal
      open={open}
      onClose={busy ? undefined : onClose}
      size="lg"
      title={editing ? 'Edit bill' : 'Add itemized bill'}
      subtitle={editing ? 'Update items, consumers or payments. Balances recalculate instantly.' : 'Add every item, tick who consumed it, then record who paid.'}
      footer={
        <div className="modal-foot-stack">
          {error && (
            <div className="alert alert-error" role="alert">
              {error}
            </div>
          )}
          <div className="modal-foot-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button type="submit" form="bill-form" className="btn btn-primary" disabled={busy}>
              {busy ? 'Saving…' : editing ? 'Save changes' : 'Save bill'}
            </button>
          </div>
        </div>
      }
    >
      <form id="bill-form" className="bill-form" onSubmit={handleSubmit} noValidate>
        <div className="form-grid">
          <label className="field span-2">
            <span>Bill title</span>
            <input type="text" placeholder="e.g. Dinner at Thalassa" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={90} />
          </label>
          <label className="field">
            <span>Date</span>
            <input type="date" value={billDate} onChange={(e) => setBillDate(e.target.value)} />
          </label>
          <label className="field">
            <span>Note (optional)</span>
            <input type="text" placeholder="e.g. Friday night" value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} />
          </label>
        </div>

        <div className="subhead">
          <div>
            <h3>Items</h3>
            <p className="muted small">Each item is divided only among the people you tick. Use the amount box for unequal portions (e.g. 2 for a double plate, 0.5 for a half).</p>
          </div>
          <button type="button" className="btn btn-soft btn-sm" onClick={addItem}>
            + Add item
          </button>
        </div>

        <div className="item-editor-list">
          {items.map((item, idx) => {
            const alloc = allocateItem(item);
            return (
              <div className="item-card" key={item.key}>
                <div className="item-fields">
                  <span className="item-num" aria-hidden="true">
                    {idx + 1}
                  </span>
                  <input
                    className="grow"
                    type="text"
                    placeholder="Item name (e.g. Butter chicken)"
                    value={item.name}
                    onChange={(e) => updateItem(item.key, { name: e.target.value })}
                    maxLength={90}
                    aria-label={`Item ${idx + 1} name`}
                  />
                  <div className="price-input">
                    <span aria-hidden="true">{cur}</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="0.00"
                      value={item.price}
                      onChange={(e) => updateItem(item.key, { price: e.target.value })}
                      aria-label={`Item ${idx + 1} price`}
                    />
                  </div>
                  <button type="button" className="icon-btn danger" onClick={() => removeItem(item.key)} disabled={items.length === 1} aria-label={`Remove item ${idx + 1}`}>
                    <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
                      <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
                    </svg>
                  </button>
                </div>

                <div className="consumers">
                  <div className="consumers-head">
                    <span className="label">Who consumed it?</span>
                    <div className="consumers-quick">
                      <button type="button" className="link-btn" onClick={() => selectAll(item.key)}>
                        Everyone
                      </button>
                      <button type="button" className="link-btn" onClick={() => clearConsumers(item.key)}>
                        Clear
                      </button>
                    </div>
                  </div>
                  {Object.keys(item.shares).length === 0 && <p className="hint-error">No one selected yet — tick at least one person.</p>}
                  <div className="consumer-grid">
                    {members.map((m) => {
                      const weight = item.shares[m.id];
                      const selected = weight !== undefined;
                      return (
                        <div className={`consumer ${selected ? 'on' : ''}`} key={m.id}>
                          <label className="consumer-label">
                            <input type="checkbox" checked={selected} onChange={() => toggleConsumer(item.key, m.id)} />
                            <Avatar name={m.name} memberId={m.id} size="xs" />
                            <span className="consumer-name">{m.name}</span>
                          </label>
                          {selected && (
                            <>
                              <input
                                type="text"
                                inputMode="decimal"
                                className="weight-input"
                                value={weight}
                                onChange={(e) => setWeight(item.key, m.id, e.target.value)}
                                aria-label={`Consumption amount for ${m.name}`}
                              />
                              <span className="consumer-amt">{alloc && alloc[m.id] !== undefined ? formatMoney(alloc[m.id], cur) : '—'}</span>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="subhead">
          <div>
            <h3>Who paid?</h3>
            <p className="muted small">One payer or several people who chipped in — the sum must match the bill total.</p>
          </div>
        </div>

        <div className="payer-box">
          {autoSingle ? (
            <div className="payer-single">
              <label className="field">
                <span>Paid by</span>
                <select value={payers[0]?.memberId ?? ''} onChange={(e) => setPayers([{ memberId: Number(e.target.value), amount: '' }])}>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="payer-amount-chip">
                <span className="stat-label">Paid</span>
                <strong>{formatMoney(totalCents, cur)}</strong>
              </div>
              <button type="button" className="link-btn" onClick={addPayerRow}>
                + Multiple payers
              </button>
            </div>
          ) : (
            <div className="payer-rows">
              {payers.map((p, i) => (
                <div className="payer-row" key={i}>
                  <select value={p.memberId} onChange={(e) => updatePayerRow(i, { memberId: Number(e.target.value) })} aria-label={`Payer ${i + 1}`}>
                    {members.map((m) => (
                      <option key={m.id} value={m.id} disabled={usedMemberIds.has(m.id) && Number(p.memberId) !== m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                  <div className="price-input">
                    <span aria-hidden="true">{cur}</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="0.00"
                      value={p.amount}
                      onChange={(e) => updatePayerRow(i, { amount: e.target.value })}
                      aria-label={`Amount paid by payer ${i + 1}`}
                    />
                  </div>
                  <button type="button" className="icon-btn danger" onClick={() => removePayerRow(i)} aria-label={`Remove payer ${i + 1}`}>
                    <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
                      <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
                    </svg>
                  </button>
                </div>
              ))}
              <div className="payer-actions">
                <button type="button" className="btn btn-soft btn-sm" onClick={addPayerRow}>
                  + Add payer
                </button>
                <button type="button" className="btn btn-soft btn-sm" onClick={splitEqually}>
                  Split equally
                </button>
              </div>
            </div>
          )}

          <div className="payer-summary">
            <div>
              <span className="stat-label">Bill total</span>
              <strong>{formatMoney(totalCents, cur)}</strong>
            </div>
            <div>
              <span className="stat-label">Assigned</span>
              <strong>{formatMoney(assignedCents, cur)}</strong>
            </div>
            <div>
              <span className="stat-label">Remaining</span>
              <strong className={remainingCents === 0 ? 'positive' : 'negative'}>{formatMoney(remainingCents, cur)}</strong>
            </div>
          </div>
        </div>
      </form>
    </Modal>
  );
}
