import { createContext, useContext } from 'react';
import type { AuthUser } from './api';

export interface AuthState {
  user: AuthUser;
  authEnabled: boolean;
  logout: () => Promise<void>;
}

export const AuthContext = createContext<AuthState | null>(null);

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside the authenticated root layout.');
  return ctx;
}
