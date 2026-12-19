import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../App.jsx';

const DEMO_EMAIL = 'demo@splitfair.app';
const DEMO_PASSWORD = 'demo1234';

export default function Login() {
  const { user, loading, setUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPw, setShowPw] = useState(false);

  useEffect(() => {
    if (!loading && user) navigate('/', { replace: true });
  }, [user, loading, navigate]);

  async function submit(e) {
    e.preventDefault();
    setError('');
    const cleanEmail = email.trim();
    if (mode === 'signup' && name.trim().length < 2) {
      setError('Please enter your name (at least 2 characters).');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    setBusy(true);
    try {
      const res = mode === 'login' ? await api.login(cleanEmail, password) : await api.signup(name.trim(), cleanEmail, password);
      setUser(res.user);
      const from = location.state?.from;
      navigate(from && from !== '/login' ? from : '/', { replace: true });
    } catch (err) {
      setError(err.message || 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  async function tryDemo() {
    setError('');
    setBusy(true);
    try {
      const res = await api.login(DEMO_EMAIL, DEMO_PASSWORD);
      setUser(res.user);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err.message || 'Could not open the demo account.');
    } finally {
      setBusy(false);
    }
  }

  function switchMode(next) {
    setMode(next);
    setError('');
  }

  return (
    <div className="auth-page">
      <aside className="auth-hero">
        <div className="brand brand-light">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 32 32" width="22" height="22">
              <path d="M6 21c4-1.5 5-11 10-11s5 9 10 7.5" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
              <circle cx="24.5" cy="16.5" r="2.4" fill="currentColor" opacity=".85" />
            </svg>
          </span>
          <span className="brand-name">SplitFair</span>
        </div>
        <div className="hero-copy">
          <span className="hero-kicker">Smart group expense splitter</span>
          <h1>Split by what each person actually consumed. Settle in the fewest transfers.</h1>
          <p>
            Shared pizza, one person's coffee, unequal plates — SplitFair charges every item only to the people who consumed it, down to the exact cent.
          </p>
        </div>
        <ul className="hero-points">
          <li>
            <span className="hero-ico" aria-hidden="true">🧾</span>
            <div>
              <strong>Itemized bills</strong>
              <span>Tick who consumed each item — individual, shared, or weighted amounts.</span>
            </div>
          </li>
          <li>
            <span className="hero-ico" aria-hidden="true">⚡</span>
            <div>
              <strong>Minimum settlements</strong>
              <span>Balances are matched to produce the fewest possible payments, never extra transfers.</span>
            </div>
          </li>
          <li>
            <span className="hero-ico" aria-hidden="true">💬</span>
            <div>
              <strong>WhatsApp-ready summary</strong>
              <span>Copy a clean settlement summary and share it with the group in one tap.</span>
            </div>
          </li>
        </ul>
        <div className="hero-preview" aria-hidden="true">
          <div className="hero-preview-card">
            <div className="hp-row">
              <span className="hp-avatar tone-rose">PN</span>
              <span className="hp-name">Priya → Rohan</span>
              <strong className="hp-amt">₹980.00</strong>
            </div>
            <div className="hp-row">
              <span className="hp-avatar tone-sky">SN</span>
              <span className="hp-name">Sneha → Rohan</span>
              <strong className="hp-amt">₹640.00</strong>
            </div>
            <div className="hp-foot">
              <span className="pill pill-success">5 people · 4 bills</span>
              <span className="pill pill-brand">Settled in 2 transfers</span>
            </div>
          </div>
        </div>
      </aside>

      <main className="auth-panel">
        <div className="auth-card">
          <div className="auth-card-head">
            <h2>{mode === 'login' ? 'Welcome back' : 'Create your SplitFair account'}</h2>
            <p>{mode === 'login' ? 'Sign in to see your groups and settle up.' : 'Create an account and start splitting in seconds.'}</p>
          </div>

          <div className="segmented" role="tablist" aria-label="Authentication mode">
            <button type="button" role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'on' : ''} onClick={() => switchMode('login')}>
              Sign in
            </button>
            <button type="button" role="tab" aria-selected={mode === 'signup'} className={mode === 'signup' ? 'on' : ''} onClick={() => switchMode('signup')}>
              Sign up
            </button>
          </div>

          <form className="auth-form" onSubmit={submit} noValidate>
            {mode === 'signup' && (
              <label className="field">
                <span>Full name</span>
                <input type="text" name="name" autoComplete="name" placeholder="e.g. Aisha Khan" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
              </label>
            )}
            <label className="field">
              <span>Email</span>
              <input type="email" name="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={160} />
            </label>
            <label className="field">
              <span>Password</span>
              <div className="pw-wrap">
                <input
                  type={showPw ? 'text' : 'password'}
                  name="password"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  placeholder={mode === 'signup' ? 'At least 6 characters' : 'Your password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  maxLength={120}
                />
                <button type="button" className="pw-toggle" onClick={() => setShowPw((v) => !v)} aria-label={showPw ? 'Hide password' : 'Show password'}>
                  {showPw ? 'Hide' : 'Show'}
                </button>
              </div>
            </label>

            {error && (
              <div className="alert alert-error" role="alert">
                {error}
              </div>
            )}

            <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy}>
              {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
            </button>
            {mode === 'signup' && <p className="form-hint">By creating an account you agree to use SplitFair fairly with your friends. 🙂</p>}
          </form>

          <div className="auth-divider">
            <span>or</span>
          </div>

          <button type="button" className="btn btn-demo btn-block" onClick={tryDemo} disabled={busy}>
            <span aria-hidden="true">✨</span> Explore with the demo account
          </button>
          <p className="demo-hint">
            Demo login: <code>demo@splitfair.app</code> · <code>demo1234</code>
          </p>
        </div>
      </main>
    </div>
  );
}
