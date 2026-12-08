import React, { createContext, useCallback, useContext, useRef, useState } from 'react';

const ToastContext = createContext(null);

export function ToastProvider({ children }) {
  const [toastState, setToastState] = useState(null);
  const timerRef = useRef(null);

  const showToast = useCallback((message, { err = false, ms = 3400 } = {}) => {
    setToastState({ message, err, id: Date.now() });
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setToastState(null), ms);
  }, []);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      {toastState && (
        <div
          key={toastState.id}
          role="status"
          aria-live="polite"
          className={`toast ${toastState.err ? 'err' : ''}`}
        >
          {toastState.message}
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
