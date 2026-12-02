import type { Session } from '@supabase/supabase-js';
import { createContext, useContext } from 'react';

export type AuthState =
  | { status: 'loading' }
  | { status: 'signedOut' }
  | { status: 'signedIn'; session: Session; userId: string };

export const AuthContext = createContext<AuthState>({ status: 'loading' });

export const useAuth = () => useContext(AuthContext);

/** For screens that only render when signed in. */
export function useUserId(): string {
  const auth = useAuth();
  if (auth.status !== 'signedIn') throw new Error('useUserId used outside a signed-in route');
  return auth.userId;
}
