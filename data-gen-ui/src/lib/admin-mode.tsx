'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';

interface AdminModeContextValue {
  isAdmin: boolean;
  authLoading: boolean;
  login: (key: string) => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;
}

const AdminModeContext = createContext<AdminModeContextValue>({
  isAdmin: false,
  authLoading: true,
  login: async () => ({ ok: false }),
  logout: async () => {},
});

export function AdminModeProvider({ children }: { children: React.ReactNode }) {
  const [isAdmin, setIsAdmin] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch('/api/admin/session', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { authenticated: false }))
      .then((data: { authenticated?: boolean }) => {
        if (active) {
          setIsAdmin(Boolean(data.authenticated));
          setAuthLoading(false);
        }
      })
      .catch(() => {
        if (active) {
          setIsAdmin(false);
          setAuthLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (key: string) => {
    try {
      const res = await fetch('/api/admin/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key }),
      });
      const data = (await res.json()) as { authenticated?: boolean; error?: string };
      if (!res.ok || !data.authenticated) {
        setIsAdmin(false);
        return { ok: false, error: data.error || 'Invalid admin key' };
      }
      setIsAdmin(true);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Unable to verify admin key' };
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await fetch('/api/admin/session', { method: 'DELETE' });
    } finally {
      setIsAdmin(false);
    }
  }, []);

  return (
    <AdminModeContext.Provider value={{ isAdmin, authLoading, login, logout }}>
      {children}
    </AdminModeContext.Provider>
  );
}

export function useAdminMode() {
  return useContext(AdminModeContext);
}
