import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api } from '@/shared/api';
import { useDocumentTitle } from '@/shared/useDocumentTitle';
import { Lock } from 'lucide-react';

export default function PasswordChangePage() {
  useDocumentTitle('Change Password');
  const navigate = useNavigate();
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
      // Password changed successfully, navigate to dashboard
      navigate('/');
    },
    onError: (error: any) => {
      const message = error.response?.data?.message || 'Failed to change password';
      setError(message);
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
    <div className="min-h-screen bg-gradient-to-br from-brand-50 to-surface flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="card">
          <div className="mb-6 text-center">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-brand-100 text-brand-700 mb-4">
              <Lock size={32} />
            </div>
            <h1 className="text-2xl font-bold mb-2">Change Your Password</h1>
            <p className="text-ink-soft">
              You must change your password before continuing. Please choose a strong password.
            </p>
          </div>

          {error && (
            <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded text-red-900 text-sm">
              {error}
            </div>
          )}

          {validationErrors.length > 0 && (
            <div className="mb-4 p-3 bg-yellow-50 border border-yellow-200 rounded text-yellow-900 text-sm">
              <p className="font-semibold mb-1">Password requirements:</p>
              <ul className="list-disc list-inside space-y-1">
                {validationErrors.map((err, idx) => (
                  <li key={idx}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-semibold mb-1">Current Password</label>
              <input
                type="password"
                required
                value={formData.current_password}
                onChange={(e) => setFormData({ ...formData, current_password: e.target.value })}
                className="field w-full"
                autoComplete="current-password"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold mb-1">New Password</label>
              <input
                type="password"
                required
                minLength={10}
                value={formData.new_password}
                onChange={(e) => setFormData({ ...formData, new_password: e.target.value })}
                className="field w-full"
                autoComplete="new-password"
              />
              <p className="text-xs text-ink-soft mt-1">
                Minimum 10 characters with uppercase, lowercase, number, and special character
              </p>
            </div>

            <div>
              <label className="block text-sm font-semibold mb-1">Confirm New Password</label>
              <input
                type="password"
                required
                minLength={10}
                value={formData.new_password_confirmation}
                onChange={(e) => setFormData({ ...formData, new_password_confirmation: e.target.value })}
                className="field w-full"
                autoComplete="new-password"
              />
            </div>

            <button
              type="submit"
              className="btn-primary w-full"
              disabled={mutation.isPending}
            >
              {mutation.isPending ? 'Changing Password...' : 'Change Password'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
