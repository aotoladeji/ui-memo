import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '@/shared/api';
import { useDocumentTitle } from '@/shared/useDocumentTitle';
import { Lock } from 'lucide-react';
import { useAuth } from './authStore';
import { errorText } from '@/shared/api';

export default function PasswordChangePage() {
  useDocumentTitle('Change Password');
  const navigate = useNavigate();
  const mustChangePassword = useAuth((state) => state.mustChangePassword);
  const clearPasswordChangeFlag = useAuth((state) => state.clearPasswordChangeFlag);
  const [formData, setFormData] = useState({
    current_password: '',
    new_password: '',
    new_password_confirmation: '',
  });
  const [error, setError] = useState('');
  const [validationErrors, setValidationErrors] = useState<string[]>([]);

  const mutation = useMutation({
    mutationFn: async (data: typeof formData) => {
      return (await api.post('/auth/change-password', data)).data;
    },
    onSuccess: () => {
      clearPasswordChangeFlag();
      navigate('/');
    },
    onError: (error: unknown) => {
      setError(errorText(error));
    },
  });

  const validatePassword = (password: string): string[] => {
    const errors: string[] = [];
    if (password.length < 10) {
      errors.push('Password must be at least 10 characters long');
    }
    if (!/[A-Z]/.test(password)) {
      errors.push('Password must contain at least one uppercase letter');
    }
    if (!/[a-z]/.test(password)) {
      errors.push('Password must contain at least one lowercase letter');
    }
    if (!/[0-9]/.test(password)) {
      errors.push('Password must contain at least one number');
    }
    if (!/[^A-Za-z0-9]/.test(password)) {
      errors.push('Password must contain at least one special character');
    }
    return errors;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setValidationErrors([]);

    if (formData.new_password !== formData.new_password_confirmation) {
      setError('New passwords do not match');
      return;
    }

    const errors = validatePassword(formData.new_password);
    if (errors.length > 0) {
      setValidationErrors(errors);
      return;
    }

    mutation.mutate(formData);
  };

  return (
    <main className="grid min-h-full place-items-center p-4">
      <div className="w-full max-w-md">
        <form onSubmit={handleSubmit} className="card space-y-5 p-6">
          <div className="flex flex-col items-center">
            <div className="mb-4 inline-flex items-center justify-center w-20 h-20 rounded-full bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-lg">
              <Lock size={36} strokeWidth={2} />
            </div>
            <h1 className="text-2xl font-bold text-center text-ink">Change Your Password</h1>
            <p className="text-sm text-ink-soft text-center mt-2">
              {mustChangePassword ? 'For security, you must change your password before continuing.' : 'Enter your current password and choose a new one.'}
            </p>
          </div>

          {error && (
            <div className="rounded-lg bg-red-50 border-2 border-red-200 p-4 text-red-900">
              <p className="font-semibold flex items-center gap-2">
                <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd"/>
                </svg>
                {error}
              </p>
            </div>
          )}

          {validationErrors.length > 0 && (
            <div className="rounded-lg bg-amber-50 border-2 border-amber-200 p-4 text-amber-900">
              <p className="font-semibold mb-2">Password Requirements:</p>
              <ul className="space-y-1.5 text-sm">
                {validationErrors.map((err, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <svg className="w-4 h-4 mt-0.5 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
                      <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd"/>
                    </svg>
                    {err}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="space-y-4">
            <div>
              <label className="block text-sm font-bold text-ink mb-1.5">
                Current Password <span className="text-red-600">*</span>
              </label>
              <input
                type="password"
                required
                value={formData.current_password}
                onChange={(e) => setFormData({ ...formData, current_password: e.target.value })}
                className="field w-full px-3 py-2.5 border border-surface-line rounded-lg focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
                autoComplete="current-password"
                placeholder="Enter current password"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-ink mb-1.5">
                New Password <span className="text-red-600">*</span>
              </label>
              <input
                type="password"
                required
                minLength={10}
                value={formData.new_password}
                onChange={(e) => setFormData({ ...formData, new_password: e.target.value })}
                className="field w-full px-3 py-2.5 border border-surface-line rounded-lg focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
                autoComplete="new-password"
                placeholder="At least 10 characters"
              />
              <p className="text-xs text-ink-soft mt-1.5">
                Must include uppercase, lowercase, number, and special character
              </p>
            </div>

            <div>
              <label className="block text-sm font-bold text-ink mb-1.5">
                Confirm New Password <span className="text-red-600">*</span>
              </label>
              <input
                type="password"
                required
                minLength={10}
                value={formData.new_password_confirmation}
                onChange={(e) => setFormData({ ...formData, new_password_confirmation: e.target.value })}
                className="field w-full px-3 py-2.5 border border-surface-line rounded-lg focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
                autoComplete="new-password"
                placeholder="Re-enter new password"
              />
            </div>
          </div>

          <div className="pt-2">
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 bg-gradient-to-r from-brand-600 to-brand-700 text-white font-semibold rounded-lg shadow-md hover:shadow-lg hover:from-brand-700 hover:to-brand-800 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2 transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
              disabled={mutation.isPending}
            >
              {mutation.isPending ? (
                <>
                  <svg className="animate-spin h-5 w-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                  </svg>
                  Changing Password...
                </>
              ) : (
                <>
                  <Lock size={20} />
                  Change Password
                </>
              )}
            </button>
          </div>

          <div className="pt-2 text-center">
            {!mustChangePassword && <Link className="text-sm text-brand-700 underline" to="/inbox">Back to dashboard</Link>}
            <p className="text-xs text-ink-soft">
              🔒 Your password is encrypted and secure
            </p>
          </div>
        </form>
      </div>
    </main>
  );
}
