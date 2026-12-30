import { Suspense, useEffect, useState } from "react";
import {
  Link,
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
} from "react-router-dom";
import {
  Building2,
  FilePlus2,
  FileText,
  Inbox,
  LogOut,
  Lock,
  Menu,
  Send,
  ShieldCheck,
  Users,
} from "lucide-react";
import { useAuth } from "@/features/auth/authStore";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/shared/api";

const link = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-bold ${isActive ? "bg-brand-600 text-white" : "hover:bg-brand-50"}`;
const LOGO_SRC = `${import.meta.env.BASE_URL}ui_logo.png`;

interface DraftingNavRequest { drafter: { id: number } | null; status?: string }

export default function AppLayout() {
  const { me, logout } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [loc.pathname]);
  const isSuperAdmin = me?.role === "super_admin";
  const isAdmin = isSuperAdmin || me?.role === "admin";
  const isOrgAccount = me?.role === "org_account";
  const canManageOrg = isAdmin || isOrgAccount;
  const canManagePeople = canManageOrg;
  const canPrepareOnBehalf = isSuperAdmin || me?.role === "unit_head" || me?.role === "principal_officer" || me?.role === "org_account";
  const accountLabel = me?.display_title || me?.title || me?.role || "";
  const { data: draftingRequests = [] } = useQuery({
    queryKey: ['drafting-requests'],
    queryFn: async () => (await api.get<DraftingNavRequest[]>('/drafting-requests')).data,
    enabled: !!me,
  });
  const hasAssignedDrafting = draftingRequests.some((request) => request.drafter?.id === me?.id);
  const canViewDrafting = canPrepareOnBehalf || hasAssignedDrafting;
  const { data: unread, isError: unreadError } = useQuery({
    queryKey: ['inbox-unread-count', me?.id],
    queryFn: async () => (await api.get<{ count: number }>('/memos/unread-count')).data.count,
    enabled: !!me,
    refetchInterval: 15000,
  });
  const badge = unread ? <span className="ml-auto rounded-full bg-red-600 px-2 py-0.5 text-xs text-white" aria-label={`${unread} unread memos`}>{unread}</span> : null;

  return (
    <div className="flex h-full flex-col md:flex-row">
      <header className="flex items-center justify-between border-b border-surface-line bg-white px-4 py-2 md:hidden">
        <Link to="/inbox" className="flex items-center gap-2">
          <img src={LOGO_SRC} alt="UI" className="h-8 w-auto" />
          <span className="text-lg font-bold text-brand-700">
            University Memo
          </span>
        </Link>
        <button
          className="btn btn-ghost px-2"
          aria-label="Menu"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          <Menu size={18} />
          {badge}
        </button>
      </header>
      <nav
        aria-label="Main"
        className={`${open ? "flex" : "hidden"} w-full shrink-0 flex-col border-r border-surface-line bg-white p-3 md:flex md:w-56`}
      >
        <Link
          to="/inbox"
          className="mb-4 hidden flex-col items-center px-3 py-2 md:flex"
        >
          <img
            src={LOGO_SRC}
            alt="University of Ibadan"
            className="mb-2 h-16 w-auto"
          />
          <span className="text-lg font-bold text-brand-700">
            University Memo
          </span>
        </Link>
        <NavLink to="/inbox" className={link}>
          <Inbox size={16} /> Inbox {badge}
        </NavLink>
        {unreadError && <p role="status" className="px-3 text-xs text-red-700">Unread count unavailable.</p>}
        <NavLink to="/sent" className={link}>
          <Send size={16} /> Sent
        </NavLink>
        <NavLink to="/drafts" className={link}>
          <FileText size={16} /> Drafts
        </NavLink>
        <NavLink to="/documents" className={link}>
          <FileText size={16} /> Documents
        </NavLink>
        <NavLink to="/memos/new" className={link}>
          <FilePlus2 size={16} /> New memo
        </NavLink>
        {canViewDrafting && (
          <NavLink to="/drafting" className={link}>
            <FileText size={16} /> Drafting
          </NavLink>
        )}
        {canManagePeople && (
          <p className="mb-1 mt-4 px-3 text-xs font-bold text-ink-soft">
            Administration
          </p>
        )}
        {canManageOrg && (
          <NavLink to="/admin/org" className={link}>
            <Building2 size={16} /> Faculty/Unit
          </NavLink>
        )}
        {canManagePeople && (
          <NavLink to="/admin/people" className={link}>
            <Users size={16} /> People
          </NavLink>
        )}
        {isSuperAdmin && (
          <NavLink to="/admin/permissions" className={link}>
            <ShieldCheck size={16} /> Permissions
          </NavLink>
        )}
        <div className="mt-auto border-t border-surface-line pt-3 text-sm">
          <p className="font-bold">{me?.name}</p>
          <p className="mb-2 text-ink-soft">{accountLabel}</p>
          <NavLink to="/change-password" className={link}>
            <Lock size={16} /> Change password
          </NavLink>
          <button
            className="btn btn-ghost w-full"
            onClick={async () => {
              await logout();
              nav("/login", { replace: true });
            }}
          >
            <LogOut size={14} /> Sign out
          </button>
        </div>
      </nav>
      <main className="min-h-0 min-w-0 flex-1 overflow-auto">
        <Suspense
          fallback={
            <p className="p-8 text-ink-soft" role="status">
              Loading…
            </p>
          }
        >
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}
