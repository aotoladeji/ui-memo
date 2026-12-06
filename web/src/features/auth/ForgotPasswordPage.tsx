import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorText } from '@/shared/api';
import { useDocumentTitle } from '@/shared/useDocumentTitle';

export default function ForgotPasswordPage() {
  useDocumentTitle('Forgot password');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setError(''); setMessage('');
    try {
      const { data } = await api.post<{ message: string }>('/auth/forgot-password', { email });
      setMessage(data.message);
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };

  return <main className="grid min-h-full place-items-center p-4">
    <form onSubmit={submit} className="card w-full max-w-sm space-y-4 p-6">
      <h1 className="text-2xl font-bold">Forgot password?</h1>
      <p className="text-sm text-ink-soft">Enter your account email to receive a reset link.</p>
      <label className="block text-sm font-bold">Email
        <input className="field mt-1" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {message && <p role="status" className="text-sm">{message}</p>}
      <button className="btn btn-primary w-full" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
      <p className="text-center text-sm"><Link className="text-brand-700 underline" to="/login">Back to sign in</Link></p>
    </form>
  </main>;
}
