import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../App.jsx';
import { Avatar } from '../components/Avatar.jsx';
import Modal from '../components/Modal.jsx';
import { useToast } from '../components/Toast.jsx';
import { CURRENCY_CHOICES, EMOJI_CHOICES, formatMoney, parseAmount } from '../lib/format.js';
import { allocateCents } from '../../server/lib/split.js';

function GroupCard({ group }) {
  const cur = group.currency || '₹';
  const balance = group.yourBalanceCents;
  const names = group.memberNames || [];
  const stacked = names.slice(0, 4);
  const extra = names.length - stacked.length;
  return (
    <Link to={`/groups/${group.id}`} className="group-card">
      <div className="group-card-top">
        <span className="group-emoji" aria-hidden="true">
          {group.emoji || '🧾'}
        </span>
        <div className="group-titles">
          <h3>{group.name}</h3>
          <p className="muted small">{group.description || 'No description'}</p>
        </div>
      </div>
      <div className="group-card-mid">
        <div className="avatar-stack" aria-label={`${group.memberCount} participants`}>
          {stacked.map((name, i) => (
            <Avatar key={`${name}-${i}`} name={name} memberId={i + 1} size="sm" />
          ))}
          {extra > 0 && <span className="avatar avatar-sm avatar-more">+{extra}</span>}
        </div>
        <span className="muted small">{group.memberCount} people</span>
      </div>
      <div className="group-card-stats">
        <div>
          <span className="stat-label">Total spent</span>
          <strong>{formatMoney(group.totalCents, cur)}</strong>
        </div>
        <div>
          <span className="stat-label">Bills</span>
          <strong>{group.billCount}</strong>
        </div>
      </div>
      <div className="group-card-foot">
        {balance > 0 && <span className="pill pill-success">You get back {formatMoney(balance, cur)}</span>}
        {balance < 0 && <span className="pill pill-danger">You owe {formatMoney(-balance, cur)}</span>}
        {balance === 0 && <span className="pill pill-muted">You&apos;re settled up</span>}
        {group.settlementCount > 0 ? (
          <span className="muted small">
            {group.settlementCount} transfer{group.settlementCount === 1 ? '' : 's'} left
          </span>
        ) : group.billCount > 0 ? (
          <span className="muted small">All settled</span>
        ) : null}
      </div>
    </Link>
  );
}

