import { useParams, Navigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/shared/api';
import { TemplateEditor, TemplateScopeType } from './TemplateEditor';
import { useDocumentTitle } from '@/shared/useDocumentTitle';

const SCOPE_TYPES: TemplateScopeType[] = ['faculty', 'department', 'unit'];

export default function TemplateEditorPage() {
  const { departmentId, scopeType, scopeId } = useParams<{
    departmentId?: string;
    scopeType?: string;
    scopeId?: string;
  }>();
  useDocumentTitle('Template Editor');

  // Older links used /admin/template/:departmentId; new links name the level.
  const type: TemplateScopeType = SCOPE_TYPES.includes(scopeType as TemplateScopeType)
    ? (scopeType as TemplateScopeType)
    : 'department';
  const id = Number(scopeId ?? departmentId);

  const { data: node, isLoading, error } = useQuery({
    queryKey: ['template-node', type, id],
    queryFn: async () => {
      const data = (await api.get<any[]>('/admin/org')).data;
      let found: { id: number; name: string; departmentId: number | null } | null = null;

      if (type === 'faculty') {
        const faculty = data.find((f: any) => f.id === id);
        if (faculty) found = { id: faculty.id, name: faculty.name, departmentId: null };
      }

      for (const faculty of data) {
        for (const department of faculty.departments ?? []) {
          if (type === 'department' && department.id === id) {
            found = { id: department.id, name: department.name, departmentId: department.id };
          }
          for (const unit of department.units ?? []) {
            if (type === 'unit' && unit.id === id) {
              found = { id: unit.id, name: unit.name, departmentId: department.id };
            }
          }
        }
      }

      if (!found) throw new Error('Organization not found');
      return found;
    },
    enabled: Number.isFinite(id) && id > 0,
  });

  if (!Number.isFinite(id) || id <= 0) {
    return <Navigate to="/admin/org" replace />;
  }

  if (isLoading) {
    return <div className="p-8 text-center text-ink-soft">Loading...</div>;
  }

  if (error || !node) {
    return <Navigate to="/admin/org" replace />;
  }

  return (
    <TemplateEditor
      scopeType={type}
      scopeId={node.id}
      name={node.name}
      departmentId={node.departmentId}
    />
  );
}
