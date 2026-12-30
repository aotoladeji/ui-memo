import { FormEvent, useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './authStore';
import { errorText } from '@/shared/api';
import { useDocumentTitle } from '@/shared/useDocumentTitle';

const LOGO_SRC = `${import.meta.env.BASE_URL}ui_logo.png`;
export default function LoginPage() {
  useDocumentTitle('Sign in');
  const nav = useNavigate(); const loc = useLocation();
  const from = (loc.state as { from?: string } | null)?.from ?? '';
  const { me, mustChangePassword, login } = useAuth();
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  
  useEffect(() => {
    if (me && mustChangePassword) {
      nav('/change-password', { replace: true });
    }
  }, [me, mustChangePassword, nav]);
  
  const landing = from || (me?.role === 'org_account' ? '/drafting' : '/inbox');
  if (me && !mustChangePassword) return <Navigate to={landing} replace />;

  const go = async (e: string, p: string) => {
    setBusy(true); setErr('');
    try { 
      await login(e, p);
      // Navigation is handled by useEffect above if password change is needed
      if (!useAuth.getState().mustChangePassword) {
        // Organization logins land on drafting, their main workspace.
        const target = from || (useAuth.getState().me?.role === 'org_account' ? '/drafting' : '/inbox');
        nav(target, { replace: true });
      }
    } catch (x) { setErr(errorText(x)); } finally { setBusy(false); }
  };
  const submit = (e: FormEvent) => { e.preventDefault(); void go(email, password); };

  return (
    <main className="grid min-h-full place-items-center p-4">
      <div className="w-full max-w-sm">
        <form onSubmit={submit} className="card space-y-4 p-6">
          <div className="flex flex-col items-center">
            <img src={LOGO_SRC} alt="University of Ibadan" className="mb-4 h-24 w-auto" />
            <h1 className="text-2xl font-bold text-center">University of Ibadan Memos</h1>
            <p className="text-sm text-ink-soft text-center">Sign in with your email or staff number.</p>
          </div>
          <label className="block text-sm font-bold">Email or Staff Number
            <input className="field mt-1" type="text" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="email@ui.edu.ng or PF12345" required />
          </label>
          <label className="block text-sm font-bold">Password
            <input className="field mt-1" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </label>
          {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
          <button className="btn btn-primary w-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
          <p className="text-center text-sm"><Link className="text-brand-700 underline" to="/forgot-password">Forgot password?</Link></p>
        </form>
      </div>
    </main>
  );
}
