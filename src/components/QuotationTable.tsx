import ConfirmDialog from '@/components/ConfirmDialog';
import { DocumentGenerationLoader } from '@/components/loading/Loaders';
import StatusBadge from '@/components/StatusBadge';
import DataTable, { CellText, RowActionButton, RowActions, type Column } from '@/components/ui/DataTable';
import { AppButton, EmptyState, StatCard } from '@/components/ui/DesignSystem';
import { useAuth } from '@/context/AuthContext';
import { useCompany } from '@/context/CompanyContext';
import { useToast } from '@/context/ToastContext';
import { QUOTATION_STATUSES } from '@/lib/constants';
import type { Quotation, QuotationStatus } from '@/lib/models';
import { allowedNextStatuses, isQuotationExpired, todayInIndia } from '@/lib/quotationStatus';
import { formatDate, formatINR } from '@/lib/utils';
import { deleteDocumentResult, fetchLatestFromServer, saveDocument } from '@/services/document.service';
import { listProjects } from '@/services/project.service';
import { Copy, Eye, FileDown, FileText, FolderOpen, FolderPlus, Loader2, MessageCircle, Pencil, PenLine, Plus, Search, Send, Settings, Trash2 } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { v4 as uuid } from 'uuid';

const PdfPreviewModal = lazy(() => import('@/components/quotation/PdfPreviewModal'));

interface Props {
  quotations: Quotation[];
  onRefresh: () => void;
  /** The next step after an accepted quotation is its project. */
  onAccepted?: (quotationId: string) => void;
  showCreate?: boolean;
  canCreate?: boolean;
}

// Dot colour for each status in the count row under the KPI cards.
const STATUS_DOT: Record<string, string> = {
  DRAFT: 'bg-[var(--text-subtle)]',
  GENERATED: 'bg-[var(--info)]',
  SENT: 'bg-[var(--warning)]',
  ACCEPTED: 'bg-[var(--success)]',
  REJECTED: 'bg-[var(--danger)]',
  EXPIRED: 'bg-[var(--chart-5)]',
};

// Shared look for the search box and the three dropdowns.
const controlClass =
  'rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-3 text-sm text-[var(--text)] focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--ring)]';

