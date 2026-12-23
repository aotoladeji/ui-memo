import { create } from 'zustand';
import { api, UNAUTHORIZED_EVENT } from '@/shared/api';
import type { Me } from '@/shared/types';

interface AuthState {
  me: Me | null; ready: boolean; mustChangePassword: boolean;
  login: (email: string, password: string) => Promise<void>;
  load: () => Promise<void>;
  logout: () => Promise<void>;
  clearPasswordChangeFlag: () => void;
}

export const useAuth = create<AuthState>((set) => ({
  me: null, ready: false, mustChangePassword: false,
  login: async (email, password) => {
    const { data } = await api.post('/auth/login', { email, password });
    localStorage.setItem('ui_memo_token', data.token);
    set({ me: data.user, ready: true, mustChangePassword: data.must_change_password || false });
  },

load: async () => {
  const token = localStorage.getItem('ui_memo_token');

  if (!token) {
    return set({ ready: true });
  }

  try {
    const { data } = await api.get<Me>('/auth/me');

    // Ignore an old response if another login has happened.
    if (localStorage.getItem('ui_memo_token') !== token) {
      return set({ ready: true });
    }

    set({
      me: data,
      ready: true,
      mustChangePassword: data.must_change_password ?? false,
    });
  } catch {
    // Do not overwrite a newer successful login.
    if (localStorage.getItem('ui_memo_token') === token) {
      set({ me: null, ready: true });
    } else {
      set({ ready: true });
    }
  }
},

  logout: async () => {
    try { await api.post('/auth/logout'); } catch { /* token may already be invalid */ }
    localStorage.removeItem('ui_memo_token');
    set({ me: null, mustChangePassword: false });
  },
  clearPasswordChangeFlag: () => set({ mustChangePassword: false }),
}));

if (typeof window !== 'undefined') window.addEventListener(UNAUTHORIZED_EVENT, () => useAuth.setState({ me: null }));
