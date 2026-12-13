import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Building2, Upload, X, ChevronLeft, ChevronRight, Settings, KeyRound } from "lucide-react";
import { api, errorText } from "@/shared/api";
import { useDocumentTitle } from "@/shared/useDocumentTitle";
import { useAuth } from "@/features/auth/authStore";
import { Dialog } from "@/shared/ui";
import { Link } from "react-router-dom";
import type { Me } from "@/shared/types";

interface LoginAccount {
  id: number;
  name: string;
  staff_no: string;
  email: string;
  is_active: boolean;
}
interface OrgNode {
  id: number;
  name: string;
  account?: LoginAccount | null;
}
interface Unit extends OrgNode {
  code: string;
  head_user_id?: number | null;
}
interface Member {
  id: number;
  name: string;
  unit_id: number | null;
  role?: string;
  is_active?: boolean;
}
interface Dept extends OrgNode {
  code: string;
  units: Unit[];
  has_logo?: boolean;
}
interface Fac extends OrgNode {
  code: string;
  departments: Dept[];
}
type OrgScopeType = "faculty" | "department" | "unit";

/**
 * Template rights: SuperAdmin anywhere, Admins in their branch,
 * org accounts only for their own scope node.
 */
function canEditTemplate(me: Me | null, scopeType: OrgScopeType, scopeId: number) {
  if (!me) return false;
  if (me.role === "super_admin" || me.role === "admin") return true;
  if (me.role !== "org_account") return false;
  // Org account can only edit their own scope level
  return me.account_scope_type === scopeType && Number(me.account_scope_id) === scopeId;
}
interface LoginTarget {
  scopeType: OrgScopeType;
  scopeId: number;
  name: string;
  account?: LoginAccount | null;
}

