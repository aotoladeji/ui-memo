import { useState, useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/shared/api';
import { useDocumentTitle } from '@/shared/useDocumentTitle';
import { Dialog } from '@/shared/ui';
import { Upload, UserPlus, Pencil, Trash2, ChevronLeft, ChevronRight } from 'lucide-react';

interface Row { id: number; name: string; staff_no: string; email: string; role: string; position: string | null; designation?: string | null; is_active: boolean; is_executive: boolean; can_send_global_broadcast: boolean; unit_id: number; unit?: { id: number; name: string } }
interface PreviewRow { row: number; data: { staff_no: string; name: string; email: string; faculty: string; department: string; designation: string; category: string } }
interface ImportResult { success: boolean; preview?: PreviewRow[]; total?: number; preview_count?: number; file_path?: string; message?: string; imported?: number; failed?: number; errors?: any[]; mapping?: { faculties_created: string[]; departments_created: string[]; units_created: string[] } }
interface ImportProgress { processed: number; total: number; imported: number; failed: number }
interface ImportBatch extends ImportProgress { success: boolean; done: boolean; errors?: any[]; mapping?: ImportResult['mapping']; message?: string }
interface ResumeInfo extends ImportProgress { resumable: boolean; file_path: string }

const IMPORT_FILE_KEY = 'ui_memo_pending_import';
const BATCH_SIZE = 25;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface PaginatedResponse { data: Row[]; current_page: number; last_page: number; per_page: number; total: number; from: number; to: number }
interface OrgFaculty { departments: { units: { id: number; name: string }[] }[] }

const ROLE: Record<string, string> = { super_admin: 'SuperAdmin', admin: 'Admin', unit_head: 'Unit Head', principal_officer: 'Principal Officer', staff: 'Staff' };
const POSITION: Record<string, string> = { HOD: 'Head of Department', Dean: 'Dean', VC: 'Vice-Chancellor', DVC: 'Deputy VC', Registrar: 'Registrar', Bursar: 'Bursar', Director: 'Director' };

const fetchUnits = async () => {
  const { data } = await api.get<OrgFaculty[]>('/admin/org');
  return data.flatMap((faculty) => faculty.departments.flatMap((department) => department.units));
};

function ProgressBar({ percent, label }: { percent: number | null; label: string }) {
  return (
    <div className="mt-3" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent ?? undefined}>
      <div className="flex justify-between text-sm mb-1">
        <span>{label}</span>
        {percent !== null && <span className="font-semibold">{percent}%</span>}
      </div>
      <div className="h-3 w-full overflow-hidden rounded-full bg-surface-line">
        <div
          className={`h-full rounded-full bg-brand-600 transition-all duration-300 ${percent === null ? 'w-1/3 animate-pulse' : ''}`}
          style={percent === null ? undefined : { width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

export default function PeoplePage() {
  useDocumentTitle('People');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(20);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [selectedUser, setSelectedUser] = useState<Row | null>(null);
  const [previewData, setPreviewData] = useState<PreviewRow[] | null>(null);
  const [filePath, setFilePath] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [uploadPercent, setUploadPercent] = useState(0);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [resumeInfo, setResumeInfo] = useState<ResumeInfo | null>(null);
  const cancelRef = useRef(false);
  
  const queryClient = useQueryClient();
  
  // Use paginated query
  const { data: paginatedData } = useQuery({ 
    queryKey: ['admin-people', q, page, perPage], 
    queryFn: async () => (await api.get<PaginatedResponse>('/admin/users', { params: { q, page, per_page: perPage } })).data 
  });
  
  const { data: currentUser } = useQuery({ queryKey: ['auth-me'], queryFn: async () => (await api.get('/auth/me')).data });
  const isUnitHead = currentUser?.role === 'unit_head';
  const isOrgAccount = currentUser?.role === 'org_account';
  const isSuperAdmin = currentUser?.role === 'super_admin';
  // A unit login, like a unit head, may only add people to its own unit.
  // Faculty/department logins pick any unit inside their scope instead.
  const lockUnit = isUnitHead || (isOrgAccount && currentUser?.account_scope_type === 'unit');
  
  // Reset to page 1 when search changes
  useEffect(() => {
    setPage(1);
  }, [q]);
  
  const uploadMutation = useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('skip_preview', '1');
      setUploadPercent(0);
      return (await api.post<ImportResult>('/admin/users/import-preview', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (e) => setUploadPercent(e.total ? Math.round((e.loaded / e.total) * 100) : 0),
      })).data;
    },
    onSuccess: (data) => {
      if (data.success && data.file_path) {
        setFilePath(data.file_path);
        localStorage.setItem(IMPORT_FILE_KEY, data.file_path);
        setPreviewData([]);
        setImportResult(null);
        setProgress({ processed: 0, total: 0, imported: 0, failed: 0 });
        processMutation.mutate(data.file_path); // import starts right after upload
      } else {
        alert(data.message || 'Failed to process file');
      }
    },
    onError: (error: any) => {
      alert(error.response?.data?.message || 'Failed to upload file');
    },
  });

  // Imports run as short batches; the server remembers the offset, so re-running continues where it stopped.
  const processMutation = useMutation({
    mutationFn: async (file_path: string) => {
      cancelRef.current = false;
      for (;;) {
        let batch: ImportBatch | null = null;
        for (let attempt = 1; !batch; attempt++) {
          try {
            batch = (await api.post<ImportBatch>('/admin/users/import-process', { file_path, limit: BATCH_SIZE }, { timeout: 120000 })).data;
          } catch (e: any) {
            const status = e.response?.status;
            if ((status && status < 500) || attempt >= 5 || cancelRef.current) throw e;
            await sleep(2000 * attempt);
          }
        }
        setProgress({ processed: batch.processed, total: batch.total, imported: batch.imported, failed: batch.failed });
        if (batch.done) return batch;
        if (cancelRef.current) throw new Error('Import paused. Resume to continue where it stopped.');
      }
    },
    onSuccess: (data) => {
      localStorage.removeItem(IMPORT_FILE_KEY);
      setImportResult({ success: true, imported: data.imported, failed: data.failed, errors: data.errors, mapping: data.mapping });
      setPreviewData(null);
      setFilePath(null);
      setResumeInfo(null);
      setProgress(null);
      queryClient.invalidateQueries({ queryKey: ['admin-people'] });
    },
    onError: (error: any) => {
      queryClient.invalidateQueries({ queryKey: ['admin-people'] });
      if (error.response?.status === 400) {
        localStorage.removeItem(IMPORT_FILE_KEY);
        setFilePath(null);
        setPreviewData(null);
        setResumeInfo(null);
        setProgress(null);
      }
      if (cancelRef.current && !error.response) return;
      alert(error.response?.data?.message || error.message || 'Import stopped. Click Resume to continue where it stopped.');
    },
  });

  // Offer to resume an unfinished import (e.g. after a timeout or page reload).
  useEffect(() => {
    const saved = localStorage.getItem(IMPORT_FILE_KEY);
    if (!showImportModal || !saved || previewData || processMutation.isPending) return;
    api.get<ResumeInfo>('/admin/users/import-status', { params: { file_path: saved } })
      .then(({ data }) => {
        if (data.resumable) { setResumeInfo({ ...data, file_path: saved }); }
        else { localStorage.removeItem(IMPORT_FILE_KEY); setResumeInfo(null); }
      })
      .catch(() => setResumeInfo(null));
  }, [showImportModal, previewData, importResult, processMutation.isPending]);

  const handleResume = () => {
    if (!resumeInfo) return;
    setFilePath(resumeInfo.file_path);
    setProgress({ processed: resumeInfo.processed, total: resumeInfo.total ?? 0, imported: resumeInfo.imported, failed: resumeInfo.failed });
    processMutation.mutate(resumeInfo.file_path);
  };
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      // Validate file size (10MB max)
      if (file.size > 10 * 1024 * 1024) {
        alert('File size must be less than 10MB');
        return;
      }
      uploadMutation.mutate(file);
    }
  };

  const handleImportConfirm = () => {
    if (filePath) processMutation.mutate(filePath);
  };

  const handleCloseModal = () => {
    cancelRef.current = true; // pauses a running import after the current batch; progress is kept on the server
    setShowImportModal(false);
    setPreviewData(null);
    setFilePath(null);
    setImportResult(null);
    setProgress(null);
    setUploadPercent(0);
  };

  const handleEditClick = (user: Row) => {
    setSelectedUser(user);
    setShowEditModal(true);
  };

  const handleDeleteClick = (user: Row) => {
    setSelectedUser(user);
    setShowDeleteDialog(true);
  };

  const deleteMutation = useMutation({
    mutationFn: async (userId: number) => api.delete(`/admin/users/${userId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-people'] });
      setShowDeleteDialog(false);
      setSelectedUser(null);
    },
    onError: (error: any) => {
      alert(error.response?.data?.message || 'Failed to delete user');
    },
  });

  const handleDeleteConfirm = () => {
    if (selectedUser) {
      deleteMutation.mutate(selectedUser.id);
    }
  };

  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-6">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold text-ink">People Management</h1>
        <div className="flex gap-3">
          <button 
            onClick={() => setShowCreateModal(true)} 
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-brand-600 to-brand-700 text-white font-semibold rounded-lg shadow-md hover:shadow-lg hover:from-brand-700 hover:to-brand-800 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2 transition-all duration-200 transform hover:-translate-y-0.5"
          >
            <UserPlus size={20} strokeWidth={2.5} /> 
            <span>Create Staff</span>
          </button>
          {isSuperAdmin && (
            <button
              onClick={() => setShowImportModal(true)}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-white text-brand-700 font-semibold border-2 border-brand-600 rounded-lg shadow-sm hover:bg-brand-50 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2 transition-all duration-200"
            >
              <Upload size={20} strokeWidth={2.5} />
              <span>Import from Excel</span>
            </button>
          )}
        </div>
      </div>
      
      <input className="field mb-4" placeholder="Search name or staff no." value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search people" />
      
      {/* Pagination info and controls */}
      <div className="mb-3 flex items-center justify-between text-sm">
        <div className="text-ink-soft">
          {paginatedData && paginatedData.total > 0 ? (
            <>Showing {paginatedData.from}–{paginatedData.to} of {paginatedData.total} results</>
          ) : (
            <>No results</>
          )}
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
      
      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-surface-line bg-surface">
            <tr>
              <th className="p-3">Name</th>
              <th className="p-3">Staff no.</th>
              <th className="p-3">Role</th>
              <th className="p-3">Designation</th>
              <th className="p-3">Position</th>
              <th className="p-3">Unit</th>
              <th className="p-3">Status</th>
              <th className="p-3 text-center">Actions</th>
            </tr>
          </thead>
          <tbody>{paginatedData?.data.map((u) => (
            <tr key={u.id} className="border-b border-surface-line last:border-0">
              <td className="p-3"><span className="font-bold">{u.name}</span></td>
              <td className="p-3">{u.staff_no}</td>
              <td className="p-3">{ROLE[u.role] ?? u.role}</td>
              <td className="p-3">{u.designation || '—'}</td>
              <td className="p-3">{u.position ? POSITION[u.position] ?? u.position : '—'}</td>
              <td className="p-3">{u.unit?.name ?? '—'}</td>
              <td className="p-3">{u.is_active ? 'Active' : 'Inactive'}</td>
              <td className="p-3">
                <div className="flex items-center justify-center gap-2">
                  <button
                    onClick={() => handleEditClick(u)}
                    className="p-2 text-brand-600 hover:bg-brand-50 rounded-lg transition-colors"
                    title="Edit staff member"
                  >
                    <Pencil size={18} />
                  </button>
                  <button
                    onClick={() => handleDeleteClick(u)}
                    disabled={currentUser?.id === u.id}
                    className={`p-2 rounded-lg transition-colors ${
                      currentUser?.id === u.id 
                        ? 'text-gray-400 cursor-not-allowed' 
                        : 'text-red-600 hover:bg-red-50'
                    }`}
                    title={currentUser?.id === u.id ? "Cannot delete yourself" : "Delete staff member"}
                  >
                    <Trash2 size={18} />
                  </button>
                </div>
              </td>
            </tr>))}</tbody>
        </table>
      </div>

      {/* Pagination Controls */}
      {paginatedData && paginatedData.last_page > 1 && (
        <div className="mt-4 flex items-center justify-center gap-4">
          <button
            className="btn btn-ghost flex items-center gap-1"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page === 1}
          >
            <ChevronLeft size={16} /> Previous
          </button>
          <span className="text-sm text-ink-soft">
            Page {paginatedData.current_page} of {paginatedData.last_page}
          </span>
          <button
            className="btn btn-ghost flex items-center gap-1"
            onClick={() => setPage((p) => Math.min(paginatedData.last_page, p + 1))}
            disabled={page === paginatedData.last_page}
          >
            Next <ChevronRight size={16} />
          </button>
        </div>
      )}

      <Dialog open={showImportModal} onClose={handleCloseModal} title="Import Staff from Excel" wide>
        <div className="space-y-4">
          <div className="rounded bg-brand-50 p-3 text-sm">
            <p className="font-semibold mb-2">Excel File Format:</p>
            <p className="text-ink-soft">Expected columns: <strong>PF NUMBER, Staff Name, Email, Faculty, Dept</strong></p>
            <p className="text-ink-soft mt-1">Optional columns: TITLE, Designation, Staff Category</p>
            <p className="text-ink-soft mt-1">Faculty and Department will be auto-matched or created if they don't exist.</p>
            <p className="text-ink-soft mt-1">Default password: <strong>UI@2026</strong> (users must change on first login)</p>
            <p className="text-ink-soft mt-1 font-semibold">⏱️ Large files (1000+ rows) may take several minutes to process.</p>
          </div>

          {!previewData && !importResult && (
            <div>
              {resumeInfo && (
                <div className="mb-3 rounded bg-yellow-50 p-3 text-sm text-yellow-900">
                  <p className="font-semibold">Unfinished import found</p>
                  <p>{resumeInfo.processed} of {resumeInfo.total ?? '?'} rows processed ({resumeInfo.imported} imported, {resumeInfo.failed} failed).</p>
                  <button onClick={handleResume} className="btn-primary mt-2" disabled={processMutation.isPending}>
                    {processMutation.isPending ? 'Importing...' : 'Resume Import'}
                  </button>
                  {progress && (
                    <ProgressBar
                      percent={progress.total > 0 ? Math.round((progress.processed / progress.total) * 100) : null}
                      label={progress.total > 0 ? `Imported ${progress.processed} of ${progress.total} rows` : 'Reading file…'}
                    />
                  )}
                </div>
              )}
              <label className="btn btn-primary w-full cursor-pointer text-center">
                <Upload size={18} className="inline mr-2" />
                {uploadMutation.isPending ? (uploadPercent < 100 ? `Uploading... ${uploadPercent}%` : 'Reading file...') : 'Choose Excel File'}
                <input type="file" accept=".xlsx,.xls,.csv" onChange={handleFileUpload} className="hidden" disabled={uploadMutation.isPending} />
              </label>
              {uploadMutation.isPending && (
                <ProgressBar percent={uploadPercent < 100 ? uploadPercent : null} label={uploadPercent < 100 ? 'Uploading file' : 'Starting import'} />
              )}
            </div>
          )}

          {previewData && (
            <div>
              <h3 className="font-semibold mb-2">Importing staff</h3>
              {progress && (
                <div className="mt-4">
                  <ProgressBar
                    percent={progress.total > 0 ? Math.round((progress.processed / progress.total) * 100) : null}
                    label={progress.total > 0 ? `Imported ${progress.processed} of ${progress.total} rows` : 'Reading file…'}
                  />
                  <p className="text-xs text-ink-soft mt-1">Imported: {progress.imported} | Failed: {progress.failed}</p>
                </div>
              )}
              <div className="flex gap-2 mt-4">
                <button onClick={handleImportConfirm} className="btn-primary flex-1" disabled={processMutation.isPending}>
                  {processMutation.isPending ? 'Importing...' : progress && progress.processed > 0 ? 'Resume Import' : 'Confirm Import'}
                </button>
                <button onClick={handleCloseModal} className="btn flex-1">{processMutation.isPending ? 'Pause' : 'Close'}</button>
              </div>
            </div>
          )}

          {importResult && (
            <div>
              <div className={`rounded p-3 mb-3 ${importResult.success ? 'bg-green-50 text-green-900' : 'bg-red-50 text-red-900'}`}>
                <p className="font-semibold">Import Complete</p>
                <p>Imported: {importResult.imported} | Failed: {importResult.failed}</p>
              </div>
              
              {importResult.mapping && importResult.success && (
                <div className="rounded p-3 mb-3 bg-blue-50 text-blue-900">
                  <p className="font-semibold mb-2">Organization Mapping:</p>
                  {importResult.mapping.faculties_created.length > 0 && (
                    <p className="text-sm">✓ Created {importResult.mapping.faculties_created.length} faculties: {importResult.mapping.faculties_created.join(', ')}</p>
                  )}
                  {importResult.mapping.departments_created.length > 0 && (
                    <p className="text-sm">✓ Created {importResult.mapping.departments_created.length} departments: {importResult.mapping.departments_created.join(', ')}</p>
                  )}
                  {importResult.mapping.units_created.length > 0 && (
                    <p className="text-sm">✓ Created {importResult.mapping.units_created.length} units: {importResult.mapping.units_created.join(', ')}</p>
                  )}
                  {importResult.mapping.faculties_created.length === 0 && importResult.mapping.departments_created.length === 0 && importResult.mapping.units_created.length === 0 && (
                    <p className="text-sm">All organizations were matched to existing entries.</p>
                  )}
                </div>
              )}

              {importResult.errors && importResult.errors.length > 0 && (
                <div className="max-h-60 overflow-y-auto border border-surface-line rounded p-3">
                  <h4 className="font-semibold mb-2 text-red-900">Errors:</h4>
                  {importResult.errors.map((err, idx) => (
                    <div key={idx} className="mb-2 text-sm">
                      <p><strong>Row {err.row}:</strong> {err.data.name} ({err.data.staff_no})</p>
                      <ul className="list-disc list-inside text-red-700">
                        {err.errors.map((e: string, i: number) => <li key={i}>{e}</li>)}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
              <button onClick={handleCloseModal} className="btn-primary w-full mt-4">Close</button>
            </div>
          )}
        </div>
      </Dialog>

      <CreateStaffModal
        open={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        isUnitHead={isUnitHead}
        isSuperAdmin={isSuperAdmin}
        lockUnit={lockUnit}
        unitId={currentUser?.unit_id ?? null}
      />
      
      <EditStaffModal 
        open={showEditModal} 
        onClose={() => {
          setShowEditModal(false);
          setSelectedUser(null);
        }} 
        user={selectedUser}
        isUnitHead={isUnitHead}
        lockUnit={lockUnit}
      />

      <Dialog 
        open={showDeleteDialog} 
        onClose={() => {
          setShowDeleteDialog(false);
          setSelectedUser(null);
        }} 
        title="Delete Staff Member"
      >
        <div className="space-y-4">
          <div className="rounded-lg bg-red-50 p-4 border border-red-200">
            <p className="text-red-900 font-medium">
              Are you sure you want to delete <strong>{selectedUser?.name}</strong>?
            </p>
            <p className="text-red-700 text-sm mt-2">
              This will deactivate the user account. The user will no longer be able to log in.
            </p>
          </div>
          
          <div className="flex gap-3">
            <button
              onClick={handleDeleteConfirm}
              disabled={deleteMutation.isPending}
              className="flex-1 px-4 py-2.5 bg-red-600 text-white font-semibold rounded-lg hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-2 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {deleteMutation.isPending ? 'Deleting...' : 'Delete'}
            </button>
            <button
              onClick={() => {
                setShowDeleteDialog(false);
                setSelectedUser(null);
              }}
              disabled={deleteMutation.isPending}
              className="flex-1 px-4 py-2.5 bg-white text-ink font-semibold border-2 border-surface-line rounded-lg hover:bg-surface focus:outline-none focus:ring-2 focus:ring-gray-400 focus:ring-offset-2 transition-all"
            >
              Cancel
            </button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

function CreateStaffModal({ open, onClose, isUnitHead, isSuperAdmin, lockUnit, unitId }: { open: boolean; onClose: () => void; isUnitHead: boolean; isSuperAdmin: boolean; lockUnit: boolean; unitId: number | null }) {
  const queryClient = useQueryClient();
  const [formData, setFormData] = useState({
    staff_no: '', name: '', email: '', password: '', unit_id: '', role: 'staff', position: '', designation: '', is_executive: false,
  });

  const { data: units } = useQuery({
    queryKey: ['units'],
    queryFn: fetchUnits,
    enabled: open && !lockUnit,
  });

  const createMutation = useMutation({
    mutationFn: async (data: any) => api.post('/admin/users', data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-people'] });
      queryClient.invalidateQueries({ queryKey: ['admin-org-members'] });
      onClose();
      setFormData({ staff_no: '', name: '', email: '', password: '', unit_id: '', role: 'staff', position: '', designation: '', is_executive: false });
    },
    onError: (error: any) => {
      alert(error.response?.data?.message || 'Failed to create user');
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    createMutation.mutate(lockUnit ? {
      ...formData,
      unit_id: unitId,
      ...(isUnitHead ? { role: 'staff' } : {}),
    } : formData);
  };

  return (
    <Dialog open={open} onClose={onClose} title="Create New Staff Member">
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-semibold text-ink mb-1.5">Staff Number <span className="text-red-600">*</span></label>
            <input 
              type="text" 
              required 
              value={formData.staff_no} 
              onChange={(e) => setFormData({ ...formData, staff_no: e.target.value })} 
              className="field w-full px-3 py-2 border border-surface-line rounded-lg focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
              placeholder="e.g., 28434"
            />
          </div>
        </div>

        <div>
          <label className="block text-sm font-semibold text-ink mb-1.5">Full Name <span className="text-red-600">*</span></label>
          <input 
            type="text" 
            required 
            value={formData.name} 
            onChange={(e) => setFormData({ ...formData, name: e.target.value })} 
            className="field w-full px-3 py-2 border border-surface-line rounded-lg focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors" 
            placeholder="Enter full name"
          />
        </div>

        <div>
          <label className="block text-sm font-semibold text-ink mb-1.5">Email Address <span className="text-red-600">*</span></label>
          <input 
            type="email" 
            required 
            value={formData.email} 
            onChange={(e) => setFormData({ ...formData, email: e.target.value })} 
            className="field w-full px-3 py-2 border border-surface-line rounded-lg focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors" 
            placeholder="email@ui.edu.ng"
          />
        </div>

        <div>
          <label className="block text-sm font-semibold text-ink mb-1.5">Password <span className="text-red-600">*</span></label>
          <input 
            type="password" 
            required 
            minLength={10} 
            value={formData.password} 
            onChange={(e) => setFormData({ ...formData, password: e.target.value })} 
            className="field w-full px-3 py-2 border border-surface-line rounded-lg focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors" 
            placeholder="Minimum 10 characters"
          />
          <p className="text-xs text-ink-soft mt-1">Must be at least 10 characters long</p>
        </div>

        <div>
          <label className="block text-sm font-semibold text-ink mb-1.5">Unit <span className="text-red-600">*</span></label>
          {lockUnit ? (
            <p className="field w-full px-3 py-2">Your unit</p>
          ) : (
            <select 
              required 
              value={formData.unit_id}
              onChange={(e) => setFormData({ ...formData, unit_id: e.target.value })}
              className="field w-full px-3 py-2 border border-surface-line rounded-lg focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors bg-white"
            >
              <option value="">Select a unit</option>
              {units?.map((u: any) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          )}
        </div>

        <div className={isUnitHead ? '' : 'grid grid-cols-1 md:grid-cols-2 gap-4'}>
          {!isUnitHead && (
            <div>
              <label className="block text-sm font-semibold text-ink mb-1.5">Role <span className="text-red-600">*</span></label>
              <select
                required
                value={formData.role}
                onChange={(e) => setFormData({ ...formData, role: e.target.value })}
                className="field w-full px-3 py-2 border border-surface-line rounded-lg focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors bg-white"
              >
                <option value="staff">Staff</option>
                <option value="unit_head">Unit Head</option>
                <option value="principal_officer">Principal Officer</option>
                {isSuperAdmin && <option value="admin">Admin</option>}
              </select>
            </div>
          )}

          <div>
            <label className="block text-sm font-semibold text-ink mb-1.5">Position</label>
            <select 
              value={formData.position} 
              onChange={(e) => setFormData({ ...formData, position: e.target.value })}
              className="field w-full px-3 py-2 border border-surface-line rounded-lg focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors bg-white"
            >
              <option value="">None</option>
              <option value="HOD">Head of Department</option>
              <option value="Dean">Dean</option>
              <option value="VC">Vice-Chancellor</option>
              <option value="DVC">Deputy Vice-Chancellor</option>
              <option value="Registrar">Registrar</option>
              <option value="Bursar">Bursar</option>
              <option value="Director">Director</option>
            </select>
          </div>

          <div>
            <label className="block text-sm font-semibold text-ink mb-1.5">Designation</label>
            <input
              type="text"
              value={formData.designation}
              onChange={(e) => setFormData({ ...formData, designation: e.target.value })}
              className="field w-full px-3 py-2 border border-surface-line rounded-lg focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
              placeholder="e.g. System Analyst"
              maxLength={160}
            />
          </div>
        </div>

        <div className="flex items-center gap-2 p-3 bg-surface rounded-lg border border-surface-line">
          <input 
            type="checkbox" 
            id="is_executive" 
            checked={formData.is_executive} 
            onChange={(e) => setFormData({ ...formData, is_executive: e.target.checked })} 
            className="w-4 h-4 text-brand-600 border-gray-300 rounded focus:ring-brand-500"
          />
          <label htmlFor="is_executive" className="text-sm font-medium text-ink cursor-pointer">
            Executive Member
          </label>
        </div>

        <div className="flex gap-3 pt-2">
          <button 
            type="submit" 
            className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 bg-gradient-to-r from-brand-600 to-brand-700 text-white font-semibold rounded-lg shadow-md hover:shadow-lg hover:from-brand-700 hover:to-brand-800 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2 transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed" 
            disabled={createMutation.isPending}
          >
            {createMutation.isPending ? (
              <>
                <svg className="animate-spin h-5 w-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                </svg>
                Creating...
              </>
            ) : (
              <>
                <UserPlus size={20} />
                Create Staff
              </>
            )}
          </button>
          <button 
            type="button" 
            onClick={onClose} 
            className="flex-1 px-5 py-3 bg-white text-ink font-semibold border-2 border-surface-line rounded-lg hover:bg-surface hover:border-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-400 focus:ring-offset-2 transition-all duration-200"
          >
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function EditStaffModal({ open, onClose, user, isUnitHead, lockUnit }: { open: boolean; onClose: () => void; user: Row | null; isUnitHead: boolean; lockUnit: boolean }) {
  const queryClient = useQueryClient();
  const [formData, setFormData] = useState({
    staff_no: '', name: '', email: '', unit_id: '', role: 'staff', position: '', designation: '', is_executive: false, can_send_global_broadcast: false,
  });

  // Update form data when user prop changes
  useEffect(() => {
    if (user && open) {
      setFormData({
        staff_no: user.staff_no || '',
        name: user.name || '',
        email: user.email || '',
        unit_id: user.unit_id?.toString() || '',
        role: user.role || 'staff',
        position: user.position || '',
        designation: user.designation || '',
        is_executive: user.is_executive || false,
        can_send_global_broadcast: user.can_send_global_broadcast || false,
      });
    }
  }, [user, open]);

  const { data: units } = useQuery({
    queryKey: ['units'],
    queryFn: fetchUnits,
    enabled: open && !lockUnit,
  });

  const { data: currentUser } = useQuery({
    queryKey: ['auth-me'],
    queryFn: async () => (await api.get('/auth/me')).data,
  });

  const updateMutation = useMutation({
    mutationFn: async (data: any) => api.patch(`/admin/users/${user?.id}`, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-people'] });
      queryClient.invalidateQueries({ queryKey: ['admin-org-members'] });
      onClose();
      alert('Staff member updated successfully');
    },
    onError: (error: any) => {
      alert(error.response?.data?.message || 'Failed to update user');
    },
  });

  const isSuperAdmin = currentUser?.role === 'super_admin';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isUnitHead) {
      const { unit_id: _unitId, role: _role, can_send_global_broadcast: _canSendGlobal, ...ownStaffData } = formData;
      updateMutation.mutate(ownStaffData);
      return;
    }
    if (lockUnit) {
      // A unit login keeps people in its own unit; the server still validates roles.
      const { unit_id: _unitId, can_send_global_broadcast: _canSendGlobal, ...ownStaffData } = formData;
      updateMutation.mutate(ownStaffData);
      return;
    }
    if (!isSuperAdmin) {
      const { can_send_global_broadcast: _canSendGlobal, ...staffData } = formData;
      updateMutation.mutate(staffData);
      return;
    }
    updateMutation.mutate(formData);
  };

  if (!user) return null;

  return (
    <Dialog open={open} onClose={onClose} title="Edit Staff Member">
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-semibold text-ink mb-1.5">Staff Number <span className="text-red-600">*</span></label>
            <input 
              type="text" 
              required 
              value={formData.staff_no} 
              onChange={(e) => setFormData({ ...formData, staff_no: e.target.value })} 
              className="field w-full px-3 py-2 border border-surface-line rounded-lg focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
              placeholder="e.g., 28434"
            />
          </div>
        </div>

        <div>
          <label className="block text-sm font-semibold text-ink mb-1.5">Full Name <span className="text-red-600">*</span></label>
          <input 
            type="text" 
            required 
            value={formData.name} 
            onChange={(e) => setFormData({ ...formData, name: e.target.value })} 
            className="field w-full px-3 py-2 border border-surface-line rounded-lg focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors" 
            placeholder="Enter full name"
          />
        </div>

        <div>
          <label className="block text-sm font-semibold text-ink mb-1.5">Email Address <span className="text-red-600">*</span></label>
          <input 
            type="email" 
            required 
            value={formData.email} 
            onChange={(e) => setFormData({ ...formData, email: e.target.value })} 
            className="field w-full px-3 py-2 border border-surface-line rounded-lg focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors" 
            placeholder="email@ui.edu.ng"
          />
        </div>

        <div>
          <label className="block text-sm font-semibold text-ink mb-1.5">Unit <span className="text-red-600">*</span></label>
          {lockUnit ? (
            <p className="field w-full px-3 py-2">Your unit</p>
          ) : (
            <select 
              required 
              value={formData.unit_id}
              onChange={(e) => setFormData({ ...formData, unit_id: e.target.value })}
              className="field w-full px-3 py-2 border border-surface-line rounded-lg focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors bg-white"
            >
              <option value="">Select a unit</option>
              {units?.map((u: any) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          )}
        </div>

        <div className={isUnitHead ? '' : 'grid grid-cols-1 md:grid-cols-2 gap-4'}>
          {!isUnitHead && (
            <div>
              <label className="block text-sm font-semibold text-ink mb-1.5">Role <span className="text-red-600">*</span></label>
              <select
                required
                value={formData.role}
                onChange={(e) => setFormData({ ...formData, role: e.target.value })}
                className="field w-full px-3 py-2 border border-surface-line rounded-lg focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors bg-white"
              >
                <option value="staff">Staff</option>
                <option value="unit_head">Unit Head</option>
                <option value="principal_officer">Principal Officer</option>
                {isSuperAdmin && <option value="admin">Admin</option>}
              </select>
            </div>
          )}

          <div>
            <label className="block text-sm font-semibold text-ink mb-1.5">Position</label>
            <select 
              value={formData.position} 
              onChange={(e) => setFormData({ ...formData, position: e.target.value })}
              className="field w-full px-3 py-2 border border-surface-line rounded-lg focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors bg-white"
            >
              <option value="">None</option>
              <option value="HOD">Head of Department</option>
              <option value="Dean">Dean</option>
              <option value="VC">Vice-Chancellor</option>
              <option value="DVC">Deputy Vice-Chancellor</option>
              <option value="Registrar">Registrar</option>
              <option value="Bursar">Bursar</option>
              <option value="Director">Director</option>
            </select>
          </div>

          <div>
            <label className="block text-sm font-semibold text-ink mb-1.5">Designation</label>
            <input
              type="text"
              value={formData.designation}
              onChange={(e) => setFormData({ ...formData, designation: e.target.value })}
              className="field w-full px-3 py-2 border border-surface-line rounded-lg focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
              placeholder="e.g. Network Administrator"
              maxLength={160}
            />
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex items-center gap-2 p-3 bg-surface rounded-lg border border-surface-line">
            <input 
              type="checkbox" 
              id="edit_is_executive" 
              checked={formData.is_executive} 
              onChange={(e) => setFormData({ ...formData, is_executive: e.target.checked })} 
              className="w-4 h-4 text-brand-600 border-gray-300 rounded focus:ring-brand-500"
            />
            <label htmlFor="edit_is_executive" className="text-sm font-medium text-ink cursor-pointer">
              Executive Member
            </label>
          </div>

          {isSuperAdmin && (
            <div className="flex items-center gap-2 p-3 bg-amber-50 rounded-lg border border-amber-200">
              <input 
                type="checkbox" 
                id="edit_can_send_global_broadcast" 
                checked={formData.can_send_global_broadcast} 
                onChange={(e) => setFormData({ ...formData, can_send_global_broadcast: e.target.checked })} 
                className="w-4 h-4 text-amber-600 border-gray-300 rounded focus:ring-amber-500"
              />
              <label htmlFor="edit_can_send_global_broadcast" className="text-sm font-medium text-amber-900 cursor-pointer">
                Can Send Global Broadcast (SuperAdmin Only)
              </label>
            </div>
          )}
        </div>

        <div className="flex gap-3 pt-2">
          <button 
            type="submit" 
            className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 bg-gradient-to-r from-brand-600 to-brand-700 text-white font-semibold rounded-lg shadow-md hover:shadow-lg hover:from-brand-700 hover:to-brand-800 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2 transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed" 
            disabled={updateMutation.isPending}
          >
            {updateMutation.isPending ? (
              <>
                <svg className="animate-spin h-5 w-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                </svg>
                Updating...
              </>
            ) : (
              <>
                <Pencil size={20} />
                Update Staff
              </>
            )}
          </button>
          <button 
            type="button" 
            onClick={onClose} 
            className="flex-1 px-5 py-3 bg-white text-ink font-semibold border-2 border-surface-line rounded-lg hover:bg-surface hover:border-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-400 focus:ring-offset-2 transition-all duration-200"
          >
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}
