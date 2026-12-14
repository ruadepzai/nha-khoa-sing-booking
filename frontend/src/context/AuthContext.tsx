import React, { createContext, useContext, useEffect, useState } from 'react';
import { api } from '../api/client';

export type RoleCode =
  | 'ADMIN'
  | 'CHAIN_MANAGER'
  | 'BRANCH_MANAGER'
  | 'DOCTOR'
  | 'RECEPTIONIST'
  | 'PATIENT';

export interface UserSession {
  userId: string;
  email: string;
  phone: string;
  fullName: string;
  roleCode: RoleCode;
  roleName: string;
  branchId: string | null;
  branchName: string | null;
  doctorId: string | null;
  patientId: string | null;
}

interface AuthContextValue {
  user: UserSession | null;
  loading: boolean;
  login: (identifier: string, password: string) => Promise<UserSession>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserSession | null>(() => {
    const raw = localStorage.getItem('nks_user');
    try {
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(true);

  const refreshProfile = async () => {
    const token = localStorage.getItem('nks_access_token');
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const res = await api.get<UserSession>('/auth/me');
      setUser(res.data);
      localStorage.setItem('nks_user', JSON.stringify(res.data));
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshProfile();
  }, []);

  const login = async (identifier: string, password: string) => {
    const res = await api.post('/auth/login', { identifier, password });
    const { accessToken, refreshToken, user: u } = res.data;
    localStorage.setItem('nks_access_token', accessToken);
    localStorage.setItem('nks_refresh_token', refreshToken);
    localStorage.setItem('nks_user', JSON.stringify(u));
    setUser(u);
    return u as UserSession;
  };

  const logout = async () => {
    try {
      const refreshToken = localStorage.getItem('nks_refresh_token');
      await api.post('/auth/logout', { refreshToken });
    } catch {
      // ignore
    } finally {
      localStorage.removeItem('nks_access_token');
      localStorage.removeItem('nks_refresh_token');
      localStorage.removeItem('nks_user');
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, refreshProfile }}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
