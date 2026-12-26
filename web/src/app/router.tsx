import { lazy } from 'react';
import { createBrowserRouter, createMemoryRouter, Navigate, RouteObject } from 'react-router-dom';
import Root from './Root';
import AppLayout from './layouts/AppLayout';
import { RequireAuth, RequireRole } from './guards';
import { useAuth } from '@/features/auth/authStore';
import { NotFound, RouteError } from './pages';
import LoginPage from '@/features/auth/LoginPage';
import PasswordChangePage from '@/features/auth/PasswordChangePage';
import ForgotPasswordPage from '@/features/auth/ForgotPasswordPage';
import ResetPasswordPage from '@/features/auth/ResetPasswordPage';

// Code-split: the heavy viewer (pdf.js + Fabric) loads only when a memo is opened.
const MemoListPage = lazy(() => import('@/features/inbox/MemoListPage'));
const ComposePage = lazy(() => import('@/features/memo-compose/ComposePage'));
const DraftingPage = lazy(() => import('@/features/drafting/DraftingPage'));
const DocumentsPage = lazy(() => import('@/features/documents/DocumentsPage'));
const MemoPage = lazy(() => import('@/features/memo-viewer/MemoPage'));
const OrgPage = lazy(() => import('@/features/admin/OrgPage'));
const PeoplePage = lazy(() => import('@/features/admin/PeoplePage'));
const TemplateEditorPage = lazy(() => import('@/features/admin/TemplateEditorPage'));
const PermissionManager = lazy(() => import('@/features/permissions/PermissionManager'));

/**
 *  /login
 *  /change-password
 *  /inbox  /sent  /drafts
 *  /memos/new          compose
 *  /memos/:id          viewer + editor
 *  /admin/org|people   SuperAdmin, Admin, organization logins (scoped)
 *  /admin/permissions  SuperAdmin
 */
/** Organization logins land on drafting; everyone else lands on the inbox. */
function HomeRedirect() {
  const role = useAuth((s) => s.me?.role);
  return <Navigate to={role === 'org_account' ? '/drafting' : '/inbox'} replace />;
}
export const routes: RouteObject[] = [
  {
    element: <Root />, errorElement: <RouteError />,
    children: [
      { path: '/login', element: <LoginPage /> },
      { path: '/forgot-password', element: <ForgotPasswordPage /> },
      { path: '/reset-password', element: <ResetPasswordPage /> },
      { path: '/change-password', element: <RequireAuth />, children: [{ index: true, element: <PasswordChangePage /> }] },
      {
        element: <RequireAuth />,
        children: [{
          element: <AppLayout />,
          children: [
            { index: true, element: <HomeRedirect /> },
            { path: 'inbox', element: <MemoListPage box="inbox" /> },
            { path: 'sent', element: <MemoListPage box="sent" /> },
            { path: 'drafts', element: <MemoListPage box="drafts" /> },
            { path: 'memos/new', element: <ComposePage /> },
            { path: 'memos/:id', element: <MemoPage /> },
            { path: 'documents', element: <DocumentsPage /> },
            {
              path: 'drafting',
              element: <RequireRole roles={['super_admin', 'admin', 'unit_head', 'principal_officer', 'org_account', 'staff']} />,
              children: [{ index: true, element: <DraftingPage /> }],
            },
            {
              path: 'admin', element: <RequireRole roles={['super_admin', 'admin', 'org_account']} />,
              children: [
                { index: true, element: <Navigate to="org" replace /> },
                { path: 'org', element: <OrgPage /> },
                {
                  path: 'template/:scopeType/:scopeId',
                  element: <RequireRole roles={['super_admin', 'admin', 'org_account']}><TemplateEditorPage /></RequireRole>,
                },
                {
                  path: 'template/:departmentId',
                  element: <RequireRole roles={['super_admin', 'admin', 'org_account']}><TemplateEditorPage /></RequireRole>,
                },
                { path: 'permissions', element: <RequireRole roles={['super_admin']} />, children: [{ index: true, element: <PermissionManager /> }] },
              ],
            },
            {
              path: 'admin/people',
              element: <RequireRole roles={['super_admin', 'admin', 'org_account']} />,
              children: [{ index: true, element: <PeoplePage /> }],
            },
            { path: '*', element: <NotFound /> },
          ],
        }],
      },
      { path: '*', element: <NotFound /> },
    ],
  },
];

export const createAppRouter = () =>
  createBrowserRouter(routes, {
    basename: import.meta.env.BASE_URL.replace(/\/$/, ''),
  });

export const createTestRouter = (path: string) =>
  createMemoryRouter(routes, { initialEntries: [path] });
