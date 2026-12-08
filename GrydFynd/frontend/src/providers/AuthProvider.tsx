'use client';

import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { UserSummary } from '@/types/auth';
import { setAccessToken } from '@/lib/api/client';
import { loginApi, registerApi, refreshApi, logoutApi } from '@/lib/api/auth';
import { getCurrentUserApi } from '@/lib/api/users';

interface AuthResult {
  success: boolean;
  user?: UserSummary;
  error?: string;
}

interface AuthContextType {
  user: UserSummary | null;
  accessToken: string | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<AuthResult>;
  register: (fullName: string, email: string, password: string) => Promise<AuthResult>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  refreshSession: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserSummary | null>(null);
  const [accessToken, setAccessTokenState] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const inflightRefreshRef = useRef<Promise<string | null> | null>(null);

  // Deduplicated session refresh using the existing HttpOnly refresh cookie
  const refreshSession = useCallback(async (): Promise<string | null> => {
    if (inflightRefreshRef.current) {
      return inflightRefreshRef.current;
    }

    const promise = (async () => {
      try {
        const res = await refreshApi();
        if (res.ok && res.data) {
          setAccessToken(res.data.accessToken);
          setAccessTokenState(res.data.accessToken);
          setUser(res.data.user);
          return res.data.accessToken;
        }
        setAccessToken(null);
        setAccessTokenState(null);
        setUser(null);
        return null;
      } catch {
        setAccessToken(null);
        setAccessTokenState(null);
        setUser(null);
        return null;
      } finally {
        inflightRefreshRef.current = null;
      }
    })();

    inflightRefreshRef.current = promise;
    return promise;
  }, []);

  // Silent refresh on mount to restore session from HttpOnly cookie
  useEffect(() => {
    let isMounted = true;

    async function initAuth() {
      try {
        const res = await refreshApi();
        if (isMounted) {
          if (res.ok && res.data) {
            setAccessToken(res.data.accessToken);
            setAccessTokenState(res.data.accessToken);
            setUser(res.data.user);
          } else {
            setAccessToken(null);
            setAccessTokenState(null);
            setUser(null);
          }
        }
      } catch {
        if (isMounted) {
          setAccessToken(null);
          setAccessTokenState(null);
          setUser(null);
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    initAuth();

    return () => {
      isMounted = false;
    };
  }, []);

  const login = useCallback(async (email: string, password: string): Promise<AuthResult> => {
    setIsLoading(true);
    try {
      const res = await loginApi({ email, password });
      if (res.ok && res.data) {
        setAccessToken(res.data.accessToken);
        setAccessTokenState(res.data.accessToken);
        setUser(res.data.user);
        return { success: true, user: res.data.user };
      } else {
        return { success: false, error: res.ok ? undefined : res.error };
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  const register = useCallback(async (fullName: string, email: string, password: string): Promise<AuthResult> => {
    setIsLoading(true);
    try {
      const res = await registerApi({ fullName, email, password });
      if (res.ok) {
        const loginRes = await loginApi({ email, password });
        if (loginRes.ok && loginRes.data) {
          setAccessToken(loginRes.data.accessToken);
          setAccessTokenState(loginRes.data.accessToken);
          setUser(loginRes.data.user);
          return { success: true, user: loginRes.data.user };
        }
        return { success: true };
      } else {
        return { success: false, error: res.error };
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  const logout = useCallback(async () => {
    setIsLoading(true);
    try {
      await logoutApi();
    } catch {
      // Continue client cleanup even if API fails
    } finally {
      setAccessToken(null);
      setAccessTokenState(null);
      setUser(null);
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem('gf_workspace');
      }
      setIsLoading(false);
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    try {
      const res = await getCurrentUserApi();
      if (res.ok && res.data) {
        setUser(res.data);
      }
    } catch {
      // Ignore
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        accessToken,
        isLoading,
        isAuthenticated: !!user,
        login,
        register,
        logout,
        refreshProfile,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuthContext(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuthContext must be used within an AuthProvider');
  }
  return context;
}
