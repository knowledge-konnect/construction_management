import ConfirmDialog from '@/components/ConfirmDialog';
import { AppButton, PageHeader, PremiumCard } from '@/components/ui/DesignSystem';
import { useAuth } from '@/context/AuthContext';
import { useCompany } from '@/context/CompanyContext';
import { useToast } from '@/context/ToastContext';
import type { QuestionnaireRecord } from '@/lib/models';
import { questionnaireRepo } from '@/lib/storage';
import { formatDate } from '@/lib/utils';
import { ClipboardList, FileEdit, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

export default function QuestionnairesPage() {
  const navigate = useNavigate();
  const { push } = useToast();
  const { user } = useAuth();
  const { company } = useCompany();
  const [records, setRecords] = useState<QuestionnaireRecord[]>([]);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const scope = user && company ? { userId: user.id, companyId: company.companyId } : null;

  const refresh = () => {
    if (!scope) return;
    setRecords(questionnaireRepo.list(scope).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
  };

  useEffect(() => { refresh(); }, [scope?.userId, scope?.companyId]);

  const handleDelete = () => {
    if (!deleteId || !scope) return;
    questionnaireRepo.delete(scope, deleteId);
    setDeleteId(null);
    refresh();
    push('success', 'Customer requirements deleted successfully.');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customer Requirements"
        description="Capture customer material and finish preferences before sending a quotation."
        actions={
          <AppButton onClick={() => navigate('/questionnaire/new')}>
            <Plus className="h-4 w-4" />
            New Customer Requirements
          </AppButton>
        }
      />

      {records.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-slate-50/80 p-10 text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-[#8C6B38]/10">
            <ClipboardList className="h-8 w-8 text-[var(--primary)]" />
          </div>
          <h3 className="mb-1 text-lg font-semibold text-[var(--text)]">No customer requirements yet</h3>
          <p className="mb-4 text-sm text-[var(--text-muted)]">Create one to capture customer preferences for materials and finishes.</p>
          <AppButton onClick={() => navigate('/questionnaire/new')}>
            <Plus className="h-4 w-4" />
            New Customer Requirements
          </AppButton>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {records.map((rec) => (
            <PremiumCard key={rec.id} className="flex flex-col p-5">
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-[#8C6B38]/10 text-[var(--primary)]">
                <ClipboardList className="h-5 w-5" />
              </div>
              <h3 className="font-semibold text-[var(--text)]">{rec.title || 'Untitled Customer Requirements'}</h3>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                {rec.customerName || '—'}{rec.projectName ? ` · ${rec.projectName}` : ''}
              </p>
              <p className="mt-2 text-xs text-[var(--text-muted)]">Updated {formatDate(rec.updatedAt.slice(0, 10))}</p>
              <div className="mt-4 flex items-center gap-2 pt-3">
                <AppButton variant="secondary" onClick={() => navigate(`/questionnaire/${rec.id}/edit`)} className="flex-1 justify-center">
                  <FileEdit className="h-4 w-4" />
                  Edit
                </AppButton>
                <AppButton variant="danger" onClick={() => setDeleteId(rec.id)} className="!px-2.5 !py-2.5" aria-label="Delete customer requirements">
                  <Trash2 className="h-4 w-4" />
                </AppButton>
              </div>
            </PremiumCard>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={!!deleteId}
        title="Delete Customer Requirements?"
        message="This will permanently delete these customer requirements. This cannot be undone."
        danger
        confirmLabel="Delete customer requirements"
        onConfirm={handleDelete}
        onCancel={() => setDeleteId(null)}
      />
    </div>
  );
}