export default function QuotationTable({ quotations, onRefresh, onAccepted, showCreate = true, canCreate = true }: Props) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { push } = useToast();
  const { company } = useCompany();
  const { user } = useAuth();
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [previewQuotation, setPreviewQuotation] = useState<Quotation | null>(null);
  const [search, setSearch] = useState(searchParams.get('search') ?? '');
  const [statusFilter, setStatusFilter] = useState('All');
  const [typeFilter, setTypeFilter] = useState('All');
  const [sortBy, setSortBy] = useState('updated');
  const [generatingPdfId, setGeneratingPdfId] = useState<string | null>(null);
  const [statusUpdatingId, setStatusUpdatingId] = useState<string | null>(null);
  const [projectBySource, setProjectBySource] = useState<Map<string, string>>(new Map());

  useEffect(() => {
    let active = true;
    void listProjects().then((rows) => {
      if (!active) return;
      const map = new Map<string, string>();
      for (const row of rows) if (row.sourceDocumentId) map.set(row.sourceDocumentId, row.id);
      setProjectBySource(map);
    });
    return () => { active = false; };
  }, []);
  const statusChangesInFlight = useRef(new Set<string>());
  const [deleting, setDeleting] = useState(false);
  // Accepting asks for a date and an optional note; rejecting asks for a reason.
  const [statusDialog, setStatusDialog] = useState<{ quotation: Quotation; status: 'ACCEPTED' | 'REJECTED'; date: string; note: string } | null>(null);
  // Expiry is worked out when the list is drawn (India time); the stored status is not changed.
  const today = todayInIndia();
  const effectiveStatus = (q: Quotation): QuotationStatus => (isQuotationExpired(q.status, q.validUntil, today) ? 'EXPIRED' : q.status);
  const isManager = company?.callerRole === 'owner' || company?.callerRole === 'admin';
  const [page, setPage] = useState(1);

  useEffect(() => {
    const nextSearch = searchParams.get('search') ?? '';
    setSearch(nextSearch);
  }, [searchParams]);

  const handleSearchChange = (value: string) => {
    setSearch(value);
    if (value.trim()) {
      setSearchParams({ search: value.trim() }, { replace: true });
      return;
    }
    setSearchParams({}, { replace: true });
  };

  const settings = company?.settings;

  const filtered = useMemo(() => {
    let list = [...quotations];
    if (search.trim()) {
      const s = search.toLowerCase();
      list = list.filter(
        (q) =>
          q.quotationNumber.toLowerCase().includes(s) ||
          q.customer.name.toLowerCase().includes(s) ||
          q.project.name.toLowerCase().includes(s) ||
          q.customer.mobile.includes(s),
      );
    }
    if (statusFilter !== 'All') list = list.filter((q) => effectiveStatus(q) === statusFilter);
    if (typeFilter !== 'All') list = list.filter((q) => q.project.projectType === typeFilter);
    switch (sortBy) {
      case 'updated': list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)); break;
      case 'newest': list.sort((a, b) => b.createdAt.localeCompare(a.createdAt)); break;
      case 'oldest': list.sort((a, b) => a.createdAt.localeCompare(b.createdAt)); break;
      case 'amount-high': list.sort((a, b) => b.grandTotal - a.grandTotal); break;
      case 'amount-low': list.sort((a, b) => a.grandTotal - b.grandTotal); break;
    }
    return list;
  }, [quotations, search, statusFilter, typeFilter, sortBy, today]);

  const handleDuplicate = async (q: Quotation) => {
    if (!company || !user) return;
    const copy: Quotation = {
      ...q,
      id: uuid(),
      quotationNumber: '', // the server allocates the number on save
      revisionOf: null, // a duplicate is a new quotation, not a revision
      revisionNumber: 1,
      acceptedAt: null,
      statusNote: '',
      status: 'DRAFT',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      generatedAt: null,
    };
    const result = await saveDocument(copy, company.companyId, user.id);
    if (!result.ok) {
      push('error', 'We could not duplicate this quotation right now. Please try again.');
      return;
    }
    push('success', 'Quotation duplicated successfully. A new draft copy is ready for editing.');
    onRefresh();
  };

  const handleDownload = async (q: Quotation) => {
    if (!settings) return;
    try {
      const { downloadQuotationPDF } = await import('@/lib/pdf');
      await downloadQuotationPDF(q, settings);
      push('success', 'Quotation PDF downloaded successfully.');
    } catch (e) {
      push('error', 'We could not generate the PDF right now. Please try again.');
    }
  };

  const handleWhatsAppShare = (q: Quotation) => {
    const message = [
      `Quotation: ${q.quotationNumber}`,
      `Customer: ${q.customer.name || '-'}`,
      `Project: ${q.project.name || '-'}`,
      `Amount: ${formatINR(q.grandTotal)}`,
      `Status: ${q.status}`,
    ].join('\n');

    const mobileDigits = (q.customer.mobile || '').replace(/\D/g, '');
    const phone = mobileDigits.length === 10 ? `91${mobileDigits}` : mobileDigits;
    const href = phone ? `https://wa.me/${phone}?text=${encodeURIComponent(message)}` : `https://wa.me/?text=${encodeURIComponent(message)}`;
    window.open(href, '_blank', 'noopener,noreferrer');
  };

  const handleDelete = async () => {
    if (!deleteId || deleting) return;
    setDeleting(true);
    const result = await deleteDocumentResult(deleteId, company?.companyId);
    setDeleteId(null);
    setDeleting(false);
    if (!result.ok) {
      // A quotation that is the source of a project is refused with a specific reason; show it.
      push('error', result.error || 'We could not delete this quotation right now. Please try again.');
      return;
    }
    push('success', 'Quotation deleted successfully.');
    onRefresh();
  };

  const requestStatusChange = (q: Quotation, status: QuotationStatus) => {
    if (status === 'ACCEPTED' || status === 'REJECTED') {
      setStatusDialog({ quotation: q, status, date: today, note: '' });
      return;
    }
    void handleStatusChange(q, status);
  };

  const confirmStatusDialog = () => {
    if (!statusDialog) return;
    const note = statusDialog.note.trim();
    if (statusDialog.status === 'REJECTED' && !note) {
      push('error', 'Enter a reason for rejecting the quotation.');
      return;
    }
    if (statusDialog.status === 'ACCEPTED' && isQuotationExpired(statusDialog.quotation.status, statusDialog.quotation.validUntil, today) && !note) {
      push('error', 'This quotation has expired. Add a note explaining why it is being accepted.');
      return;
    }
    const { quotation, status, date } = statusDialog;
    setStatusDialog(null);
    void handleStatusChange(quotation, status, { acceptedAt: status === 'ACCEPTED' ? date : null, statusNote: note });
  };

  const handleStatusChange = async (q: Quotation, status: QuotationStatus, details?: { acceptedAt: string | null; statusNote: string }) => {
    if (!company || !user) return;
    // Ignore a second change for the same quotation while the first is still being saved.
    if (statusChangesInFlight.current.has(q.id)) return;
    statusChangesInFlight.current.add(q.id);
    setStatusUpdatingId(q.id);
    try {
      // The list can be out of date: this quotation may have been saved in the editor, or in another
      // tab, since the list loaded. Read the current server copy and change only its status.
      const latest = await fetchLatestFromServer(q.id);
      if (!latest) {
        push('error', 'We could not load the latest version of this quotation. Please refresh and try again.');
        return;
      }
      if (latest.status === status) {
        onRefresh();
        return;
      }
      const updated: Quotation = {
        ...latest,
        status,
        acceptedAt: details?.acceptedAt ?? null,
        statusNote: details?.statusNote ?? '',
        updatedAt: new Date().toISOString(),
      };
      const result = await saveDocument(updated, company.companyId, user.id);
      if (!result.ok) {
        if (result.code === 'VERSION_CONFLICT') {
          // Not retried: the list is refreshed so the user can see the current state first.
          push('error', 'This quotation was changed while you were updating its status. The list has been refreshed. Please check it and try again.');
          onRefresh();
          return;
        }
        push('error', result.error || 'We could not update quotation status right now. Please try again.');
        return;
      }
      push('success', `Marked as ${QUOTATION_STATUSES.find((s) => s.value === status)?.label ?? status}.`);
      onRefresh();
      if (status === 'ACCEPTED') onAccepted?.(q.id);
    } finally {
      statusChangesInFlight.current.delete(q.id);
      setStatusUpdatingId(null);
    }
  };

  const statusCounts = useMemo(() => {
    return QUOTATION_STATUSES.reduce((acc, status) => {
      acc[status.value] = quotations.filter((q) => effectiveStatus(q) === status.value).length;
      return acc;
    }, {} as Record<string, number>);
  }, [quotations, today]);

  const projectTypeOptions = useMemo(() => {
    const values = Array.from(new Set(quotations.map((q) => q.project.projectType).filter(Boolean)));
    return values.sort((a, b) => a.localeCompare(b));
  }, [quotations]);

  // Rows arrive already ordered by the "sort by" dropdown above, so the column headers are not sortable here.
  const columns: Column<Quotation>[] = [
    {
      key: 'number',
      header: 'Quotation no.',
      cell: (q) => (
        <span className="font-medium text-[var(--primary)]">
          {q.quotationNumber}
          {(q.revisionNumber ?? 1) > 1 && <span className="ml-2 rounded-full bg-[var(--surface-muted,#eef)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]">Rev {q.revisionNumber}</span>}
        </span>
      ),
    },
    { key: 'customer', header: 'Customer', cell: (q) => <CellText>{q.customer.name}</CellText> },
    { key: 'project', header: 'Project', cell: (q) => <CellText>{q.project.name}</CellText> },
    { key: 'type', header: 'Type', cell: (q) => <CellText muted>{q.project.projectType}</CellText> },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      cell: (q) => <span className="font-semibold text-[var(--text)]">{formatINR(q.grandTotal)}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      cell: (q) => (
        <div className="relative inline-flex min-h-[40px] items-center md:min-h-0">
          {statusUpdatingId === q.id ? (
            <span role="status" className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-soft)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              Updating status…
            </span>
          ) : (
            <button type="button" className="focus:outline-none" title="Click to change status" aria-label="Click to change status" tabIndex={-1}>
              <StatusBadge status={effectiveStatus(q)} />
            </button>
          )}
          <select
            value={q.status}
            onChange={(e) => requestStatusChange(q, e.target.value as QuotationStatus)}
            disabled={statusUpdatingId === q.id}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-wait"
            aria-label={`Change status for ${q.quotationNumber}`}
          >
            {QUOTATION_STATUSES
              .filter((s) => s.value === q.status || allowedNextStatuses(q.status, isManager).includes(s.value))
              .map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </div>
      ),
    },
    { key: 'updated', header: 'Updated', cell: (q) => <CellText>{formatDate(q.updatedAt)}</CellText> },
    {
      key: 'actions',
      header: 'Actions',
      kind: 'actions',
      cell: (q) => (
        <RowActions>
          <RowActionButton label="Edit quotation" icon={<Pencil className="h-4 w-4" />} onClick={() => navigate(`/quotations/${q.id}/edit`)} />
          {q.status === 'ACCEPTED' && projectBySource.has(q.id) && (
            <RowActionButton label="Open project" icon={<FolderOpen className="h-4 w-4" />} onClick={() => navigate(`/projects/${projectBySource.get(q.id)}`)} />
          )}
          {q.status === 'ACCEPTED' && !projectBySource.has(q.id) && (
            <RowActionButton label="Create project" icon={<FolderPlus className="h-4 w-4" />} onClick={() => navigate(`/projects/new?quotationId=${encodeURIComponent(q.id)}`)} />
          )}
          <RowActionButton label="Preview PDF" icon={<Eye className="h-4 w-4" />} onClick={() => setPreviewQuotation(q)} />
          <RowActionButton label="Download PDF" icon={<FileDown className="h-4 w-4" />} onClick={() => void handleDownload(q)} />
          <RowActionButton label="Share on WhatsApp" icon={<MessageCircle className="h-4 w-4" />} onClick={() => handleWhatsAppShare(q)} />
          <RowActionButton label="Duplicate quotation" icon={<Copy className="h-4 w-4" />} onClick={() => handleDuplicate(q)} />
          <RowActionButton label="Delete quotation" tone="danger" icon={<Trash2 className="h-4 w-4" />} disabled={deleting} onClick={() => setDeleteId(q.id)} />
        </RowActions>
      ),
    },
  ];

  return (
    <div>
      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Total"
          value={quotations.length}
          icon={<FileText className="h-5 w-5" />}
          iconTone="bg-[var(--success-soft)] text-[var(--success)]"
        />
        <StatCard
          label="Generated"
          value={statusCounts.GENERATED ?? 0}
          icon={<Settings className="h-5 w-5" />}
          iconTone="bg-[var(--info-soft)] text-[var(--info)]"
        />
        <StatCard
          label="Sent"
          value={statusCounts.SENT ?? 0}
          icon={<Send className="h-5 w-5" />}
          iconTone="bg-[var(--warning-soft)] text-[var(--warning)]"
        />
        <StatCard
          label="Draft"
          value={statusCounts.DRAFT ?? 0}
          icon={<PenLine className="h-5 w-5" />}
          iconTone="bg-[var(--success-soft)] text-[var(--success)]"
        />
      </div>

      <div className="mb-5 flex flex-wrap items-center gap-x-7 gap-y-2 border-b border-[var(--border)] pb-5">
        {QUOTATION_STATUSES.map((status) => (
          <div key={status.value} className="inline-flex items-center gap-2 text-sm">
            <span className={`h-2.5 w-2.5 rounded-full ${STATUS_DOT[status.value] ?? 'bg-[var(--text-subtle)]'}`} aria-hidden="true" />
            <span className="font-medium text-[var(--text-secondary)]">{status.label}</span>
            <span className="tabular-nums text-[var(--text-muted)]">{statusCounts[status.value] ?? 0}</span>
          </div>
        ))}
      </div>

      {generatingPdfId && (
        <div className="mb-4">
          <DocumentGenerationLoader label="Generating quotation PDF…" />
        </div>
      )}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <label className="relative block min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={search}
            onChange={(e) => handleSearchChange(e.target.value)}
            placeholder="Search quotation, customer, project, or mobile…"
            className={`${controlClass} w-full pl-10 placeholder:text-[var(--text-subtle)]`}
          />
        </label>
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={controlClass}>
            <option value="All">All Status</option>
            {QUOTATION_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className={controlClass}>
            <option value="All">All Types</option>
            {projectTypeOptions.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} className={controlClass}>
            <option value="updated">Recently Updated</option>
            <option value="newest">Newest</option>
            <option value="oldest">Oldest</option>
            <option value="amount-high">Amount: High to Low</option>
            <option value="amount-low">Amount: Low to High</option>
          </select>
        </div>
      </div>

      <div className="mt-6">
        {quotations.length === 0 ? (
          <EmptyState
            icon={<FileText />}
            title="No quotations yet"
            description="Create your first quotation to start tracking customer work and project value."
            action={
              showCreate && canCreate ? (
                <AppButton onClick={() => navigate('/quotations/new')}>
                  <Plus className="h-4 w-4" /> Create Quotation
                </AppButton>
              ) : undefined
            }
          />
        ) : (
          <DataTable
            className="table-tight"
            caption="Quotations"
            columns={columns}
            rows={filtered}
            rowKey={(q) => q.id}
            rowTone={(q) => (q.status === 'ACCEPTED' ? 'success' : undefined)}
            pagination={{ page, pageSize: 10, onPageChange: setPage }}
            empty={{
              icon: <FileText className="h-5 w-5" />,
              title: 'No quotations match your filters',
              description: 'Try a broader search or change the status/type view.',
            }}
          />
        )}
      </div>

      <ConfirmDialog
        open={!!statusDialog}
        title={statusDialog?.status === 'ACCEPTED' ? 'Mark quotation as accepted?' : 'Mark quotation as rejected?'}
        message={statusDialog && (
          <div className="space-y-3 text-left">
            {statusDialog.status === 'ACCEPTED' && isQuotationExpired(statusDialog.quotation.status, statusDialog.quotation.validUntil, today) && (
              <p className="rounded-lg border border-[var(--warning)] p-2 text-sm text-[var(--text)]">
                This quotation expired on {formatDate(statusDialog.quotation.validUntil)}. A note is required to accept it.
              </p>
            )}
            {statusDialog.status === 'ACCEPTED' && (
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-[var(--text)]">Accepted on</span>
                <input type="date" value={statusDialog.date} onChange={(e) => setStatusDialog({ ...statusDialog, date: e.target.value })} className="input-shell w-full rounded-lg" />
              </label>
            )}
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-[var(--text)]">{statusDialog.status === 'ACCEPTED' ? (isQuotationExpired(statusDialog.quotation.status, statusDialog.quotation.validUntil, today) ? 'Note (required)' : 'Note (optional)') : 'Reason for rejection'}</span>
              <textarea rows={3} value={statusDialog.note} onChange={(e) => setStatusDialog({ ...statusDialog, note: e.target.value })} className="input-shell w-full rounded-lg" />
            </label>
          </div>
        )}
        confirmLabel={statusDialog?.status === 'ACCEPTED' ? 'Mark accepted' : 'Mark rejected'}
        danger={statusDialog?.status === 'REJECTED'}
        onConfirm={confirmStatusDialog}
        onCancel={() => setStatusDialog(null)}
      />
      <ConfirmDialog
        open={!!deleteId}
        title="Delete quotation?"
        message="This will remove the quotation from your active list and hide it from search and reports."
        danger
        confirmLabel={deleting ? 'Deleting…' : 'Delete quotation'}
        onConfirm={handleDelete}
        onCancel={() => setDeleteId(null)}
      />

      {previewQuotation && settings && (
        <Suspense fallback={<DocumentGenerationLoader label="Loading PDF preview…" />}>
          <PdfPreviewModal
            quotation={previewQuotation}
            settings={settings}
            onClose={() => setPreviewQuotation(null)}
          />
        </Suspense>
      )}
    </div>
  );
}
