import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api } from './api.js';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import GroupDetail from './pages/GroupDetail.jsx';
import { ToastProvider, useToast } from './components/Toast.jsx';
import { Avatar } from './components/Avatar.jsx';

const AuthContext = createContext(null);
export function useAuth() {
  return useContext(AuthContext);
}

function AppFrame({ children }) {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  async function handleSignOut() {
    setBusy(true);
    try {
      await signOut();
      navigate('/login', { replace: true });
    } catch (err) {
      toast(err.message || 'Could not sign out', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <Link to="/" className="brand" aria-label="SplitFair home">
            <span className="brand-mark" aria-hidden="true">
              <svg viewBox="0 0 32 32" width="22" height="22">
                <path d="M6 21c4-1.5 5-11 10-11s5 9 10 7.5" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
                <circle cx="24.5" cy="16.5" r="2.4" fill="currentColor" opacity=".85" />
              </svg>
            </span>
            <span className="brand-name">SplitFair</span>
          </Link>
          <nav className="top-nav" aria-label="Main">
            <Link to="/" className="nav-link">
              Dashboard
            </Link>
          </nav>
          <div className="top-user">
            <Avatar name={user.name} tone="brand" size="sm" />
            <div className="top-user-text">
              <strong>{user.name}</strong>
              <span>{user.email}</span>
            </div>
            <button className="btn btn-ghost btn-sm" onClick={handleSignOut} disabled={busy}>
              Sign out
            </button>
          </div>
        </div>
      </header>
      <main className="container">{children}</main>
      <footer className="app-foot">
        <span>SplitFair · exact-cent splits · minimum-transfer settlements</span>
      </footer>
    </div>
  );
}

function Protected({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) {
    return (
      <div className="app-loading">
        <div className="spinner" aria-hidden="true" />
        <p>Loading SplitFair…</p>
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  return <AppFrame>{children}</AppFrame>;
}

function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    api
      .me()
      .then((res) => {
        if (alive) setUser(res.user);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const signOut = useCallback(async () => {
    await api.logout();
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, loading, setUser, signOut }), [user, loading, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route
            path="/"
            element={
              <Protected>
                <Dashboard />
              </Protected>
            }
          />
          <Route
            path="/groups/:id"
            element={
              <Protected>
                <GroupDetail />
              </Protected>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </ToastProvider>
  );
}