function CreateGroupModal({ open, onClose, onCreated }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [emoji, setEmoji] = useState('🌴');
  const [currency, setCurrency] = useState('₹');
  const [namesText, setNamesText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setName('');
      setDescription('');
      setEmoji('🌴');
      setCurrency('₹');
      setNamesText('');
      setError('');
    }
  }, [open]);

  const parsedNames = useMemo(
    () =>
      namesText
        .split(/[\n,]/)
        .map((s) => s.replace(/\s+/g, ' ').trim())
        .filter(Boolean),
    [namesText],
  );

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (name.trim().length < 2) {
      setError('Give the group or event a name (at least 2 characters).');
      return;
    }
    if (parsedNames.length === 0) {
      setError('Add at least one other participant. Tip: add 3 friends so the group has 4 people.');
      return;
    }
    if (parsedNames.length > 30) {
      setError('A group can have up to 30 other participants.');
      return;
    }
    setBusy(true);
    try {
      const res = await api.createGroup({
        name: name.trim(),
        description: description.trim(),
        emoji,
        currency,
        members: parsedNames,
      });
      onCreated(res.group);
    } catch (err) {
      setError(err.message || 'Could not create the group.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New group or event"
      subtitle="You'll be added automatically as a participant."
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" form="create-group-form" className="btn btn-primary" disabled={busy}>
            {busy ? 'Creating…' : 'Create group'}
          </button>
        </>
      }
    >
      <form id="create-group-form" className="stack" onSubmit={handleSubmit} noValidate>
        <label className="field">
          <span>Group name</span>
          <input type="text" placeholder="e.g. Goa Trip 2025" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        </label>
        <label className="field">
          <span>Description (optional)</span>
          <input type="text" placeholder="e.g. 4 days in Goa with the gang" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={120} />
        </label>
        <div className="field">
          <span>Icon</span>
          <div className="emoji-grid">
            {EMOJI_CHOICES.map((e) => (
              <button key={e} type="button" className={`emoji-btn ${emoji === e ? 'on' : ''}`} onClick={() => setEmoji(e)} aria-label={`Choose ${e}`} aria-pressed={emoji === e}>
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
        <label className="field">
          <span>Other participants — one per line or comma-separated</span>
          <textarea
            rows={4}
            placeholder={'Rohan Kulkarni\nPriya Nair\nAarav Mehta\nSneha Patil'}
            value={namesText}
            onChange={(e) => setNamesText(e.target.value)}
          />
          <span className="form-hint">
            {parsedNames.length} participant{parsedNames.length === 1 ? '' : 's'} + you = {parsedNames.length + 1} people in total
          </span>
        </label>
        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}
      </form>
    </Modal>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    api
      .groups()
      .then((res) => {
        if (alive) setGroups(res.groups);
      })
      .catch((err) => {
        if (alive) setLoadError(err.message || 'Could not load your groups.');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const stats = useMemo(() => {
    let totalTracked = 0;
    let youAreOwed = 0;
    let youOwe = 0;
    for (const g of groups) {
      totalTracked += g.totalCents;
      if (g.yourBalanceCents > 0) youAreOwed += g.yourBalanceCents;
      if (g.yourBalanceCents < 0) youOwe += -g.yourBalanceCents;
    }
    return { totalTracked, youAreOwed, youOwe };
  }, [groups]);

  const displayCurrency = groups[0]?.currency || '₹';
  const firstName = (user.name || 'there').split(/\s+/)[0];

  function onCreated(group) {
    setCreateOpen(false);
    toast('Group created — add your first bill.');
    navigate(`/groups/${group.id}`);
  }

  return (
    <div className="page dashboard">
      <section className="page-head">
        <div>
          <p className="eyebrow">Dashboard</p>
          <h1>Hi {firstName} 👋</h1>
          <p className="muted">Track shared bills and settle up with the fewest possible transfers.</p>
        </div>
        <div className="page-head-actions">
          <button type="button" className="btn btn-primary" onClick={() => setCreateOpen(true)}>
            <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
              <path d="M10 4v12M4 10h12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            New group
          </button>
        </div>
      </section>

      <section className="stat-grid" aria-label="Summary">
        <div className="stat-card">
          <span className="stat-icon tone-indigo" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22">
              <path d="M4 18h16M7 14V9m4 5V6m4 8v-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none" />
            </svg>
          </span>
          <div>
            <span className="stat-label">Total tracked</span>
            <strong className="stat-value">{formatMoney(stats.totalTracked, displayCurrency)}</strong>
            <span className="stat-note">across {groups.length} group{groups.length === 1 ? '' : 's'}</span>
          </div>
        </div>
        <div className="stat-card">
          <span className="stat-icon tone-emerald" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22">
              <path d="M12 19V5M6 11l6-6 6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            </svg>
          </span>
          <div>
            <span className="stat-label">You get back</span>
            <strong className="stat-value positive">{formatMoney(stats.youAreOwed, displayCurrency)}</strong>
            <span className="stat-note">from groups where you paid more</span>
          </div>
        </div>
        <div className="stat-card">
          <span className="stat-icon tone-rose" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22">
              <path d="M12 5v14M6 13l6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            </svg>
          </span>
          <div>
            <span className="stat-label">You owe</span>
            <strong className="stat-value negative">{formatMoney(stats.youOwe, displayCurrency)}</strong>
            <span className="stat-note">across your active groups</span>
          </div>
        </div>
      </section>

      <section className="section-head">
        <h2>Your groups</h2>
        {!loading && groups.length > 0 && <span className="pill pill-muted">{groups.length} active</span>}
      </section>

      {loadError && (
        <div className="alert alert-error" role="alert">
          {loadError}
        </div>
      )}

      {loading ? (
        <div className="group-grid">
          {[0, 1, 2].map((i) => (
            <div key={i} className="group-card skeleton" />
          ))}
        </div>
      ) : groups.length === 0 && !loadError ? (
        <div className="empty-state">
          <div className="empty-ico" aria-hidden="true">
            🧾
          </div>
          <h3>No groups yet</h3>
          <p className="muted">Create a trip, dinner club or shared flat and add the people involved. You can itemize bills as soon as the group exists.</p>
          <button type="button" className="btn btn-primary" onClick={() => setCreateOpen(true)}>
            Create your first group
          </button>
        </div>
      ) : (
        <div className="group-grid">
          {groups.map((g) => (
            <GroupCard key={g.id} group={g} />
          ))}
        </div>
      )}

      <CreateGroupModal open={createOpen} onClose={() => setCreateOpen(false)} onCreated={onCreated} />
    </div>
  );
}
