import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../App.jsx';
import { Avatar } from '../components/Avatar.jsx';
import Modal from '../components/Modal.jsx';
import { useToast } from '../components/Toast.jsx';
import BillForm from '../components/BillForm.jsx';
import WhatsAppModal from '../components/WhatsAppModal.jsx';
import { allocateCents } from '../../server/lib/split.js';
import { CURRENCY_CHOICES, EMOJI_CHOICES, centsToInput, formatDate, formatMoney, formatWeight, parseAmount, signedMoney } from '../lib/format.js';

/* ---------- Edit group modal ---------- */

function EditGroupModal({ open, group, onClose, onUpdated, onRequestDelete }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [emoji, setEmoji] = useState('🧾');
  const [currency, setCurrency] = useState('₹');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(group.name);
    setDescription(group.description || '');
    setEmoji(group.emoji || '🧾');
    setCurrency(group.currency || '₹');
    setError('');
    setBusy(false);
  }, [open, group]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (name.trim().length < 2) {
      setError('Group name must be at least 2 characters.');
      return;
    }
    setBusy(true);
    try {
      const res = await api.updateGroup(group.id, { name: name.trim(), description: description.trim(), emoji, currency });
      onUpdated(res.group);
    } catch (err) {
      setError(err.message || 'Could not update the group.');
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={busy ? undefined : onClose}
      title="Edit group"
      subtitle="Update the name, icon or currency. Changing currency only changes the display symbol."
      footer={
        <div className="modal-foot-stack">
          {error && (
            <div className="alert alert-error" role="alert">
              {error}
            </div>
          )}
          <div className="modal-foot-actions modal-foot-between">
            <button type="button" className="btn btn-danger-soft" onClick={onRequestDelete} disabled={busy}>
              Delete group
            </button>
            <div className="btn-row">
              <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
                Cancel
              </button>
              <button type="submit" form="edit-group-form" className="btn btn-primary" disabled={busy}>
                {busy ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </div>
        </div>
      }
    >
      <form id="edit-group-form" className="stack" onSubmit={handleSubmit} noValidate>
        <label className="field">
          <span>Group name</span>
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        </label>
        <label className="field">
          <span>Description (optional)</span>
          <input type="text" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={120} />
        </label>
        <div className="field">
          <span>Icon</span>
          <div className="emoji-grid">
            {EMOJI_CHOICES.map((e) => (
              <button key={e} type="button" className={`emoji-btn ${emoji === e ? 'on' : ''}`} onClick={() => setEmoji(e)} aria-pressed={emoji === e} aria-label={`Choose ${e}`}>
                {e}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <span>Currency</span>
          <div className="segmented segmented-inline">
            {CURRENCY_CHOICES.map((c) => (
              <button key={c} type="button" className={currency === c ? 'on' : ''} onClick={() => setCurrency(c)} aria-pressed={currency === c}>
                {c}
              </button>
            ))}
          </div>
        </div>
      </form>
    </Modal>
  );
}

/* ---------- Record payment modal ---------- */

function RecordPaymentModal({ open, group, preset, onClose, onRecorded }) {
  const cur = group.currency || '₹';
  const [fromMemberId, setFromMemberId] = useState('');
  const [toMemberId, setToMemberId] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFromMemberId(String(preset?.fromMemberId ?? group.members[0]?.id ?? ''));
    const fallbackTo = group.members.find((m) => m.id !== (preset?.fromMemberId ?? group.members[0]?.id))?.id ?? group.members[0]?.id ?? '';
    setToMemberId(String(preset?.toMemberId ?? fallbackTo));
    setAmount(preset?.amountCents != null ? centsToInput(preset.amountCents) : '');
    setNote(preset?.note || '');
    setError('');
    setBusy(false);
  }, [open, preset, group]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    const from = Number(fromMemberId);
    const to = Number(toMemberId);
    const cents = parseAmount(amount);
    if (!from || !to) {
      setError('Choose who paid and who received.');
      return;
    }
    if (from === to) {
      setError('Payer and receiver must be different people.');
      return;
    }
    if (cents == null || cents <= 0) {
      setError('Enter a valid amount greater than zero (up to 2 decimals).');
      return;
    }
    setBusy(true);
    try {
      const res = await api.addSettlement(group.id, { fromMemberId: from, toMemberId: to, amountCents: cents, note: note.trim() });
      onRecorded(res.group);
    } catch (err) {
      setError(err.message || 'Could not record the payment.');
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={busy ? undefined : onClose}
      title="Record a payment"
      subtitle="Use this when someone has already paid another person back — fully or partially."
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
            <button type="submit" form="record-payment-form" className="btn btn-primary" disabled={busy}>
              {busy ? 'Recording…' : 'Record payment'}
            </button>
          </div>
        </div>
      }
    >
      <form id="record-payment-form" className="stack" onSubmit={handleSubmit} noValidate>
        <div className="form-grid">
          <label className="field">
            <span>Who paid</span>
            <select value={fromMemberId} onChange={(e) => setFromMemberId(e.target.value)}>
              {group.members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Who received</span>
            <select value={toMemberId} onChange={(e) => setToMemberId(e.target.value)}>
              {group.members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="field">
          <span>Amount ({cur})</span>
          <input type="text" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label className="field">
          <span>Note (optional)</span>
          <input type="text" placeholder="e.g. Paid via UPI" value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} />
        </label>
        <p className="form-hint">Recorded payments reduce the remaining balances and the settlement plan updates automatically.</p>
      </form>
    </Modal>
  );
}

/* ---------- Confirm dialog ---------- */

function ConfirmModal({ confirm, busy, onCancel }) {
  return (
    <Modal
      open={Boolean(confirm)}
      onClose={busy ? undefined : onCancel}
      size="sm"
      title={confirm?.title || 'Are you sure?'}
      footer={
        <div className="modal-foot-actions">
          <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button type="button" className={`btn ${confirm?.danger ? 'btn-danger' : 'btn-primary'}`} onClick={confirm?.onConfirm} disabled={busy}>
            {busy ? 'Working…' : confirm?.confirmLabel || 'Confirm'}
          </button>
        </div>
      }
    >
      <p className="confirm-text">{confirm?.message}</p>
    </Modal>
  );
}

/* ---------- Bill card ---------- */

function BillCard({ bill, group, onEdit, onDelete }) {
  const cur = group.currency || '₹';
  const memberName = useMemo(() => new Map(group.members.map((m) => [m.id, m.name])), [group.members]);
  return (
    <article className="bill-card">
      <header className="bill-head">
        <div>
          <h3>{bill.title}</h3>
          <p className="muted small">
            {formatDate(bill.billDate)}
            {bill.note ? ` · ${bill.note}` : ''}
          </p>
        </div>
        <div className="bill-head-right">
          <strong className="bill-total">{formatMoney(bill.totalCents, cur)}</strong>
          <div className="bill-actions">
            <button type="button" className="icon-btn" onClick={onEdit} aria-label={`Edit ${bill.title}`}>
              <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
                <path d="M4 16h3l8-8-3-3-8 8v3zM12.5 4.5l3 3" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" />
              </svg>
            </button>
            <button type="button" className="icon-btn danger" onClick={onDelete} aria-label={`Delete ${bill.title}`}>
              <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
                <path d="M5 6h10M8 6V4.5h4V6M7 6l.6 9.5h4.8L13 6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </div>
        </div>
      </header>

      <div className="bill-payers">
        <span className="label">Paid by</span>
        {bill.payers.map((p) => (
          <span className="payer-chip" key={p.memberId}>
            <Avatar name={memberName.get(p.memberId) || '?'} memberId={p.memberId} size="xs" />
            {memberName.get(p.memberId) || 'Member'} · {formatMoney(p.amountCents, cur)}
          </span>
        ))}
      </div>

      <ul className="bill-items">
        {bill.items.map((item) => {
          const shares = item.shares || [];
          let parts = [];
          if (item.priceCents > 0 && shares.length > 0) {
            try {
              parts = allocateCents(
                item.priceCents,
                shares.map((s) => s.weight),
              );
            } catch {
              parts = [];
            }
          }
          return (
            <li key={item.id} className="bill-item">
              <div className="bill-item-top">
                <span className="bill-item-name">{item.name}</span>
                <span className="bill-item-price">{formatMoney(item.priceCents, cur)}</span>
              </div>
              <div className="bill-item-shares">
                {shares.map((s, i) => (
                  <span className="share-chip" key={s.memberId}>
                    <Avatar name={memberName.get(s.memberId) || '?'} memberId={s.memberId} size="xs" />
                    {memberName.get(s.memberId) || 'Member'}
                    {Number(s.weight) !== 1 ? ` ×${formatWeight(s.weight)}` : ''}
                    {parts[i] !== undefined ? <em>· {formatMoney(parts[i], cur)}</em> : null}
                  </span>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
    </article>
  );
}

/* ---------- People tab ---------- */

function PeopleTab({ group, onAdd, onRename, onRemove }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState('');

  async function handleAdd(e) {
    e.preventDefault();
    setError('');
    if (name.trim().length < 2) {
      setError('Enter the participant name (at least 2 characters).');
      return;
    }
    setBusy(true);
    try {
      await onAdd({ name: name.trim(), email: email.trim() });
      setName('');
      setEmail('');
      setError('');
    } catch (err) {
      setError(err.message || 'Could not add the participant.');
    } finally {
      setBusy(false);
    }
  }

  async function saveRename(memberId) {
    const trimmed = editName.trim();
    if (trimmed.length < 2) {
      setError('Name must be at least 2 characters.');
      return;
    }
    try {
      await onRename(memberId, trimmed);
      setEditingId(null);
      setError('');
    } catch (err) {
      setError(err.message || 'Could not rename the participant.');
    }
  }

  return (
    <div className="people-grid">
      <section className="panel">
        <header className="panel-head">
          <div>
            <h2>Participants</h2>
            <p className="muted small">Everyone whose share is tracked in this group.</p>
          </div>
          <span className="pill pill-muted">{group.members.length} people</span>
        </header>
        <ul className="member-list">
          {group.members.map((m) => (
            <li key={m.id} className="member-row">
              <Avatar name={m.name} memberId={m.id} />
              <div className="member-info">
                {editingId === m.id ? (
                  <div className="member-edit">
                    <input type="text" value={editName} onChange={(e) => setEditName(e.target.value)} maxLength={80} aria-label={`New name for ${m.name}`} />
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => saveRename(m.id)}>
                      Save
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditingId(null)}>
                      Cancel
                    </button>
                  </div>
                ) : (
                  <>
                    <strong>
                      {m.name}
                      {m.isOwner && <span className="you-tag">you</span>}
                    </strong>
                    <span className="muted small">{m.email || (m.isOwner ? 'Group owner' : 'No email added')}</span>
                  </>
                )}
              </div>
              {editingId !== m.id && (
                <div className="member-actions">
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => {
                      setEditingId(m.id);
                      setEditName(m.name);
                    }}
                    aria-label={`Rename ${m.name}`}
                  >
                    <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
                      <path d="M4 16h3l8-8-3-3-8 8v3zM12.5 4.5l3 3" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" />
                    </svg>
                  </button>
                  <button type="button" className="icon-btn danger" onClick={() => onRemove(m)} aria-label={`Remove ${m.name}`}>
                    <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
                      <path d="M5 6h10M8 6V4.5h4V6M7 6l.6 9.5h4.8L13 6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="panel">
        <header className="panel-head">
          <div>
            <h2>Add participant</h2>
            <p className="muted small">Add friends, roommates or whoever joined the event.</p>
          </div>
        </header>
        <form className="stack" onSubmit={handleAdd} noValidate>
          <label className="field">
            <span>Name</span>
            <input type="text" placeholder="e.g. Kabir Sharma" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
          </label>
          <label className="field">
            <span>Email (optional)</span>
            <input type="email" placeholder="kabir@example.com" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={160} />
          </label>
          {error && (
            <div className="alert alert-error" role="alert">
              {error}
            </div>
          )}
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Adding…' : 'Add participant'}
          </button>
          <p className="form-hint">Participants who already appear in bills can&apos;t be removed — delete or edit those bills first.</p>
        </form>
      </section>
    </div>
  );
}

/* ---------- Main page ---------- */

export default function GroupDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [group, setGroup] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [tab, setTab] = useState('overview');
  const [billForm, setBillForm] = useState({ open: false, bill: null });
  const [waOpen, setWaOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [paymentModal, setPaymentModal] = useState({ open: false, preset: null });
  const [confirm, setConfirm] = useState(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [busyKey, setBusyKey] = useState(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setLoadError('');
    setGroup(null);
    setTab('overview');
    api
      .group(id)
      .then((res) => {
        if (alive) setGroup(res.group);
      })
      .catch((err) => {
        if (alive) setLoadError(err.message || 'Could not load this group.');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [id]);

  const closeConfirm = useCallback(() => {
    if (confirmBusy) return;
    setConfirm(null);
  }, [confirmBusy]);

  if (loading) {
    return (
      <div className="page">
        <div className="app-loading inline">
          <div className="spinner" aria-hidden="true" />
          <p>Loading group…</p>
        </div>
      </div>
    );
  }

  if (loadError || !group) {
    return (
      <div className="page">
        <div className="alert alert-error" role="alert">
          {loadError || 'Group not found.'}
        </div>
        <Link to="/" className="btn btn-ghost">
          ← Back to dashboard
        </Link>
      </div>
    );
  }

  const cur = group.currency || '₹';
  const ownerId = group.ownerMemberId;
  const memberName = new Map(group.members.map((m) => [m.id, m.name]));

  async function runMarkPaid(t) {
    setBusyKey(`${t.fromMemberId}-${t.toMemberId}-${t.amountCents}`);
    try {
      const res = await api.addSettlement(group.id, {
        fromMemberId: t.fromMemberId,
        toMemberId: t.toMemberId,
        amountCents: t.amountCents,
        note: '',
      });
      setGroup(res.group);
      toast(`Recorded ${formatMoney(t.amountCents, cur)} from ${t.fromName} to ${t.toName}.`);
    } catch (err) {
      toast(err.message || 'Could not record the payment.', 'error');
    } finally {
      setBusyKey(null);
    }
  }

  async function saveBill(payload) {
    let res;
    if (billForm.bill) res = await api.updateBill(billForm.bill.id, payload);
    else res = await api.createBill(group.id, payload);
    setGroup(res.group);
    setBillForm({ open: false, bill: null });
    toast(billForm.bill ? 'Bill updated — balances recalculated.' : 'Bill added — balances recalculated.');
  }

  async function addMember(payload) {
    const res = await api.addMember(group.id, payload);
    setGroup(res.group);
    toast(`${payload.name} added to the group.`);
  }

  async function renameMember(memberId, name) {
    const res = await api.updateMember(memberId, { name });
    setGroup(res.group);
    toast('Participant renamed.');
  }

  function askRemoveMember(member) {
    setConfirm({
      title: `Remove ${member.name}?`,
      message: `${member.name} will be removed from this group. This only works if they don't appear in any bill or recorded payment yet.`,
      confirmLabel: 'Remove participant',
      danger: true,
      onConfirm: async () => {
        try {
          const res = await api.deleteMember(member.id);
          setGroup(res.group);
          toast(`${member.name} removed.`);
          setConfirm(null);
        } catch (err) {
          setConfirm(null);
          toast(err.message || 'Could not remove the participant.', 'error');
        }
      },
    });
  }

  function askDeleteBill(bill) {
    setConfirm({
      title: `Delete "${bill.title}"?`,
      message: 'The bill and all its item shares will be permanently removed and balances recalculated.',
      confirmLabel: 'Delete bill',
      danger: true,
      onConfirm: async () => {
        try {
          const res = await api.deleteBill(bill.id);
          setGroup(res.group);
          toast('Bill deleted.');
          setConfirm(null);
        } catch (err) {
          setConfirm(null);
          toast(err.message || 'Could not delete the bill.', 'error');
        }
      },
    });
  }

  function askDeleteSettlement(s) {
    setConfirm({
      title: 'Delete this recorded payment?',
      message: `${memberName.get(s.fromMemberId) || 'Member'} → ${memberName.get(s.toMemberId) || 'Member'} · ${formatMoney(s.amountCents, cur)}. Deleting it restores the outstanding balances.`,
      confirmLabel: 'Delete payment',
      danger: true,
      onConfirm: async () => {
        try {
          const res = await api.deleteSettlement(s.id);
          setGroup(res.group);
          toast('Recorded payment deleted.');
          setConfirm(null);
        } catch (err) {
          setConfirm(null);
          toast(err.message || 'Could not delete the payment.', 'error');
        }
      },
    });
  }

  function askDeleteGroup() {
    setConfirm({
      title: `Delete "${group.name}"?`,
      message: 'All bills, items, participants and recorded payments in this group will be permanently removed.',
      confirmLabel: 'Delete group',
      danger: true,
      onConfirm: async () => {
        try {
          await api.deleteGroup(group.id);
          toast('Group deleted.');
          navigate('/');
        } catch (err) {
          setConfirm(null);
          toast(err.message || 'Could not delete the group.', 'error');
        }
      },
    });
  }

  return (
    <div className="page group-page">
      <section className="group-hero panel">
        <div className="group-hero-main">
          <Link to="/" className="back-link">
            ← Dashboard
          </Link>
          <div className="group-hero-title">
            <span className="group-emoji lg" aria-hidden="true">
              {group.emoji || '🧾'}
            </span>
            <div>
              <h1>{group.name}</h1>
              <p className="muted">{group.description || 'Shared expenses'}</p>
            </div>
          </div>
          <div className="hero-pills">
            <span className="pill pill-muted">{group.members.length} people</span>
            <span className="pill pill-muted">
              {group.totals.billCount} bill{group.totals.billCount === 1 ? '' : 's'}
            </span>
            <span className="pill pill-brand">Total {formatMoney(group.totals.totalCents, cur)}</span>
            {group.plan.length > 0 ? (
              <span className="pill pill-amber">
                {group.plan.length} transfer{group.plan.length === 1 ? '' : 's'} to settle
              </span>
            ) : (
              <span className="pill pill-success">All settled</span>
            )}
          </div>
        </div>
        <div className="group-hero-actions">
          <button type="button" className="btn btn-whatsapp" onClick={() => setWaOpen(true)}>
            <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">
              <path
                d="M12 3a9 9 0 0 0-7.8 13.5L3 21l4.6-1.2A9 9 0 1 0 12 3zm0 2a7 7 0 1 1-3.6.98l.4-.1 3.2-.84-.84 3.2-.1.4A7 7 0 0 1 12 5z"
                fill="currentColor"
              />
            </svg>
            WhatsApp summary
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setBillForm({ open: true, bill: null })}>
            + Add bill
          </button>
          <button type="button" className="icon-btn bordered" onClick={() => setEditOpen(true)} aria-label="Edit group settings">
            <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
              <path
                d="M10 6.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM10 2.5v1.7M10 15.8v1.7M2.5 10h1.7M15.8 10h1.7M4.7 4.7l1.2 1.2M14.1 14.1l1.2 1.2M15.3 4.7l-1.2 1.2M5.9 14.1l-1.2 1.2"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      </section>

      <div className="tabs" role="tablist" aria-label="Group sections">
        <button type="button" role="tab" aria-selected={tab === 'overview'} className={tab === 'overview' ? 'on' : ''} onClick={() => setTab('overview')}>
          Overview
        </button>
        <button type="button" role="tab" aria-selected={tab === 'bills'} className={tab === 'bills' ? 'on' : ''} onClick={() => setTab('bills')}>
          Bills <span className="tab-count">{group.bills.length}</span>
        </button>
        <button type="button" role="tab" aria-selected={tab === 'people'} className={tab === 'people' ? 'on' : ''} onClick={() => setTab('people')}>
          People <span className="tab-count">{group.members.length}</span>
        </button>
      </div>

      {tab === 'overview' && (
        <div className="overview">
          <section className="panel">
            <header className="panel-head">
              <div>
                <h2>Settlement plan</h2>
                <p className="muted small">The fewest transfers that settle everyone — final balances stay exactly the same.</p>
              </div>
              {group.plan.length > 0 && (
                <span className="pill pill-brand">
                  {group.plan.length} transfer{group.plan.length === 1 ? '' : 's'} · minimum
                </span>
              )}
            </header>

            {group.plan.length === 0 ? (
              <div className="settled-state">
                <span className="settled-ico" aria-hidden="true">
                  ✅
                </span>
                <div>
                  <strong>Everyone is settled up</strong>
                  <p className="muted">
                    {group.bills.length === 0 ? 'Add a bill to start tracking who owes whom.' : 'No transfers are needed right now.'}
                  </p>
                </div>
              </div>
            ) : (
              <div className="settle-list">
                {group.plan.map((t) => {
                  const fromYou = t.fromMemberId === ownerId;
                  const toYou = t.toMemberId === ownerId;
                  const key = `${t.fromMemberId}-${t.toMemberId}-${t.amountCents}`;
                  return (
                    <article key={key} className={`settle-card ${fromYou || toYou ? 'is-you' : ''}`}>
                      <div className="settle-flow">
                        <div className="settle-person">
                          <Avatar name={t.fromName} memberId={t.fromMemberId} />
                          <div className="settle-person-text">
                            <strong>
                              {t.fromName}
                              {fromYou && <span className="you-tag">you</span>}
                            </strong>
                            <span className="settle-role">pays</span>
                          </div>
                        </div>
                        <span className="settle-arrow" aria-hidden="true">
                          <svg viewBox="0 0 28 16" width="28" height="16">
                            <path d="M2 8h22M18 3l6 5-6 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        </span>
                        <div className="settle-person">
                          <Avatar name={t.toName} memberId={t.toMemberId} />
                          <div className="settle-person-text">
                            <strong>
                              {t.toName}
                              {toYou && <span className="you-tag">you</span>}
                            </strong>
                            <span className="settle-role">receives</span>
                          </div>
                        </div>
                      </div>
                      <div className="settle-side">
                        <strong className="settle-amount">{formatMoney(t.amountCents, cur)}</strong>
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => runMarkPaid(t)} disabled={busyKey !== null}>
                          {busyKey === key ? 'Recording…' : 'Mark as paid'}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            <div className="panel-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setPaymentModal({ open: true, preset: null })}>
                Record a payment manually
              </button>
            </div>
          </section>

          <section className="panel">
            <header className="panel-head">
              <div>
                <h2>Balances</h2>
                <p className="muted small">Paid = money put in · Share = consumed · Net = paid − share</p>
              </div>
            </header>
            <ul className="bal-list">
              {group.balances.map((b) => {
                const isYou = b.id === ownerId;
                const cls = b.netCents > 0 ? 'pos' : b.netCents < 0 ? 'neg' : 'zero';
                return (
                  <li key={b.id} className={`bal-row ${isYou ? 'is-you' : ''}`}>
                    <Avatar name={b.name} memberId={b.id} />
                    <div className="bal-main">
                      <div className="bal-name">
                        {b.name}
                        {isYou && <span className="you-tag">you</span>}
                      </div>
                      <div className="bal-sub">
                        <span>
                          Paid <strong>{formatMoney(b.paidCents, cur)}</strong>
                        </span>
                        <span>
                          Share <strong>{formatMoney(b.shareCents, cur)}</strong>
                        </span>
                      </div>
                    </div>
                    <div className={`bal-net ${cls}`}>
                      <span className="bal-net-amt">{b.netCents === 0 ? formatMoney(0, cur) : signedMoney(b.netCents, cur)}</span>
                      <span className="bal-net-label">{b.netCents > 0 ? 'gets back' : b.netCents < 0 ? 'owes' : 'settled'}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          {group.settlements.length > 0 && (
            <section className="panel">
              <header className="panel-head">
                <div>
                  <h2>Recorded payments</h2>
                  <p className="muted small">Payments already made between participants — these reduce the plan above.</p>
                </div>
                <span className="pill pill-muted">{group.settlements.length}</span>
              </header>
              <ul className="payment-list">
                {group.settlements.map((s) => (
                  <li key={s.id} className="payment-row">
                    <div className="payment-who">
                      <Avatar name={memberName.get(s.fromMemberId) || '?'} memberId={s.fromMemberId} size="sm" />
                      <span>{memberName.get(s.fromMemberId) || 'Member'}</span>
                      <span className="muted">paid</span>
                      <Avatar name={memberName.get(s.toMemberId) || '?'} memberId={s.toMemberId} size="sm" />
                      <span>{memberName.get(s.toMemberId) || 'Member'}</span>
                    </div>
                    <div className="payment-right">
                      <div className="payment-amt">
                        <strong>{formatMoney(s.amountCents, cur)}</strong>
                        <span className="muted small">
                          {formatDate(s.createdAt)}
                          {s.note ? ` · ${s.note}` : ''}
                        </span>
                      </div>
                      <button type="button" className="icon-btn danger" onClick={() => askDeleteSettlement(s)} aria-label="Delete recorded payment">
                        <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
                          <path d="M5 6h10M8 6V4.5h4V6M7 6l.6 9.5h4.8L13 6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {tab === 'bills' && (
        <div className="bills-tab">
          <div className="section-head">
            <h2>Itemized bills</h2>
            <button type="button" className="btn btn-primary" onClick={() => setBillForm({ open: true, bill: null })}>
              + Add bill
            </button>
          </div>
          {group.bills.length === 0 ? (
            <div className="empty-state">
              <div className="empty-ico" aria-hidden="true">
                🧾
              </div>
              <h3>No bills yet</h3>
              <p className="muted">Add a bill, list every item and tick who consumed it. SplitFair divides each item only among those people.</p>
              <button type="button" className="btn btn-primary" onClick={() => setBillForm({ open: true, bill: null })}>
                Add your first bill
              </button>
            </div>
          ) : (
            <div className="bill-list">
              {group.bills.map((bill) => (
                <BillCard key={bill.id} bill={bill} group={group} onEdit={() => setBillForm({ open: true, bill })} onDelete={() => askDeleteBill(bill)} />
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'people' && <PeopleTab group={group} onAdd={addMember} onRename={renameMember} onRemove={askRemoveMember} />}

      <BillForm
        open={billForm.open}
        group={group}
        bill={billForm.bill}
        onClose={() => setBillForm({ open: false, bill: null })}
        onSubmit={saveBill}
      />
      <WhatsAppModal open={waOpen} group={group} onClose={() => setWaOpen(false)} />
      <EditGroupModal
        open={editOpen}
        group={group}
        onClose={() => setEditOpen(false)}
        onUpdated={(g) => {
          setGroup(g);
          setEditOpen(false);
          toast('Group updated.');
        }}
        onRequestDelete={() => {
          setEditOpen(false);
          askDeleteGroup();
        }}
      />
      <RecordPaymentModal
        open={paymentModal.open}
        group={group}
        preset={paymentModal.preset}
        onClose={() => setPaymentModal({ open: false, preset: null })}
        onRecorded={(g) => {
          setGroup(g);
          setPaymentModal({ open: false, preset: null });
          toast('Payment recorded — balances updated.');
        }}
      />
      <ConfirmModal
        confirm={confirm}
        busy={confirmBusy}
        onCancel={closeConfirm}
      />
    </div>
  );
}
