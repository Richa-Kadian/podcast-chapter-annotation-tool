import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, Zap } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SPECIAL_CHAR_RE = /[!@#$%^&*(),.?":{}|<>]/;

async function checkLegacyImport(email, showToast) {
  try {
    const users = JSON.parse(localStorage.getItem('momento_users_v1') || '[]');
    const ids = Array.isArray(users)
      ? users.filter((u) => u && typeof u.email === 'string' && u.email.toLowerCase() === email.toLowerCase()).map((u) => u.id)
      : [];

    for (const localUserId of ids) {
      const doneKey = `momento_migrated_v1__${localUserId}`;
      if (localStorage.getItem(doneKey)) continue;

      const library = JSON.parse(localStorage.getItem(`momento_library_v1__${localUserId}`) || '[]');
      const streak = JSON.parse(localStorage.getItem(`momento_streak_v1__${localUserId}`) || 'null');
      const hasStreak = streak && streak.best > 0;
      if ((!Array.isArray(library) || library.length === 0) && !hasStreak) continue;

      const count = Array.isArray(library) ? library.length : 0;
      if (!window.confirm(`Found ${count} legacy session(s) saved in this browser. Import into your account?`)) {
        continue;
      }

      const lectures = (Array.isArray(library) ? library : []).map((session) => ({
        ...session,
        legacyId: session.id,
        notes: JSON.parse(localStorage.getItem(`momento_notes_${session.id}`) || '[]'),
        flashcards: JSON.parse(localStorage.getItem(`momento_fc_states_${session.id}`) || 'null')
      }));

      const result = await api.post('/migration/local-storage', { lectures, streak });
      if (result.failed.length === 0) localStorage.setItem(doneKey, new Date().toISOString());
      showToast(`Imported ${result.imported} legacy session(s).`);
    }
  } catch {
    // Ignore malformed legacy storage
  }
}

export default function LoginPage() {
  const { user, login, signup, demoLogin } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = location.state?.from || '/app';

  const [mode, setMode] = useState('login'); // 'login' | 'signup'

  // Login form
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginErr, setLoginErr] = useState({ email: '', password: '', form: '' });
  const [loginBusy, setLoginBusy] = useState(false);

  // Signup form
  const [signupName, setSignupName] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [signupConfirm, setSignupConfirm] = useState('');
  const [signupAttempted, setSignupAttempted] = useState(false);
  const [signupErr, setSignupErr] = useState('');
  const [signupBusy, setSignupBusy] = useState(false);

  const [demoBusy, setDemoBusy] = useState(false);

  useEffect(() => {
    if (user) {
      navigate(redirectTo, { replace: true });
    }
  }, [user, navigate, redirectTo]);

  const emailValid = EMAIL_RE.test(signupEmail.trim());
  const pwdValid =
    signupPassword.length >= 8 && /\d/.test(signupPassword) && SPECIAL_CHAR_RE.test(signupPassword);
  const matchValid = signupPassword.length > 0 && signupPassword === signupConfirm;
  const nameValid = signupName.trim().length >= 2 && signupName.trim().length <= 60;

  async function handleLoginSubmit(e) {
    e.preventDefault();
    const cleanEmail = loginEmail.trim().toLowerCase();
    const errs = { email: '', password: '', form: '' };

    if (!cleanEmail) errs.email = 'Email address is required.';
    else if (!EMAIL_RE.test(cleanEmail)) errs.email = 'Please enter a valid email address.';
    if (!loginPassword) errs.password = 'Password is required.';

    if (errs.email || errs.password) {
      setLoginErr(errs);
      return;
    }

    setLoginErr({ email: '', password: '', form: '' });
    setLoginBusy(true);

    try {
      const signedIn = await login(cleanEmail, loginPassword);
      showToast(`Welcome back, ${signedIn.name}!`);
      await checkLegacyImport(cleanEmail, showToast);
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setLoginErr({ email: '', password: '', form: err.message || 'Invalid email or password.' });
      showToast(err.message || 'Sign in failed.', { err: true });
    } finally {
      setLoginBusy(false);
    }
  }

  async function handleSignupSubmit(e) {
    e.preventDefault();
    setSignupAttempted(true);
    setSignupErr('');

    if (!nameValid || !emailValid || !pwdValid || !matchValid) {
      setSignupErr('Please fix the highlighted requirements below.');
      return;
    }

    setSignupBusy(true);
    try {
      const cleanEmail = signupEmail.trim().toLowerCase();
      const created = await signup(signupName.trim(), cleanEmail, signupPassword);
      showToast(`Account created! Welcome, ${created.name}.`);
      await checkLegacyImport(cleanEmail, showToast);
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setSignupErr(err.message || 'Could not create account.');
      showToast(err.message || 'Signup failed.', { err: true });
    } finally {
      setSignupBusy(false);
    }
  }

  async function handleDemoLogin() {
    setDemoBusy(true);
    try {
      const demoUser = await demoLogin();
      showToast(`Signed in as ${demoUser.name}.`);
      navigate(redirectTo, { replace: true });
    } catch (err) {
      showToast(
        err.status === 404
          ? 'Demo access is disabled on this server. Please create an account.'
          : err.message || 'Demo login failed.',
        { err: true }
      );
    } finally {
      setDemoBusy(false);
    }
  }

  return (
    <div className="wrap auth-wrapper">
      <div className="auth-card">
        {mode === 'login' ? (
          <div>
            <div className="page-head" style={{ padding: 0, marginBottom: 24, textAlign: 'center' }}>
              <div className="eyebrow" style={{ justifyContent: 'center', marginBottom: 10 }}>
                Welcome back
              </div>
              <h2 style={{ fontSize: 26, margin: '0 0 6px' }}>Sign in to Momento</h2>
              <p style={{ fontSize: 13.5 }}>Access your AI study library, notes, flashcards, and streaks</p>
            </div>

            <form onSubmit={handleLoginSubmit} noValidate>
              <div className="field-row" style={{ marginTop: 0 }}>
                <label className="field-label" htmlFor="loginEmail">Email Address</label>
                <input
                  id="loginEmail"
                  type="email"
                  className={`field ${loginErr.email ? 'invalid' : ''}`}
                  placeholder="you@example.com"
                  autoComplete="email"
                  value={loginEmail}
                  onChange={(e) => {
                    setLoginEmail(e.target.value);
                    if (loginErr.email || loginErr.form) setLoginErr({ email: '', password: '', form: '' });
                  }}
                />
                {loginErr.email && (
                  <div className="err-text" role="alert">
                    <AlertCircle size={14} /> <span>{loginErr.email}</span>
                  </div>
                )}
              </div>

              <div className="field-row">
                <label className="field-label" htmlFor="loginPassword">Password</label>
                <input
                  id="loginPassword"
                  type="password"
                  className={`field ${loginErr.password ? 'invalid' : ''}`}
                  placeholder="••••••••"
                  autoComplete="current-password"
                  value={loginPassword}
                  onChange={(e) => {
                    setLoginPassword(e.target.value);
                    if (loginErr.password || loginErr.form) setLoginErr({ email: '', password: '', form: '' });
                  }}
                />
                {loginErr.password && (
                  <div className="err-text" role="alert">
                    <AlertCircle size={14} /> <span>{loginErr.password}</span>
                  </div>
                )}
              </div>

              {loginErr.form && (
                <div className="err-text" role="alert" style={{ marginTop: 12 }}>
                  <AlertCircle size={14} /> <span>{loginErr.form}</span>
                </div>
              )}

              <div style={{ marginTop: 24 }}>
                <button type="submit" className="btn btn-amber" style={{ width: '100%' }} disabled={loginBusy}>
                  {loginBusy ? 'Signing in…' : 'Sign In'}
                </button>
              </div>
            </form>

            <div className="demo-auth-box">
              <p>Evaluating the project? Skip registration:</p>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ width: '100%' }}
                disabled={demoBusy}
                onClick={handleDemoLogin}
              >
                <Zap size={14} /> {demoBusy ? 'Signing in…' : '1-Click Evaluation Demo Access'}
              </button>
            </div>

            <div className="auth-footer">
              Don't have an account?{' '}
              <button
                type="button"
                className="auth-toggle-link"
                onClick={() => {
                  setMode('signup');
                  setLoginErr({ email: '', password: '', form: '' });
                }}
              >
                Create Account
              </button>
            </div>
          </div>
        ) : (
          <div>
            <div className="page-head" style={{ padding: 0, marginBottom: 24, textAlign: 'center' }}>
              <div className="eyebrow" style={{ justifyContent: 'center', marginBottom: 10 }}>
                Start studying smarter
              </div>
              <h2 style={{ fontSize: 26, margin: '0 0 6px' }}>Create your account</h2>
              <p style={{ fontSize: 13.5 }}>Save your lectures, notes, quizzes, and streaks in MongoDB</p>
            </div>

            <form onSubmit={handleSignupSubmit} noValidate>
              <div className="field-row" style={{ marginTop: 0 }}>
                <label className="field-label" htmlFor="signupName">Full Name</label>
                <input
                  id="signupName"
                  type="text"
                  className={`field ${signupAttempted && !nameValid ? 'invalid' : ''}`}
                  placeholder="Aditi Sharma"
                  autoComplete="name"
                  value={signupName}
                  onChange={(e) => setSignupName(e.target.value)}
                />
                {signupAttempted && !nameValid && (
                  <div className="err-text" role="alert">
                    <AlertCircle size={14} /> <span>Name must be 2 to 60 characters.</span>
                  </div>
                )}
              </div>

              <div className="field-row">
                <label className="field-label" htmlFor="signupEmail">Email Address</label>
                <input
                  id="signupEmail"
                  type="email"
                  className={`field ${signupAttempted && !emailValid ? 'invalid' : ''}`}
                  placeholder="you@example.com"
                  autoComplete="email"
                  value={signupEmail}
                  onChange={(e) => setSignupEmail(e.target.value)}
                />
              </div>

              <div className="field-row">
                <label className="field-label" htmlFor="signupPassword">Password</label>
                <input
                  id="signupPassword"
                  type="password"
                  className={`field ${signupAttempted && !pwdValid ? 'invalid' : ''}`}
                  placeholder="••••••••"
                  autoComplete="new-password"
                  value={signupPassword}
                  onChange={(e) => setSignupPassword(e.target.value)}
                />
              </div>

              <div className="field-row">
                <label className="field-label" htmlFor="signupConfirmPassword">Confirm Password</label>
                <input
                  id="signupConfirmPassword"
                  type="password"
                  className={`field ${signupAttempted && !matchValid ? 'invalid' : ''}`}
                  placeholder="••••••••"
                  autoComplete="new-password"
                  value={signupConfirm}
                  onChange={(e) => setSignupConfirm(e.target.value)}
                />
              </div>

              <div className="auth-check-wrap">
                <div className="valid-checklist" aria-live="polite">
                  <div className={`vc-item ${emailValid ? 'valid' : signupAttempted ? 'invalid' : ''}`}>
                    <span className="vc-dot" /> Valid email address format
                  </div>
                  <div className={`vc-item ${pwdValid ? 'valid' : signupAttempted ? 'invalid' : ''}`}>
                    <span className="vc-dot" /> Password: 8+ chars, digit &amp; symbol
                  </div>
                  <div className={`vc-item ${matchValid ? 'valid' : signupAttempted ? 'invalid' : ''}`}>
                    <span className="vc-dot" /> Passwords match
                  </div>
                </div>
              </div>

              {signupErr && (
                <div className="err-text" role="alert" style={{ marginTop: 12 }}>
                  <AlertCircle size={14} /> <span>{signupErr}</span>
                </div>
              )}

              <div style={{ marginTop: 24 }}>
                <button type="submit" className="btn btn-amber" style={{ width: '100%' }} disabled={signupBusy}>
                  {signupBusy ? 'Creating account…' : 'Create Account'}
                </button>
              </div>
            </form>

            <div className="auth-footer">
              Already have an account?{' '}
              <button
                type="button"
                className="auth-toggle-link"
                onClick={() => {
                  setMode('login');
                  setSignupErr('');
                }}
              >
                Sign In
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
