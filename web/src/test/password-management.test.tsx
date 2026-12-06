import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/shared/api';
import ForgotPasswordPage from '@/features/auth/ForgotPasswordPage';
import PasswordChangePage from '@/features/auth/PasswordChangePage';
import ResetPasswordPage from '@/features/auth/ResetPasswordPage';
import { useAuth } from '@/features/auth/authStore';
import { dispatch } from '@/mock/handlers';

afterEach(() => {
  vi.restoreAllMocks();
  useAuth.setState({ me: null, mustChangePassword: false, ready: false });
});

describe('password management', () => {
  it('accepts email and staff number regardless of case, but not a differently cased password', () => {
    for (const identifier of ['ST001@UI.EDU.NG', 'st001', 'St001']) {
      const response = dispatch('post', '/auth/login', {}, { email: identifier, password: 'ChangeMe#2026' }, null);
      expect(response).toMatchObject({ status: 200, data: { user: { staff_no: 'ST001' } } });
    }
    expect(() => dispatch('post', '/auth/login', {}, { email: 'st001', password: 'changeme#2026' }, null))
      .toThrow('Email or password is incorrect.');
  });

  it('submits a recovery request and displays its response', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: { message: 'Check your email.' } });
    render(<MemoryRouter><ForgotPasswordPage /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'user@example.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    await screen.findByText('Check your email.');
    expect(post).toHaveBeenCalledWith('/auth/forgot-password', { email: 'user@example.test' });
  });

  it('clears the forced-change flag after a successful change', async () => {
    useAuth.setState({ mustChangePassword: true });
    vi.spyOn(api, 'post').mockResolvedValue({ data: {} });
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/change-password']}>
      <Routes><Route path="/change-password" element={<PasswordChangePage />} /><Route path="/" element={<p>Dashboard</p>} /></Routes>
    </MemoryRouter></QueryClientProvider>);
    fireEvent.change(screen.getByPlaceholderText('Enter current password'), { target: { value: 'OldPassword1!' } });
    fireEvent.change(screen.getByPlaceholderText('At least 10 characters'), { target: { value: 'NewPassword1!' } });
    fireEvent.change(screen.getByPlaceholderText('Re-enter new password'), { target: { value: 'NewPassword1!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Change Password' }));
    await waitFor(() => expect(useAuth.getState().mustChangePassword).toBe(false));
    expect(await screen.findByText('Dashboard')).toBeTruthy();
  });

  it('submits the token and email from the recovery link', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: { message: 'Password reset successfully.' } });
    render(<MemoryRouter initialEntries={['/reset-password?token=abc123&email=user%40example.test']}>
      <ResetPasswordPage />
    </MemoryRouter>);
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'NewPassword1!' } });
    fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'NewPassword1!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));
    await screen.findByText('Password reset successfully.');
    expect(post).toHaveBeenCalledWith('/auth/reset-password', {
      email: 'user@example.test', token: 'abc123', password: 'NewPassword1!', password_confirmation: 'NewPassword1!',
    });
  });
});
