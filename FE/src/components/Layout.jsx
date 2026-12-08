import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { ChevronDown, User as UserIcon, LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export default function Layout({ children }) {
  const { user, logout, resetAccountData } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const userMenuRef = useRef(null);

  useEffect(() => {
    function onDocClick(e) {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target)) {
        setUserMenuOpen(false);
      }
    }
    function onKey(e) {
      if (e.key === 'Escape') setUserMenuOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  async function handleSignOut() {
    setUserMenuOpen(false);
    await logout();
    showToast('Signed out successfully.');
    navigate('/login');
  }

  async function handleResetData() {
    if (!user) {
      showToast('Sign in first — your saved library is stored with your account.', { err: true });
      return;
    }
    if (!window.confirm('Delete all saved lectures, notes, quiz attempts, and study progress from your account?')) {
      return;
    }
    setResetting(true);
    try {
      await resetAccountData();
      showToast('Your account library and study progress have been reset.');
      window.dispatchEvent(new CustomEvent('momento:account-reset'));
    } catch (err) {
      showToast(err.message || 'Could not reset account data.', { err: true });
    } finally {
      setResetting(false);
    }
  }

  return (
    <>
      <div className="bg-aura" aria-hidden="true">
        <div className="aura-light aura-1" />
        <div className="aura-light aura-2" />
      </div>

      <a href="#main" className="skip-link">
        Skip to content
      </a>

      <header className="site">
        <div className="wrap nav">
          <Link to="/" className="brand" onClick={() => setMenuOpen(false)}>
            <span className="brand-mark" /> momento
          </Link>

          <button
            type="button"
            className="hamburger"
            aria-label="Toggle navigation menu"
            aria-expanded={menuOpen}
            aria-controls="navLinks"
            onClick={() => setMenuOpen((prev) => !prev)}
          >
            <span />
            <span />
            <span />
          </button>

          <nav id="navLinks" className={`links ${menuOpen ? 'open' : ''}`} aria-label="Primary">
            <NavLink to="/how" onClick={() => setMenuOpen(false)}>
              How it works
            </NavLink>
            <NavLink to="/app" onClick={() => setMenuOpen(false)}>
              Open the tool
            </NavLink>
            <NavLink to="/compare" onClick={() => setMenuOpen(false)}>
              Why Momento
            </NavLink>
          </nav>

          <div className="nav-right">
            {user ? (
              <div className="nav-user-wrap" ref={userMenuRef}>
                <button
                  type="button"
                  className="nav-user-trigger"
                  aria-haspopup="menu"
                  aria-expanded={userMenuOpen}
                  onClick={() => setUserMenuOpen((o) => !o)}
                >
                  <div className="nav-avatar" aria-hidden="true">
                    {(user.name || 'U').charAt(0).toUpperCase()}
                  </div>
                  <span className="nav-username">{user.name || 'Learner'}</span>
                  <ChevronDown size={14} color="var(--mist)" />
                </button>

                {userMenuOpen && (
                  <div className="nav-user-dropdown" role="menu">
                    <Link
                      to="/profile"
                      role="menuitem"
                      className="nav-user-dropdown-item"
                      onClick={() => {
                        setUserMenuOpen(false);
                        setMenuOpen(false);
                      }}
                    >
                      <UserIcon size={14} /> Profile &amp; Journey
                    </Link>
                    <button
                      type="button"
                      role="menuitem"
                      className="nav-user-dropdown-item danger"
                      onClick={handleSignOut}
                    >
                      <LogOut size={14} /> Sign Out
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <>
                <Link to="/login" className="btn btn-ghost btn-sm nav-cta-hide-mobile">
                  Sign In
                </Link>
                <Link to="/app" className="btn btn-amber btn-sm">
                  Try it now
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main id="main">{children}</main>

      <footer className="site">
        <div className="wrap">
          <div className="foot-grid">
            <div>
              <div className="foot-brand">
                <span className="brand-mark" /> momento
              </div>
              <p className="foot-blurb">
                A study companion that turns any lecture recording or link into a synced, searchable, testable
                session — built around one idea: every wrong answer should lead straight back to the moment that explains it.
              </p>
            </div>

            <div className="foot-col">
              <h5>Product</h5>
              <nav className="foot-col-links" aria-label="Footer">
                <Link to="/">Home</Link>
                <Link to="/how">How it works</Link>
                <Link to="/app">Open the tool</Link>
                <Link to="/compare">Why Momento</Link>
              </nav>
            </div>

            <div className="foot-col">
              <h5>Built with</h5>
              <div className="foot-badges">
                <span className="foot-badge">React + Vite + Router</span>
                <span className="foot-badge">Node.js + Express + MongoDB</span>
                <span className="foot-badge">Google Gemini GenAI SDK</span>
                <span className="foot-badge">Web Audio Compression</span>
              </div>
            </div>
          </div>

          <div className="foot-bottom">
            <span>© {new Date().getFullYear()} Momento. Built for active recall.</span>
            <button
              type="button"
              className="foot-reset"
              disabled={resetting}
              onClick={handleResetData}
            >
              {resetting ? 'Resetting…' : 'Reset account data'}
            </button>
          </div>
        </div>
      </footer>
    </>
  );
}