export default function OrgPage() {
  useDocumentTitle("Faculty/Unit Management");
  const me = useAuth((s) => s.me);
  const isSuperAdmin = me?.role === "super_admin";
  const canManageLogins = isSuperAdmin || me?.role === "admin";
  const [showLogins, setShowLogins] = useState(false);
  const [showAddDept, setShowAddDept] = useState(false);
  const [searchFaculty, setSearchFaculty] = useState("");
  const [searchDepartment, setSearchDepartment] = useState("");
  const [searchUnit, setSearchUnit] = useState("");
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(10);

  const queryClient = useQueryClient();

  const { data: rawData } = useQuery({
    queryKey: ["org"],
    queryFn: async () => (await api.get<Fac[]>("/admin/org")).data,
  });

  const { data: members = [], error: membersError } = useQuery({
    queryKey: ["admin-org-members"],
    queryFn: async () => {
      const { data } = await api.get<{ data: Member[] }>("/admin/users");
      return data.data ?? [];
    },
  });

  const assignHead = useMutation({
    mutationFn: async ({ unitId, headUserId }: { unitId: number; headUserId: number | null }) =>
      api.patch(`/admin/units/${unitId}`, { head_user_id: headUserId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["org"] });
      queryClient.invalidateQueries({ queryKey: ["admin-org-members"] });
      queryClient.invalidateQueries({ queryKey: ["admin-people"] });
    },
    onError: (e) => alert(errorText(e)),
  });

  // Client-side filtering
  const filteredData = useMemo(() => {
    if (!rawData) return [];

    return rawData
      .filter((f) =>
        f.name.toLowerCase().includes(searchFaculty.toLowerCase())
      )
      .map((f) => ({
        ...f,
        departments: f.departments
          .filter((d) =>
            d.name.toLowerCase().includes(searchDepartment.toLowerCase())
          )
          .map((d) => ({
            ...d,
            units: d.units.filter((u) =>
              u.name.toLowerCase().includes(searchUnit.toLowerCase())
            ),
          })),
      }))
      .filter((f) => f.departments.length > 0);
  }, [rawData, searchFaculty, searchDepartment, searchUnit]);

  // Pagination
  const totalPages = Math.ceil(filteredData.length / perPage);
  const paginatedData = useMemo(() => {
    const start = (page - 1) * perPage;
    return filteredData.slice(start, start + perPage);
  }, [filteredData, page, perPage]);

  // Reset to page 1 when filters change
  const handleFilterChange = (
    setter: (val: string) => void,
    value: string
  ) => {
    setter(value);
    setPage(1);
  };

  return (
    <div className="mx-auto max-w-3xl p-4 sm:p-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Faculty/Unit Management</h1>
          <p className="text-sm text-ink-soft">
            Institution → Faculties → Departments → Units.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {canManageLogins && (
            <button
              className="btn btn-ghost flex items-center gap-2 whitespace-nowrap"
              onClick={() => setShowLogins(true)}
            >
              <KeyRound size={16} /> Manage logins
            </button>
          )}
          {isSuperAdmin && (
            <button
              className="btn btn-primary flex items-center gap-2 whitespace-nowrap"
              onClick={() => setShowAddDept(true)}
            >
              <Building2 size={16} /> Add Department
            </button>
          )}
        </div>
      </div>

      {/* Search Filters */}
      <div className="mb-4 space-y-2">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <input
            className="field"
            placeholder="Search faculties..."
            value={searchFaculty}
            onChange={(e) => handleFilterChange(setSearchFaculty, e.target.value)}
            aria-label="Search faculties"
          />
          <input
            className="field"
            placeholder="Search departments..."
            value={searchDepartment}
            onChange={(e) => handleFilterChange(setSearchDepartment, e.target.value)}
            aria-label="Search departments"
          />
          <input
            className="field"
            placeholder="Search units..."
            value={searchUnit}
            onChange={(e) => handleFilterChange(setSearchUnit, e.target.value)}
            aria-label="Search units"
          />
        </div>
      </div>

      {/* Results count and pagination controls */}
      <div className="mb-3 flex items-center justify-between text-sm">
        <div className="text-ink-soft">
          Showing {filteredData.length === 0 ? 0 : (page - 1) * perPage + 1}–
          {Math.min(page * perPage, filteredData.length)} of{" "}
          {filteredData.length} faculties
        </div>
        <div className="flex items-center gap-2">
          <label className="text-ink-soft">Items per page:</label>
          <select
            className="field px-2 py-1 text-sm"
            value={perPage}
            onChange={(e) => {
              setPerPage(Number(e.target.value));
              setPage(1);
            }}
          >
            <option value={10}>10</option>
            <option value={20}>20</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
          </select>
        </div>
      </div>

      {/* Faculty List - one template button per card at faculty level */}
      <ul className="space-y-3">
        {paginatedData.map((f) => (
          <li key={f.id} className="card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold">
                {f.name}{" "}
                <span className="font-normal text-ink-soft">({f.code})</span>
              </h2>
              {/* Show template button ONLY at faculty level if user can edit it */}
              {canEditTemplate(me, "faculty", f.id) && (
                <Link
                  to={`/admin/template/faculty/${f.id}`}
                  className="btn btn-ghost flex items-center gap-1 text-xs whitespace-nowrap"
                >
                  <Settings size={14} /> Template
                </Link>
              )}
            </div>
            <ul className="mt-2 space-y-2 border-l-2 border-brand-200 pl-4">
              {f.departments.map((d) => (
                <li key={d.id}>
                  <div className="flex items-start justify-between">
                    <div className="flex-1">
                      <p className="font-bold">
                        {d.name}
                        {d.has_logo && (
                          <span className="ml-2 text-xs text-green-600">
                            ● Has logo
                          </span>
                        )}
                      </p>
                      <ul className="mt-2 space-y-2">
                        {d.units.map((u) => {
                          const unitMembers = members.filter(
                            (m) => m.unit_id === u.id && m.is_active !== false && (m.role === "staff" || m.role === "unit_head")
                          );
                          const currentHeadIncluded = u.head_user_id
                            ? unitMembers.some((m) => m.id === u.head_user_id)
                            : true;
                          return (
                            <li
                              key={u.id}
                              className="rounded-lg border border-surface-line bg-surface px-3 py-2 text-sm"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-semibold">{u.name}</span>
                                <label className="flex items-center gap-2 text-xs font-bold text-ink-soft">
                                  Unit head
                                  <select
                                    className="field px-2 py-1 text-sm"
                                    aria-label={`Unit head for ${u.name}`}
                                    value={u.head_user_id ?? ""}
                                    disabled={assignHead.isPending}
                                    onChange={(e) => assignHead.mutate({
                                      unitId: u.id,
                                      headUserId: e.target.value ? Number(e.target.value) : null,
                                    })}
                                  >
                                    <option value="">No unit head</option>
                                    {!currentHeadIncluded && u.head_user_id && (
                                      <option value={u.head_user_id}>Current unit head</option>
                                    )}
                                    {unitMembers.map((m) => (
                                      <option key={m.id} value={m.id}>
                                        {m.name}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                      {membersError && (
                        <p className="mt-2 text-xs text-red-700">
                          Could not load unit members: {errorText(membersError)}
                        </p>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>

      {filteredData.length === 0 && (
        <div className="card p-8 text-center text-ink-soft">
          No faculties found matching your search criteria.
        </div>
      )}

      {/* Pagination Controls */}
      {totalPages > 1 && (
        <div className="mt-4 flex items-center justify-center gap-4">
          <button
            className="btn btn-ghost flex items-center gap-1"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page === 1}
          >
            <ChevronLeft size={16} /> Previous
          </button>
          <span className="text-sm text-ink-soft">
            Page {page} of {totalPages}
          </span>
          <button
            className="btn btn-ghost flex items-center gap-1"
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={page === totalPages}
          >
            Next <ChevronRight size={16} />
          </button>
        </div>
      )}

      {showAddDept && (
        <AddDepartmentDialog
          faculties={rawData || []}
          onClose={() => setShowAddDept(false)}
        />
      )}

      {showLogins && rawData && (
        <ManageLoginsDialog
          faculties={rawData}
          isSuperAdmin={isSuperAdmin}
          onClose={() => setShowLogins(false)}
        />
      )}
    </div>
  );
}

function OrgLogin({
  scopeType,
  name,
  account,
  canManage,
  onCreate,
  onReset,
}: {
  scopeType: OrgScopeType;
  name: string;
  account?: LoginAccount | null;
  canManage: boolean;
  onCreate: () => void;
  onReset: () => void;
}) {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["org"] });
  const deactivate = useMutation({
    mutationFn: async (accountId: number) => api.delete(`/admin/org-accounts/${accountId}`),
    onSuccess: refresh,
    onError: (e) => alert(errorText(e)),
  });
  const reactivate = useMutation({
    mutationFn: async (accountId: number) =>
      api.patch(`/admin/org-accounts/${accountId}`, { is_active: true }),
    onSuccess: refresh,
    onError: (e) => alert(errorText(e)),
  });

  if (!account) {
    return (
      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-soft">
        <span>No {scopeType} login.</span>
        {canManage && (
          <button className="btn btn-ghost px-2 py-1 text-xs" onClick={onCreate}>
            Create login
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-soft">
      <span>
        Login: <b>{account.staff_no}</b> · {account.email}
      </span>
      <span className={account.is_active ? "text-green-700" : "text-red-700"}>
        {account.is_active ? "Active" : "Inactive"}
      </span>
      {canManage && (
        <>
          <button className="btn btn-ghost px-2 py-1 text-xs" onClick={onReset}>
            Reset password
          </button>
          {account.is_active ? (
            <button
              className="btn btn-ghost px-2 py-1 text-xs text-red-700"
              disabled={deactivate.isPending}
              onClick={() => {
                if (confirm(`Deactivate the login for ${name}? Its memos and documents are kept.`)) {
                  deactivate.mutate(account.id);
                }
              }}
            >
              Deactivate
            </button>
          ) : (
            <button
              className="btn btn-ghost px-2 py-1 text-xs"
              disabled={reactivate.isPending}
              onClick={() => reactivate.mutate(account.id)}
            >
              Reactivate
            </button>
          )}
        </>
      )}
    </div>
  );
}

function OrgLoginDialog({
  target,
  mode,
  onClose,
}: {
  target: LoginTarget;
  mode: "create" | "reset";
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [staffNo, setStaffNo] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");

  const save = useMutation({
    mutationFn: async () => {
      if (mode === "create") {
        await api.post("/admin/org-accounts", {
          scope_type: target.scopeType,
          scope_id: target.scopeId,
          ...(staffNo ? { staff_no: staffNo } : {}),
          ...(email ? { email } : {}),
          password,
        });
      } else {
        await api.patch(`/admin/org-accounts/${target.account?.id}`, { password });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["org"] });
      onClose();
    },
    onError: (e) => setErr(errorText(e)),
  });

  return (
    <Dialog
      open
      onClose={onClose}
      title={mode === "create" ? `Create login for ${target.name}` : `Reset login password for ${target.name}`}
    >
      <div className="space-y-4">
        <p className="text-sm text-ink-soft">
          {target.scopeType === "unit"
            ? `This login belongs to the unit, not its current head, so memos and documents it creates stay with ${target.name} when the head changes.`
            : `This login belongs to the ${target.scopeType}, not to any one person, so memos and documents it creates stay with ${target.name} when staff change.`}
        </p>

        {mode === "create" && (
          <>
            <label className="block text-sm font-bold">
              Staff number <span className="font-normal text-ink-soft">(optional)</span>
              <input className="field mt-1" value={staffNo} onChange={(e) => setStaffNo(e.target.value)} placeholder="e.g. REG-LOGIN" />
            </label>
            <label className="block text-sm font-bold">
              Email <span className="font-normal text-ink-soft">(optional)</span>
              <input className="field mt-1" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="unit@ui.edu.ng" />
            </label>
            <p className="text-xs text-ink-soft">Leave these blank to generate a unique staff number and email automatically.</p>
          </>
        )}

        <label className="block text-sm font-bold">
          {mode === "create" ? "Initial password" : "New password"}
          <input
            className="field mt-1"
            type="password"
            minLength={10}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 10 characters"
          />
        </label>
        <p className="text-xs text-ink-soft">The account changes this password at its next sign-in.</p>

        {err && <p role="alert" className="text-sm text-red-700">{err}</p>}

        <div className="flex justify-end gap-2">
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button
            className="btn btn-primary"
            disabled={save.isPending || password.length < 10}
            onClick={() => save.mutate()}
          >
            {save.isPending ? "Saving..." : mode === "create" ? "Create login" : "Reset password"}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

type LoginRow = {
  scopeType: OrgScopeType;
  node: OrgNode;
  path: string;
  canManage: boolean;
};

function ManageLoginsDialog({
  faculties,
  isSuperAdmin,
  onClose,
}: {
  faculties: Fac[];
  isSuperAdmin: boolean;
  onClose: () => void;
}) {
  const [target, setTarget] = useState<LoginTarget | null>(null);
  const [mode, setMode] = useState<"create" | "reset">("create");
  const [q, setQ] = useState("");

  const openLogin = (scopeType: OrgScopeType, node: OrgNode, nextMode: "create" | "reset") => {
    setTarget({ scopeType, scopeId: node.id, name: node.name, account: node.account });
    setMode(nextMode);
  };

  // While creating or resetting, show only the form; closing it returns to the list.
  if (target) {
    return <OrgLoginDialog target={target} mode={mode} onClose={() => setTarget(null)} />;
  }

  const rows: LoginRow[] = [];
  for (const f of faculties) {
    if (isSuperAdmin) {
      rows.push({ scopeType: "faculty", node: f, path: "Faculty", canManage: true });
    }
    for (const d of f.departments) {
      rows.push({ scopeType: "department", node: d, path: f.name, canManage: true });
      for (const u of d.units) {
        rows.push({ scopeType: "unit", node: u, path: `${f.name} / ${d.name}`, canManage: true });
      }
    }
  }

  const needle = q.trim().toLowerCase();
  const filtered = needle
    ? rows.filter((row) => `${row.node.name} ${row.path}`.toLowerCase().includes(needle))
    : rows;

  return (
    <Dialog open onClose={onClose} title="Organization logins" wide>
      <div className="space-y-4">
        <p className="text-sm text-ink-soft">
          A faculty, department, or unit can own a persistent login. The memos and
          documents it creates stay with the organization when staff or unit heads change.
        </p>

        <input
          className="field"
          placeholder="Search faculties, departments, units..."
          aria-label="Search organizations for login management"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />

        <div className="max-h-[55vh] divide-y divide-surface-line overflow-y-auto rounded-lg border border-surface-line">
          {filtered.map((row) => (
            <div key={`${row.scopeType}-${row.node.id}`} className="px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold">{row.node.name}</span>
                <span className="rounded bg-surface-soft px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-ink-soft">
                  {row.scopeType}
                </span>
              </div>
              <p className="text-xs text-ink-soft">{row.path}</p>
              <OrgLogin
                scopeType={row.scopeType}
                name={row.node.name}
                account={row.node.account}
                canManage={row.canManage}
                onCreate={() => openLogin(row.scopeType, row.node, "create")}
                onReset={() => openLogin(row.scopeType, row.node, "reset")}
              />
            </div>
          ))}
          {filtered.length === 0 && (
            <p className="p-6 text-center text-sm text-ink-soft">
              No organizations match your search.
            </p>
          )}
        </div>

        <div className="flex justify-end">
          <button className="btn btn-ghost" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </Dialog>
  );
}

function UploadLogoButton({
  deptId,
  hasLogo,
}: {
  deptId: number;
  hasLogo?: boolean;
}) {
  const queryClient = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [err, setErr] = useState("");

  const upload = useMutation({
    mutationFn: async (file: File) => {
      const fd = new FormData();
      fd.append("logo", file);
      await api.post(`/admin/departments/${deptId}/logo`, fd);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["org"] });
      setFile(null);
      setErr("");
    },
    onError: (e) => setErr(errorText(e)),
  });

  return (
    <div className="flex items-center gap-2">
      <input
        type="file"
        accept="image/*"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            if (f.size > 1024 * 1024) {
              setErr("File must be under 1 MB");
              return;
            }
            setFile(f);
            setErr("");
          }
        }}
        className="hidden"
        id={`logo-${deptId}`}
      />
      <label
        htmlFor={`logo-${deptId}`}
        className="btn btn-ghost flex cursor-pointer items-center gap-1 text-xs"
      >
        <Upload size={14} /> {hasLogo ? "Change Logo" : "Upload Logo"}
      </label>
      {file && (
        <>
          <span className="text-xs text-ink-soft">{file.name}</span>
          <button
            className="btn btn-primary px-2 text-xs"
            onClick={() => upload.mutate(file)}
            disabled={upload.isPending}
          >
            {upload.isPending ? "Uploading..." : "Save"}
          </button>
          <button
            className="btn btn-ghost px-2 text-xs"
            onClick={() => setFile(null)}
          >
            <X size={14} />
          </button>
        </>
      )}
      {err && <p className="text-xs text-red-700">{err}</p>}
    </div>
  );
}

function AddDepartmentDialog({
  faculties,
  onClose,
}: {
  faculties: Fac[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [facultyId, setFacultyId] = useState(faculties[0]?.id || 0);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [logo, setLogo] = useState<File | null>(null);
  const [err, setErr] = useState("");

  const create = useMutation({
    mutationFn: async () => {
      const fd = new FormData();
      fd.append("faculty_id", String(facultyId));
      fd.append("name", name);
      fd.append("code", code);
      if (logo) fd.append("logo", logo);
      await api.post("/admin/departments", fd);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["org"] });
      onClose();
    },
    onError: (e) => setErr(errorText(e)),
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50"
      onClick={onClose}
    >
      <div
        className="card w-full max-w-md bg-white p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="mb-4 text-lg font-bold">Add Department</h2>

        <div className="space-y-4">
          <label className="block text-sm font-bold">
            Faculty/Unit
            <select
              className="field mt-1"
              value={facultyId}
              onChange={(e) => setFacultyId(Number(e.target.value))}
            >
              {faculties.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-sm font-bold">
            Department Name
            <input
              className="field mt-1"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Computer Science"
              required
            />
          </label>

          <label className="block text-sm font-bold">
            Department Code
            <input
              className="field mt-1"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="e.g. CSC"
              maxLength={10}
              required
            />
          </label>

          <label className="block text-sm font-bold">
            Department Logo{" "}
            <span className="font-normal text-ink-soft">
              (optional, max 1 MB)
            </span>
            <input
              type="file"
              accept="image/*"
              className="field mt-1"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  if (f.size > 1024 * 1024) {
                    setErr("Logo must be under 1 MB");
                    setLogo(null);
                    return;
                  }
                  setLogo(f);
                  setErr("");
                }
              }}
            />
            {logo && (
              <p className="mt-1 text-xs text-green-600">
                ✓ {logo.name} selected
              </p>
            )}
          </label>

          {err && (
            <p role="alert" className="text-sm text-red-700">
              {err}
            </p>
          )}
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <button className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            onClick={() => create.mutate()}
            disabled={create.isPending || !name || !code}
          >
            {create.isPending ? "Creating..." : "Create Department"}
          </button>
        </div>
      </div>
    </div>
  );
}
