import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/shared/api';
import { useDocumentTitle } from '@/shared/useDocumentTitle';
import { Dialog } from '@/shared/ui';
import { Upload, UserPlus } from 'lucide-react';

interface Row { id: number; name: string; staff_no: string; title: string | null; role: string; position: string | null; is_active: boolean; unit?: { name: string } }
interface PreviewRow { row: number; data: { staff_no: string; name: string; email: string; title: string; unit: string; role: string; position: string } }
interface ImportResult { success: boolean; preview?: PreviewRow[]; total?: number; message?: string; imported?: number; failed?: number; errors?: any[] }

const ROLE: Record<string, string> = { super_admin: 'SuperAdmin', admin: 'Admin', unit_head: 'Unit Head', staff: 'Staff' };
const POSITION: Record<string, string> = { HOD: 'Head of Department', Dean: 'Dean', VC: 'Vice-Chancellor', DVC: 'Deputy VC', Registrar: 'Registrar', Bursar: 'Bursar', Director: 'Director' };

export default function PeoplePage() {
  useDocumentTitle('People');
  const [q, setQ] = useState('');
  const [showImportModal, setShowImportModal] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [previewData, setPreviewData] = useState<PreviewRow[] | null>(null);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ['admin-people', q], queryFn: async () => (await api.get<{ data: Row[] }>('/admin/users', { params: { q } })).data.data });
  
  const uploadMutation = useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData();
      formData.append('file', file);
      return (await api.post<ImportResult>('/admin/users/import-preview', formData, { headers: { 'Content-Type': 'multipart/form-data' } })).data;
    },
    onSuccess: (data) => {
      if (data.success && data.preview) {
        setPreviewData(data.preview);
        setImportResult(null);
      } else {
        alert(data.message || 'Failed to process file');
      }
    },
    onError: (error: any) => {
      alert(error.response?.data?.message || 'Failed to upload file');
    },
  });

  const processMutation = useMutation({
    mutationFn: async (preview: PreviewRow[]) => {
      return (await api.post<ImportResult>('/admin/users/import-process', { preview })).data;
    },
    onSuccess: (data) => {
      setImportResult(data);
      setPreviewData(null);
      queryClient.invalidateQueries({ queryKey: ['admin-people'] });
    },
    onError: (error: any) => {
      alert(error.response?.data?.message || 'Failed to import users');
    },
  });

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
    if (previewData) processMutation.mutate(previewData);
  };

  const handleCloseModal = () => {
    setShowImportModal(false);
    setPreviewData(null);
    setImportResult(null);
  };

  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-6">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-xl font-bold">People</h1>
        <div className="flex gap-2">
          <button onClick={() => setShowCreateModal(true)} className="btn-primary flex items-center gap-2">
            <UserPlus size={18} /> Create Staff
          </button>
          <button onClick={() => setShowImportModal(true)} className="btn flex items-center gap-2">
            <Upload size={18} /> Import from Excel
          </button>
        </div>
      </div>
      <input className="field mb-4" placeholder="Search name or staff no." value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search people" />
      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-surface-line bg-surface">
            <tr>
              <th className="p-3">Name</th>
              <th className="p-3">Staff no.</th>
              <th className="p-3">Role</th>
              <th className="p-3">Position</th>
              <th className="p-3">Unit</th>
              <th className="p-3">Status</th>
            </tr>
          </thead>
          <tbody>{data?.map((u) => (
            <tr key={u.id} className="border-b border-surface-line last:border-0">
              <td className="p-3"><span className="font-bold">{u.name}</span>{u.title && <span className="block text-ink-soft">{u.title}</span>}</td>
              <td className="p-3">{u.staff_no}</td>
              <td className="p-3">{ROLE[u.role] ?? u.role}</td>
              <td className="p-3">{u.position ? POSITION[u.position] ?? u.position : '—'}</td>
              <td className="p-3">{u.unit?.name ?? '—'}</td>
              <td className="p-3">{u.is_active ? 'Active' : 'Inactive'}</td>
            </tr>))}</tbody>
        </table>
      </div>

      <Dialog open={showImportModal} onClose={handleCloseModal} title="Import Staff from Excel" wide>
        <div className="space-y-4">
          <div className="rounded bg-brand-50 p-3 text-sm">
            <p className="font-semibold mb-2">Excel File Format:</p>
            <p className="text-ink-soft">Required columns: <strong>staff_no, name, email, title, unit, role, position</strong></p>
            <p className="text-ink-soft mt-1">Role values: admin, unit_head, staff</p>
            <p className="text-ink-soft">Position values: HOD, Dean, VC, DVC, Registrar, Bursar, Director (optional)</p>
            <p className="text-ink-soft mt-1">Unit: Use unit name or code. Default password will be the staff number.</p>
          </div>

          {!previewData && !importResult && (
            <div>
              <label className="btn btn-primary w-full cursor-pointer text-center">
                <Upload size={18} className="inline mr-2" />
                {uploadMutation.isPending ? 'Uploading...' : 'Choose Excel File'}
                <input type="file" accept=".xlsx,.xls,.csv" onChange={handleFileUpload} className="hidden" disabled={uploadMutation.isPending} />
              </label>
            </div>
          )}

          {previewData && (
            <div>
              <h3 className="font-semibold mb-2">Preview ({previewData.length} rows)</h3>
              <div className="max-h-96 overflow-y-auto border border-surface-line rounded">
                <table className="w-full text-sm">
                  <thead className="bg-surface sticky top-0">
                    <tr>
                      <th className="p-2 text-left">Row</th>
                      <th className="p-2 text-left">Staff No</th>
                      <th className="p-2 text-left">Name</th>
                      <th className="p-2 text-left">Email</th>
                      <th className="p-2 text-left">Role</th>
                      <th className="p-2 text-left">Position</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewData.map((item) => (
                      <tr key={item.row} className="border-t border-surface-line">
                        <td className="p-2">{item.row}</td>
                        <td className="p-2">{item.data.staff_no}</td>
                        <td className="p-2">{item.data.name}</td>
                        <td className="p-2">{item.data.email}</td>
                        <td className="p-2">{item.data.role}</td>
                        <td className="p-2">{item.data.position || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex gap-2 mt-4">
                <button onClick={handleImportConfirm} className="btn-primary flex-1" disabled={processMutation.isPending}>
                  {processMutation.isPending ? 'Importing...' : 'Confirm Import'}
                </button>
                <button onClick={handleCloseModal} className="btn flex-1">Cancel</button>
              </div>
            </div>
          )}

          {importResult && (
            <div>
              <div className={`rounded p-3 mb-3 ${importResult.success ? 'bg-green-50 text-green-900' : 'bg-red-50 text-red-900'}`}>
                <p className="font-semibold">Import Complete</p>
                <p>Imported: {importResult.imported} | Failed: {importResult.failed}</p>
              </div>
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

      <CreateStaffModal open={showCreateModal} onClose={() => setShowCreateModal(false)} />
    </div>
  );
}

function CreateStaffModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [formData, setFormData] = useState({
    staff_no: '', name: '', email: '', password: '', title: '', unit_id: '', role: 'staff', position: '', is_executive: false,
  });

  const { data: units } = useQuery({
    queryKey: ['units'],
    queryFn: async () => (await api.get<{ data: any[] }>('/admin/org')).data.data.flatMap((f: any) => f.departments.flatMap((d: any) => d.units)),
    enabled: open,
  });

  const createMutation = useMutation({
    mutationFn: async (data: any) => api.post('/admin/users', data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-people'] });
      onClose();
      setFormData({ staff_no: '', name: '', email: '', password: '', title: '', unit_id: '', role: 'staff', position: '', is_executive: false });
    },
    onError: (error: any) => {
      alert(error.response?.data?.message || 'Failed to create user');
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    createMutation.mutate(formData);
  };

  return (
    <Dialog open={open} onClose={onClose} title="Create New Staff">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-sm font-semibold mb-1">Staff Number *</label>
          <input type="text" required value={formData.staff_no} onChange={(e) => setFormData({ ...formData, staff_no: e.target.value })} className="field w-full" />
        </div>
        <div>
          <label className="block text-sm font-semibold mb-1">Full Name *</label>
          <input type="text" required value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} className="field w-full" />
        </div>
        <div>
          <label className="block text-sm font-semibold mb-1">Email *</label>
          <input type="email" required value={formData.email} onChange={(e) => setFormData({ ...formData, email: e.target.value })} className="field w-full" />
        </div>
        <div>
          <label className="block text-sm font-semibold mb-1">Password * (min 10 characters)</label>
          <input type="password" required minLength={10} value={formData.password} onChange={(e) => setFormData({ ...formData, password: e.target.value })} className="field w-full" />
        </div>
        <div>
          <label className="block text-sm font-semibold mb-1">Title</label>
          <input type="text" value={formData.title} onChange={(e) => setFormData({ ...formData, title: e.target.value })} className="field w-full" placeholder="e.g. Professor, Dr, Mr, Mrs" />
        </div>
        <div>
          <label className="block text-sm font-semibold mb-1">Unit *</label>
          <select required value={formData.unit_id} onChange={(e) => setFormData({ ...formData, unit_id: e.target.value })} className="field w-full">
            <option value="">Select Unit</option>
            {units?.map((u: any) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-sm font-semibold mb-1">Role *</label>
          <select required value={formData.role} onChange={(e) => setFormData({ ...formData, role: e.target.value })} className="field w-full">
            <option value="staff">Staff</option>
            <option value="unit_head">Unit Head</option>
            <option value="admin">Admin</option>
          </select>
        </div>
        <div>
          <label className="block text-sm font-semibold mb-1">Position (Optional)</label>
          <select value={formData.position} onChange={(e) => setFormData({ ...formData, position: e.target.value })} className="field w-full">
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
        <div className="flex items-center gap-2">
          <input type="checkbox" id="is_executive" checked={formData.is_executive} onChange={(e) => setFormData({ ...formData, is_executive: e.target.checked })} />
          <label htmlFor="is_executive" className="text-sm">Is Executive</label>
        </div>
        <div className="flex gap-2">
          <button type="submit" className="btn-primary flex-1" disabled={createMutation.isPending}>
            {createMutation.isPending ? 'Creating...' : 'Create Staff'}
          </button>
          <button type="button" onClick={onClose} className="btn flex-1">Cancel</button>
        </div>
      </form>
    </Dialog>
  );
}
