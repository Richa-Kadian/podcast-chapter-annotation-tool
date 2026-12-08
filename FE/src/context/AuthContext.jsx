import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, API_BASE_URL, clearToken, getToken, setToken, setUnauthorizedHandler } from '../api/client';
import { clearAllLocalMediaFiles } from '../utils/localMediaStore';

const CURRENT_USER_KEY = 'momento_current_user';
const AuthContext = createContext(null);

function readCachedUser() {
  if (!getToken()) return null;
  try {
    return JSON.parse(sessionStorage.getItem(CURRENT_USER_KEY));
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => readCachedUser());
  const [checkingSession, setCheckingSession] = useState(() => Boolean(getToken()));

  const clearSession = useCallback(() => {
    clearToken();
    sessionStorage.removeItem(CURRENT_USER_KEY);
    setUser(null);
  }, []);

  const persistSession = useCallback((nextUser, token) => {
    if (token) setToken(token);
    sessionStorage.setItem(CURRENT_USER_KEY, JSON.stringify(nextUser));
    setUser(nextUser);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearSession();
    });
  }, [clearSession]);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setCheckingSession(false);
      return;
    }

    let cancelled = false;
    api.get('/auth/me')
      .then((data) => {
        if (!cancelled && data?.user) {
          persistSession(data.user);
        }
      })
      .catch(() => {
        if (!cancelled) clearSession();
      })
      .finally(() => {
        if (!cancelled) setCheckingSession(false);
      });

    return () => {
      cancelled = true;
    };
  }, [clearSession, persistSession]);

  const login = useCallback(async (email, password) => {
    const data = await api.post('/auth/login', { email, password });
    persistSession(data.user, data.token);
    return data.user;
  }, [persistSession]);

  const signup = useCallback(async (name, email, password) => {
    const data = await api.post('/auth/signup', { name, email, password });
    persistSession(data.user, data.token);
    return data.user;
  }, [persistSession]);

  const demoLogin = useCallback(async () => {
    const data = await api.post('/auth/demo');
    persistSession(data.user, data.token);
    return data.user;
  }, [persistSession]);

  const logout = useCallback(async () => {
    const token = getToken();
    clearSession();
    if (token) {
      fetch(`${API_BASE_URL}/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      }).catch(() => {});
    }
  }, [clearSession]);

  const resetAccountData = useCallback(async () => {
    await api.del('/lectures');
    await api.del('/progress');
    await clearAllLocalMediaFiles();
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        checkingSession,
        login,
        signup,
        demoLogin,
        logout,
        resetAccountData
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
