import { useParams, Navigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/shared/api';
import { TemplateEditor } from './TemplateEditor';
import { useDocumentTitle } from '@/shared/useDocumentTitle';

interface Department {
  id: number;
  name: string;
}

export default function TemplateEditorPage() {
  const { departmentId } = useParams<{ departmentId: string }>();
  useDocumentTitle('Template Editor');

  const { data: dept, isLoading, error } = useQuery({
    queryKey: ['department', departmentId],
    queryFn: async () => {
      const res = await api.get<any[]>('/admin/org');
      const allDepts = (res.data as any[]).flatMap((f: any) => f.departments || []);
      const found = allDepts.find((d: Department) => d.id === Number(departmentId));
      if (!found) throw new Error('Department not found');
      return found;
    },
    enabled: !!departmentId,
  });

  if (isLoading) {
    return <div className="p-8 text-center text-ink-soft">Loading...</div>;
  }

  if (error || !dept) {
    return <Navigate to="/admin/org" replace />;
  }

  return <TemplateEditor departmentId={dept.id} departmentName={dept.name} />;
}
