import { FormEvent, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, errorText } from '@/shared/api';
import { useDocumentTitle } from '@/shared/useDocumentTitle';

export default function ResetPasswordPage() {
  useDocumentTitle('Reset password');
  const [params] = useSearchParams();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const token = params.get('token') ?? '';
  const email = params.get('email') ?? '';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      const { data } = await api.post<{ message: string }>('/auth/reset-password', { email, token, password, password_confirmation: confirmation });
      setMessage(data.message);
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };

  return <main className="grid min-h-full place-items-center p-4">
    <div className="card w-full max-w-sm space-y-4 p-6">
      <h1 className="text-2xl font-bold">Reset password</h1>
      {!token || !email ? <p role="alert">This reset link is invalid. Request a new link.</p> : message ? <p role="status">{message}</p> :
        <form onSubmit={submit} className="space-y-4">
          <p className="text-sm text-ink-soft">Use at least 10 characters, including uppercase, lowercase, a number and a special character.</p>
          <label className="block text-sm font-bold">New password
            <input className="field mt-1" type="password" autoComplete="new-password" minLength={10} required value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <label className="block text-sm font-bold">Confirm password
            <input className="field mt-1" type="password" autoComplete="new-password" minLength={10} required value={confirmation} onChange={(e) => setConfirmation(e.target.value)} />
          </label>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <button className="btn btn-primary w-full" disabled={busy}>{busy ? 'Resetting…' : 'Reset password'}</button>
        </form>}
      <p className="text-center text-sm"><Link className="text-brand-700 underline" to={message ? '/login' : '/forgot-password'}>{message ? 'Sign in' : 'Request a new link'}</Link></p>
    </div>
  </main>;
}
