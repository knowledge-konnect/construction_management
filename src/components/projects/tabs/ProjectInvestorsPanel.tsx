import ConfirmDialog from '@/components/ConfirmDialog';
import VoidReasonField from '@/components/VoidReasonField';
import DataTable, { CellText, RowActionButton, RowActions, type Column } from '@/components/ui/DataTable';
import { AppButton, EmptyState, Modal, PremiumCard, StatusPill } from '@/components/ui/DesignSystem';
import { useCompany } from '@/context/CompanyContext';
import { useToast } from '@/context/ToastContext';
import { formatDate, formatINR } from '@/lib/utils';
import { listParties, type PartyRecord } from '@/services/party.service';
import { getProject } from '@/services/project.service';
import { createInvestorContribution, createProjectInvestorResult, deleteInvestorContributionResult, deleteProjectInvestor, getContributionHistory, inviteProjectInvestor, listInvestorContributions, listProjectInvestors, revokeProjectInvestorAccess, updateInvestorContribution, updateProjectInvestor, type ContributionHistoryEvent, type InvestorContributionRecord, type ProjectInvestorRecord } from '@/services/projectCost.service';
import { ArrowUpRight, Ban, FileText, History, Link2, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Field, asInputDate, inputClass, parseNumber, parseOptionalNumber } from './shared';

// Investor contacts, shares and contributions are limited to owners and admins on the server, so staff get a notice
// instead of a panel that would only show an empty list.
export function ProjectInvestorsPanel({ projectId }: { projectId: string }) {
    const { company } = useCompany();
    if (company?.callerRole !== 'owner' && company?.callerRole !== 'admin') {
        return <p className="text-sm text-[var(--text-muted)]">Investor details are visible to company owners and admins only.</p>;
    }
    return <InvestorsPanelContent projectId={projectId} />;
}

function InvestorsPanelContent({ projectId }: { projectId: string }) {
    const { company } = useCompany();
    const canManageInvestors = company?.callerRole === 'owner' || company?.callerRole === 'admin';
    const [investors, setInvestors] = useState<ProjectInvestorRecord[]>([]);
    const [selectedInvestorId, setSelectedInvestorId] = useState('');
    const [contributions, setContributions] = useState<InvestorContributionRecord[]>([]);
    const [inviteLink, setInviteLink] = useState<{ url: string; expiresAt: string; name: string; email: string | null; phone: string | null } | null>(null);
    const [revokeAccessId, setRevokeAccessId] = useState<string | null>(null);
    const [showVoided, setShowVoided] = useState(false);
    const [historyFor, setHistoryFor] = useState<InvestorContributionRecord | null>(null);
    const [history, setHistory] = useState<ContributionHistoryEvent[] | null>(null);
    const [historyLoading, setHistoryLoading] = useState(false);
    const [contributionModalOpen, setContributionModalOpen] = useState(false);
    const [editingContribution, setEditingContribution] = useState<InvestorContributionRecord | null>(null);
    const [deleteContributionId, setDeleteContributionId] = useState<string | null>(null);
    const [contributionVoidReason, setContributionVoidReason] = useState('');
    const [loading, setLoading] = useState(true);
    const [linkModalOpen, setLinkModalOpen] = useState(false);
    const [termsModalOpen, setTermsModalOpen] = useState(false);
    const [editingTermsInvestor, setEditingTermsInvestor] = useState<ProjectInvestorRecord | null>(null);
    const [deleteId, setDeleteId] = useState<string | null>(null);
    const [savingLink, setSavingLink] = useState(false);
    const [savingTerms, setSavingTerms] = useState(false);
    const [savingContribution, setSavingContribution] = useState(false);
    const [availableInvestorContacts, setAvailableInvestorContacts] = useState<PartyRecord[]>([]);
    const [selectedContactId, setSelectedContactId] = useState('');
    const [contactSearch, setContactSearch] = useState('');
    const [linkForm, setLinkForm] = useState({
        investmentPercentage: '',
    });
    const [termsForm, setTermsForm] = useState({
        investmentPercentage: '',
        isActive: true,
    });
    const [projectContractValue, setProjectContractValue] = useState(0);
    const [contributionTotalsByInvestorId, setContributionTotalsByInvestorId] = useState<Record<string, number>>({});
    const [contributionForm, setContributionForm] = useState({
        investorId: '',
        amount: '',
        contributionDate: '',
        referenceNumber: '',
        notes: '',
    });
    const { push } = useToast();

    const refreshContributionTotals = async (rows: ProjectInvestorRecord[]) => {
        if (!rows.length) {
            setContributionTotalsByInvestorId({});
            return;
        }

        const totals = await Promise.all(rows.map(async (investor) => {
            const records = await listInvestorContributions(investor.id);
            return [
                investor.id,
                records.reduce((sum, row) => sum + Number(row.amount ?? 0), 0),
            ] as const;
        }));

        setContributionTotalsByInvestorId(
            totals.reduce<Record<string, number>>((acc, [investorId, amount]) => {
                acc[investorId] = amount;
                return acc;
            }, {}),
        );
    };

    const loadInvestors = async () => {
        setLoading(true);
        try {
            const [rows, project] = await Promise.all([
                listProjectInvestors(projectId),
                getProject(projectId),
            ]);

            setInvestors(rows);
            setProjectContractValue(Number(project?.contractAmount ?? 0));
            setSelectedInvestorId((prev) => {
                if (prev && rows.some((item) => item.id === prev)) return prev;
                return rows[0]?.id ?? '';
            });
            await refreshContributionTotals(rows);
        } finally {
            setLoading(false);
        }
    };

    const latestInvestorRef = useRef('');
    latestInvestorRef.current = selectedInvestorId;

    const loadContributions = async (investorId: string) => {
        if (!investorId) {
            setContributions([]);
            return;
        }
        const requested = investorId;
        const rows = await listInvestorContributions(investorId, canManageInvestors && showVoided);
        // Ignore a slow response for an investor that is no longer selected.
        if (requested === latestInvestorRef.current) setContributions(rows);
    };

    useEffect(() => {
        void loadInvestors();
    }, [projectId]);

    useEffect(() => {
        void loadContributions(selectedInvestorId);
    }, [selectedInvestorId, showVoided]);

    const handleInvite = async (investor: ProjectInvestorRecord) => {
        const result = await inviteProjectInvestor(investor.id);
        if (!result.ok) {
            push('error', result.error);
            return;
        }
        setInviteLink({ url: `${window.location.origin}/invite/${result.data.token}`, expiresAt: result.data.expiresAt, name: investor.name, email: investor.email ?? null, phone: investor.phone ?? null });
        await loadInvestors();
    };

    const handleRevokeAccess = async () => {
        if (!revokeAccessId) return;
        const result = await revokeProjectInvestorAccess(revokeAccessId);
        setRevokeAccessId(null);
        if (!result.ok) {
            push('error', result.error);
            return;
        }
        push('success', 'Portal access revoked.');
        await loadInvestors();
    };

    const openHistory = async (row: InvestorContributionRecord) => {
        setHistoryFor(row);
        setHistory(null);
        setHistoryLoading(true);
        const events = await getContributionHistory(row.id);
        setHistory(events);
        setHistoryLoading(false);
    };

    useEffect(() => {
        if (!linkModalOpen) return;

        let active = true;
        const loadInvestorContacts = async () => {
            const contacts = await listParties(undefined, 'investor', '', { activeOnly: true });
            if (!active) return;
            setAvailableInvestorContacts(contacts.filter((party) => party.isInvestor && party.isActive));
        };

        void loadInvestorContacts();
        return () => {
            active = false;
        };
    }, [linkModalOpen]);

    const filteredInvestorContacts = useMemo(() => {
        const term = contactSearch.trim().toLowerCase();
        return availableInvestorContacts.filter((party) => {
            if (!term) return true;
            return (
                party.name.toLowerCase().includes(term) ||
                (party.email ?? '').toLowerCase().includes(term) ||
                (party.mobile ?? '').toLowerCase().includes(term)
            );
        });
    }, [availableInvestorContacts, contactSearch]);

    const linkedPartyIds = useMemo(
        () => new Set(investors.map((investor) => investor.partyId).filter((id): id is string => Boolean(id))),
        [investors],
    );

    const linkableInvestorContacts = useMemo(
        () => filteredInvestorContacts.filter((party) => !linkedPartyIds.has(party.id)),
        [filteredInvestorContacts, linkedPartyIds],
    );

    const openLinkInvestor = () => {
        if (!canManageInvestors) {
            push('error', 'You do not have permission to link investors.');
            return;
        }
        setSelectedContactId('');
        setContactSearch('');
        setLinkForm({ investmentPercentage: '' });
        setLinkModalOpen(true);
    };

    const openEditTerms = (investor: ProjectInvestorRecord) => {
        if (!canManageInvestors) {
            push('error', 'You do not have permission to edit project investor terms.');
            return;
        }
        setEditingTermsInvestor(investor);
        setTermsForm({
            investmentPercentage: investor.investmentPercentage !== null && investor.investmentPercentage !== undefined ? String(investor.investmentPercentage) : '',
            isActive: investor.isActive,
        });
        setTermsModalOpen(true);
    };

    const handleLinkInvestor = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!canManageInvestors) {
            push('error', 'You do not have permission to link investors.');
            return;
        }
        if (!selectedContactId) {
            push('error', 'Select an existing investor from the Investors page.');
            return;
        }

        if (linkedPartyIds.has(selectedContactId)) {
            push('error', 'This investor contact is already attached to this project.');
            return;
        }

        const selectedInvestorContact = availableInvestorContacts.find((party) => party.id === selectedContactId);
        if (!selectedInvestorContact) {
            push('error', 'The selected investor contact is no longer available.');
            return;
        }

        const investmentPercentage = parseOptionalNumber(linkForm.investmentPercentage);
        if (investmentPercentage !== null && (investmentPercentage < 0 || investmentPercentage > 100)) {
            push('error', 'Share must be between 0 and 100.');
            return;
        }

        setSavingLink(true);
        const result = await createProjectInvestorResult({
            projectId,
            userId: null,
            partyId: selectedInvestorContact.id,
            name: selectedInvestorContact.name,
            email: selectedInvestorContact.email || null,
            phone: selectedInvestorContact.mobile || null,
            investmentPercentage,
            isActive: true,
            canViewFinancials: true,
            canApprovePayments: false,
            canViewClientReceipts: true,
        });
        setSavingLink(false);

        if (!result.ok) {
            push('error', result.error || 'Could not link this investor right now. Please try again.');
            return;
        }

        push('success', 'Investor linked to this project successfully.');
        setLinkModalOpen(false);
        setSelectedContactId('');
        setContactSearch('');
        await loadInvestors();
    };

    const handleSaveTerms = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!canManageInvestors) {
            push('error', 'You do not have permission to edit project investor terms.');
            return;
        }
        if (!editingTermsInvestor) return;

        const investmentPercentage = parseOptionalNumber(termsForm.investmentPercentage);
        if (investmentPercentage !== null && (investmentPercentage < 0 || investmentPercentage > 100)) {
            push('error', 'Share must be between 0 and 100.');
            return;
        }

        setSavingTerms(true);
        const result = await updateProjectInvestor(editingTermsInvestor.id, {
            investmentPercentage,
            isActive: termsForm.isActive,
        });
        setSavingTerms(false);

        if (!result) {
            push('error', 'Could not update project investor terms right now. Please try again.');
            return;
        }

        push('success', 'Project investor terms updated successfully.');
        setTermsModalOpen(false);
        setEditingTermsInvestor(null);
        await loadInvestors();
    };

    const handleDelete = async () => {
        if (!canManageInvestors) {
            push('error', 'You do not have permission to unlink investors.');
            return;
        }
        if (!deleteId) return;
        const ok = await deleteProjectInvestor(deleteId);
        setDeleteId(null);
        if (!ok) {
            push('error', 'Could not delete this investor right now. Please try again.');
            return;
        }
        push('success', 'Investor unlinked from this project successfully.');
        await loadInvestors();
    };

    const openContributionCreate = () => {
        if (!canManageInvestors) {
            push('error', 'You do not have permission to add contributions.');
            return;
        }
        if (!selectedInvestorId) {
            push('error', 'Select an investor first.');
            return;
        }
        setEditingContribution(null);
        setContributionForm({ investorId: selectedInvestorId, amount: '', contributionDate: '', referenceNumber: '', notes: '' });
        setContributionModalOpen(true);
    };

    const openContributionEdit = (row: InvestorContributionRecord) => {
        if (!canManageInvestors) {
            push('error', 'You do not have permission to edit contributions.');
            return;
        }
        setEditingContribution(row);
        setContributionForm({
            investorId: row.investorId,
            amount: String(row.amount ?? ''),
            contributionDate: asInputDate(row.contributionDate),
            referenceNumber: row.referenceNumber || '',
            notes: row.notes || '',
        });
        setContributionModalOpen(true);
    };

    const handleContributionSave = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!canManageInvestors) {
            push('error', 'You do not have permission to save contributions.');
            return;
        }
        if (!contributionForm.investorId) {
            push('error', 'Investor is required for contribution.');
            return;
        }

        const amount = parseNumber(contributionForm.amount);
        if (amount === null || amount <= 0) {
            push('error', 'Contribution amount must be greater than 0.');
            return;
        }

        setSavingContribution(true);
        const payload = {
            amount,
            contributionDate: contributionForm.contributionDate || null,
            referenceNumber: contributionForm.referenceNumber.trim() || null,
            notes: contributionForm.notes.trim() || null,
        };

        const result = editingContribution
            ? await updateInvestorContribution(editingContribution.id, payload)
            : await createInvestorContribution({ investorId: contributionForm.investorId, ...payload });

        setSavingContribution(false);


        if (!result) {
            push('error', editingContribution ? 'Could not update this contribution right now. Please try again.' : 'Could not add this contribution right now. Please try again.');
            return;
        }

        push('success', editingContribution ? 'Contribution updated successfully.' : 'Contribution added successfully.');
        setSelectedInvestorId(contributionForm.investorId);
        setContributionModalOpen(false);
        await loadInvestors();
        await loadContributions(contributionForm.investorId);
    };

    const handleContributionDelete = async () => {
        if (!canManageInvestors) {
            push('error', 'You do not have permission to cancel contributions.');
            return;
        }
        if (!deleteContributionId) return;
        if (!contributionVoidReason.trim()) {
            push('error', 'Enter a reason before cancelling this contribution.');
            return;
        }
        const result = await deleteInvestorContributionResult(deleteContributionId, contributionVoidReason.trim());
        setDeleteContributionId(null);
        setContributionVoidReason('');
        if (!result.ok) {
            push('error', 'Could not cancel this contribution right now. Please try again.');
            return;
        }
        push('success', 'Contribution cancelled. It no longer counts in investor funding.');
        await loadInvestors();
        await loadContributions(selectedInvestorId);
    };

    const selectedInvestor = investors.find((item) => item.id === selectedInvestorId) || null;
    const activeInvestors = investors.filter((item) => item.isActive);
    const agreedSharePercentage = activeInvestors.reduce((sum, item) => sum + Number(item.investmentPercentage ?? 0), 0);
    const agreedInvestmentAmount = projectContractValue > 0 ? (projectContractValue * agreedSharePercentage) / 100 : 0;
    const projectContributionTotal = Object.values(contributionTotalsByInvestorId).reduce((sum, amount) => sum + Number(amount ?? 0), 0);
    const contributionTotal = contributions.filter((row) => !row.voidedAt).reduce((sum, row) => sum + Number(row.amount ?? 0), 0);

    if (loading) return <div className="rounded-2xl border border-[var(--border)] bg-white p-6 text-sm text-[var(--text-muted)]">Loading investors...</div>;

    const contributionActionsColumn: Column<InvestorContributionRecord> = {
        key: 'actions',
        header: 'Actions',
        kind: 'actions',
        cell: (row) => (
            <RowActions>
                <RowActionButton label="History" icon={<History className="h-4 w-4" />} onClick={() => void openHistory(row)} />
                {row.voidedAt ? null : <RowActionButton label="Edit" icon={<Pencil className="h-4 w-4" />} onClick={() => openContributionEdit(row)} />}
                {row.voidedAt ? null : <RowActionButton label="Cancel" tone="danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => setDeleteContributionId(row.id)} />}
            </RowActions>
        ),
    };

    const investorActionsColumn: Column<ProjectInvestorRecord> = {
        key: 'actions',
        header: 'Actions',
        kind: 'actions',
        cell: (investor) => (
            <RowActions>
                {investor.isActive && investor.invitationStatus !== 'accepted' ? <RowActionButton label={investor.invitationStatus === 'pending' ? 'Resend invite' : 'Invite to portal'} icon={<Link2 className="h-4 w-4" />} onClick={() => void handleInvite(investor)} /> : null}
                {investor.isActive && investor.invitationStatus !== 'revoked' ? <RowActionButton label="Revoke access" tone="danger" icon={<Ban className="h-4 w-4" />} onClick={() => setRevokeAccessId(investor.id)} /> : null}
                <RowActionButton label="Edit" icon={<Pencil className="h-4 w-4" />} onClick={() => openEditTerms(investor)} />
                <RowActionButton label="Delete" tone="danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => setDeleteId(investor.id)} />
            </RowActions>
        ),
    };

    const contributionsColumns: Column<InvestorContributionRecord>[] = [
        { key: 'date', header: 'Date', cell: (row) => <CellText>{row.contributionDate ? formatDate(row.contributionDate) : '-'}</CellText> },
        { key: 'amount', header: 'Amount', align: 'right', cell: (row) => <span className="font-medium text-[var(--text)]">{formatINR(Number(row.amount ?? 0))}</span> },
        { key: 'reference', header: 'Reference', cell: (row) => <CellText>{row.referenceNumber || '-'}</CellText> },
        { key: 'notes', header: 'Notes', cell: (row) => <CellText>{row.notes || '-'}</CellText> },
        ...(showVoided ? [{ key: 'state', header: 'Status', cell: (row: InvestorContributionRecord) => <StatusPill label={row.voidedAt ? 'Cancelled' : 'Active'} tone={row.voidedAt ? 'neutral' : 'success'} /> }] : []),
        ...(canManageInvestors ? [contributionActionsColumn] : []),
    ];

    const investorsColumns: Column<ProjectInvestorRecord>[] = [
        { key: 'investor', header: 'Investor', cell: (investor) => <span className="font-medium text-[var(--text)]">{investor.name}</span> },
        { key: 'contact', header: 'Contact', cell: (investor) => <CellText>{investor.email || investor.phone || 'No contact'}</CellText> },
        { key: 'agreedshare', header: 'Agreed share', cell: (investor) => <CellText>{investor.investmentPercentage !== null && investor.investmentPercentage !== undefined ? `${Number(investor.investmentPercentage).toFixed(2)}%` : '-'}</CellText> },
        {
            key: 'agreedinvestment', header: 'Agreed investment', align: 'right', cell: (investor) => <CellText>{projectContractValue > 0 && investor.investmentPercentage !== null && investor.investmentPercentage !== undefined
                ? formatINR((projectContractValue * Number(investor.investmentPercentage)) / 100)
                : '-'}</CellText>
        },
        { key: 'status', header: 'Status', cell: (investor) => <StatusPill label={investor.isActive ? 'Active' : 'Inactive'} tone={investor.isActive ? 'success' : 'neutral'} /> },
        ...(canManageInvestors ? [{ key: 'portal', header: 'Portal access', cell: (investor: ProjectInvestorRecord) => {
            const expired = investor.invitationStatus === 'pending' && investor.invitationExpiresAt && new Date(investor.invitationExpiresAt).getTime() <= Date.now();
            const label = expired ? 'Invite expired' : investor.invitationStatus === 'pending' ? 'Invited' : investor.invitationStatus === 'accepted' ? 'Accepted' : investor.invitationStatus === 'revoked' ? 'Revoked' : investor.userId ? 'Linked' : 'Not invited';
            return <StatusPill label={label} tone={label === 'Accepted' || label === 'Linked' ? 'success' : 'neutral'} />;
        } }] : []),
        ...(canManageInvestors ? [investorActionsColumn] : []),
    ];

    return (
        <>
            <div className="grid gap-3 md:grid-cols-3">
                <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-3">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Linked investors</p>
                    <p className="mt-2 text-lg font-semibold text-[var(--text)]">{activeInvestors.length}</p>
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-3">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Agreed investment</p>
                    <p className="mt-2 text-lg font-semibold text-[var(--text)]">{formatINR(agreedInvestmentAmount)}</p>
                    <p className="mt-1 text-xs text-[var(--text-muted)]">Agreed share: {agreedSharePercentage.toFixed(2)}%</p>
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-3">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Actual contributions</p>
                    <p className="mt-2 text-lg font-semibold text-[var(--text)]">{formatINR(projectContributionTotal)}</p>
                </div>
            </div>

            <PremiumCard className="p-5">
                <div className="flex items-center justify-between gap-3">
                    <div>
                        <p className="text-base font-semibold text-[var(--text)]">Investors</p>
                        <p className="mt-1 text-sm text-[var(--text-muted)]">Link existing investor contacts to this project and maintain project-specific terms.</p>
                    </div>
                    <div className="flex items-center gap-2">
                        <a href="/investors" className="inline-flex items-center gap-2 rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-soft)]">
                            <ArrowUpRight className="h-4 w-4" />
                            Open Investors
                        </a>
                        {canManageInvestors ? <AppButton variant="primary" onClick={openLinkInvestor}><Plus className="h-4 w-4" /> Link investor</AppButton> : null}
                    </div>
                </div>
                {investors.length === 0 ? (
                    <div className="mt-4"><EmptyState icon={<Users className="h-5 w-5" />} title="No investors linked" description="Link an existing investor from the Investors page to track project-level share and contributions." /></div>
                ) : (
                    <DataTable className="mt-4" caption="Investors" columns={investorsColumns} rows={investors} rowKey={(investor) => String(investor.id)} />
                )}
            </PremiumCard>

            <PremiumCard className="p-5">
                <div className="flex items-center justify-between gap-3">
                    <div>
                        <p className="text-base font-semibold text-[var(--text)]">Investor contributions</p>
                        <p className="mt-1 text-sm text-[var(--text-muted)]">Track contribution history and capital inflow by investor.</p>
                    </div>
                    <div className="flex items-center gap-2">
                        {canManageInvestors ? (
                            <label className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                                <input type="checkbox" checked={showVoided} onChange={(event) => setShowVoided(event.target.checked)} /> Show cancelled
                            </label>
                        ) : null}
                        {canManageInvestors ? <AppButton variant="primary" onClick={openContributionCreate}><Plus className="h-4 w-4" /> Add contribution</AppButton> : null}
                    </div>
                </div>

                {!selectedInvestor ? (
                    <div className="mt-4"><EmptyState icon={<Users className="h-5 w-5" />} title="No investor selected" description="Choose an investor to view and manage contribution records." /></div>
                ) : contributions.length === 0 ? (
                    <div className="mt-4">
                        <EmptyState icon={<FileText className="h-5 w-5" />} title="No contributions added" description="Record contributions from this investor to build the funding ledger." />
                    </div>
                ) : (
                    <>
                        <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-4 py-3 text-sm text-[var(--text-secondary)]">
                            <span className="font-medium text-[var(--text)]">{selectedInvestor.name}</span> total contribution: <span className="font-semibold text-[var(--text)]">{formatINR(contributionTotal)}</span>
                        </div>
                        <DataTable className="mt-4" caption="Contributions" columns={contributionsColumns} rows={contributions} rowKey={(row) => String(row.id)} />
                    </>
                )}
            </PremiumCard>

            {canManageInvestors && linkModalOpen && (
                <Modal eyebrow="Investor" title="Link existing investor" onClose={() => setLinkModalOpen(false)} size="lg">
                    <form onSubmit={handleLinkInvestor} className="space-y-4">
                        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-3">
                            <span className="text-sm font-medium text-[var(--text)]">Select investor from company master</span>
                            <input
                                value={contactSearch}
                                onChange={(event) => setContactSearch(event.target.value)}
                                placeholder="Search investor contacts by name or phone"
                                className={`${inputClass} mb-2`}
                            />
                            {linkableInvestorContacts.length === 0 ? (
                                <div className="rounded-lg border border-dashed border-[var(--border)] bg-white px-3 py-2 text-sm text-[var(--text-muted)]">
                                    No unlinked active investor contacts are available.
                                </div>
                            ) : (
                                <select
                                    value={selectedContactId}
                                    onChange={(event) => setSelectedContactId(event.target.value)}
                                    className={inputClass}
                                >
                                    <option value="">Select an investor</option>
                                    {linkableInvestorContacts.map((party) => (
                                        <option key={party.id} value={party.id}>
                                            {party.name}{party.email ? ` • ${party.email}` : ''}{party.mobile ? ` • ${party.mobile}` : ''}
                                        </option>
                                    ))}
                                </select>
                            )}
                        </div>

                        <div className="grid gap-3 md:grid-cols-1">
                            <Field label="Agreed share % for this project">
                                <input type="number" min="0" max="100" step="0.01" className={inputClass} value={linkForm.investmentPercentage} onChange={(event) => setLinkForm((prev) => ({ ...prev, investmentPercentage: event.target.value }))} placeholder="Optional" />
                            </Field>
                        </div>

                        <div className="flex justify-end gap-2 pt-1">
                            <AppButton variant="secondary" onClick={() => setLinkModalOpen(false)}>Cancel</AppButton>
                            <AppButton type="submit" disabled={savingLink}>{savingLink ? 'Linking...' : 'Link investor'}</AppButton>
                        </div>
                    </form>
                </Modal>
            )}

            {canManageInvestors && termsModalOpen && editingTermsInvestor && (
                <Modal eyebrow="Project investor terms" title="Update project-specific terms" onClose={() => setTermsModalOpen(false)} size="lg">
                    <form onSubmit={handleSaveTerms} className="space-y-4">
                        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2 text-sm text-[var(--text-secondary)]">
                            <span className="font-medium">Investor:</span> {editingTermsInvestor.name}
                        </div>
                        <div className="grid gap-3 md:grid-cols-2">
                            <Field label="Agreed share %">
                                <input type="number" min="0" max="100" step="0.01" className={inputClass} value={termsForm.investmentPercentage} onChange={(event) => setTermsForm((prev) => ({ ...prev, investmentPercentage: event.target.value }))} />
                            </Field>
                            <label className="inline-flex items-center gap-2 text-sm text-[var(--text-secondary)] pt-8">
                                <input type="checkbox" checked={termsForm.isActive} onChange={(event) => setTermsForm((prev) => ({ ...prev, isActive: event.target.checked }))} />
                                Active for this project
                            </label>
                        </div>

                        <div className="flex justify-end gap-2 pt-1">
                            <AppButton variant="secondary" onClick={() => setTermsModalOpen(false)}>Cancel</AppButton>
                            <AppButton type="submit" disabled={savingTerms}>{savingTerms ? 'Saving...' : 'Save terms'}</AppButton>
                        </div>
                    </form>
                </Modal>
            )}

            <ConfirmDialog
                open={canManageInvestors && !!deleteId}
                title="Unlink investor?"
                message="This removes the investor from this project while keeping the master profile in the Investors page."
                danger
                confirmLabel="Unlink investor"
                onConfirm={handleDelete}
                onCancel={() => setDeleteId(null)}
            />

            {canManageInvestors && inviteLink && (
                <Modal eyebrow="Investor" title={`Invitation for ${inviteLink.name}`} onClose={() => setInviteLink(null)} size="lg">
                    <div className="space-y-3 text-sm text-[var(--text-secondary)]">
                        <p>Send this link to the investor, and ask them to sign up or sign in with <span className="font-medium text-[var(--text)]">{inviteLink.email ?? 'the email on their record'}</span>. It works once, only for the email address on their record, and expires on {formatDate(inviteLink.expiresAt)}. It will not be shown again.</p>
                        <input readOnly className={inputClass} value={inviteLink.url} onFocus={(event) => event.currentTarget.select()} />
                        <div className="flex justify-end gap-2">
                            <AppButton variant="secondary" onClick={() => setInviteLink(null)}>Close</AppButton>
                            <AppButton variant="secondary" onClick={() => window.open(whatsAppShareUrl(inviteLink, company?.settings?.companyName), '_blank', 'noopener,noreferrer')}>Share on WhatsApp</AppButton>
                            <AppButton variant="primary" onClick={() => { void (navigator.clipboard?.writeText(inviteLink.url) ?? Promise.reject(new Error('no clipboard'))).then(() => push('success', 'Invitation link copied.'), () => push('error', 'Could not copy automatically. Select the link above and copy it.')); }}>Copy link</AppButton>
                        </div>
                    </div>
                </Modal>
            )}

            <ConfirmDialog
                open={canManageInvestors && !!revokeAccessId}
                title="Revoke portal access?"
                message="The investor can no longer open this project in their portal. Contributions and records are kept, and you can invite them again later."
                danger
                confirmLabel="Revoke access"
                onConfirm={handleRevokeAccess}
                onCancel={() => setRevokeAccessId(null)}
            />

            {canManageInvestors && historyFor && (
                <Modal eyebrow="Contribution" title="Contribution history" onClose={() => setHistoryFor(null)} size="lg">
                    <ContributionHistory loading={historyLoading} events={history} />
                </Modal>
            )}

            {canManageInvestors && contributionModalOpen && (
                <Modal eyebrow="Contribution" title={editingContribution ? 'Edit contribution' : 'Add contribution'} onClose={() => setContributionModalOpen(false)} size="lg">
                    <form onSubmit={handleContributionSave} className="space-y-4">
                        <div className="grid gap-3 md:grid-cols-2">
                            <Field label="Investor" required>
                                <select className={inputClass} value={contributionForm.investorId} onChange={(event) => setContributionForm((prev) => ({ ...prev, investorId: event.target.value }))}>
                                    <option value="">Select investor</option>
                                    {activeInvestors.map((investor) => (
                                        <option key={investor.id} value={investor.id}>{investor.name}</option>
                                    ))}
                                </select>
                            </Field>
                            <Field label="Amount" required>
                                <input type="number" min="0" step="0.01" className={inputClass} value={contributionForm.amount} onChange={(event) => setContributionForm((prev) => ({ ...prev, amount: event.target.value }))} />
                            </Field>
                            <Field label="Contribution date">
                                <input type="date" className={inputClass} value={contributionForm.contributionDate} onChange={(event) => setContributionForm((prev) => ({ ...prev, contributionDate: event.target.value }))} />
                            </Field>
                            <Field label="Reference number">
                                <input className={inputClass} value={contributionForm.referenceNumber} onChange={(event) => setContributionForm((prev) => ({ ...prev, referenceNumber: event.target.value }))} />
                            </Field>
                            <Field label="Notes">
                                <textarea className={`${inputClass} min-h-[96px]`} value={contributionForm.notes} onChange={(event) => setContributionForm((prev) => ({ ...prev, notes: event.target.value }))} />
                            </Field>
                        </div>

                        <div className="flex justify-end gap-2 pt-1">
                            <AppButton variant="secondary" onClick={() => setContributionModalOpen(false)}>Cancel</AppButton>
                            <AppButton type="submit" disabled={savingContribution}>{savingContribution ? 'Saving...' : editingContribution ? 'Save changes' : 'Add contribution'}</AppButton>
                        </div>
                    </form>
                </Modal>
            )}

            <ConfirmDialog
                open={canManageInvestors && !!deleteContributionId}
                title="Cancel contribution?"
                message={(
                    <>
                        <p>The contribution stops counting in investor funding and disappears from the investor's portal. It is kept in your records with the reason.</p>
                        <VoidReasonField value={contributionVoidReason} onChange={setContributionVoidReason} />
                    </>
                )}
                danger
                confirmLabel="Cancel contribution" cancelLabel="Keep contribution"
                onConfirm={handleContributionDelete}
                onCancel={() => { setDeleteContributionId(null); setContributionVoidReason(''); }}
            />
        </>
    );
}

const FIELD_LABELS = { amount: 'Amount', contributionDate: 'Date', referenceNumber: 'Reference', notes: 'Notes' } as const;

function formatHistoryValue(field: keyof typeof FIELD_LABELS, value: string | number | null) {
    if (value === null || value === '') return '-';
    if (field === 'amount') return formatINR(Number(value));
    if (field === 'contributionDate') return formatDate(String(value));
    return String(value);
}

function ContributionHistory({ loading, events }: { loading: boolean; events: ContributionHistoryEvent[] | null }) {
    if (loading) return <p className="text-sm text-[var(--text-muted)]">Loading history...</p>;
    if (!events) return <p className="text-sm text-[var(--danger)]">Could not load the history. Please try again.</p>;
    return (
        <ol className="space-y-3">
            {events.map((event, index) => (
                <li key={index} className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-4 py-3 text-sm">
                    <p className="font-medium text-[var(--text)]">
                        {event.type === 'created' ? 'Recorded' : event.type === 'edited' ? 'Edited' : 'Cancelled'}
                        <span className="font-normal text-[var(--text-muted)]"> · {event.by ?? 'Unknown'} · {event.at ? new Date(event.at).toLocaleString() : '-'}</span>
                    </p>
                    {event.changes?.map((change) => (
                        <p key={change.field} className="mt-1 text-[var(--text-secondary)]">{FIELD_LABELS[change.field]}: {formatHistoryValue(change.field, change.from)} → {formatHistoryValue(change.field, change.to)}</p>
                    ))}
                    {event.type === 'voided' ? <p className="mt-1 text-[var(--text-secondary)]">Reason: {event.reason || '-'}</p> : null}
                </li>
            ))}
        </ol>
    );
}

/** A WhatsApp message with the link prefilled. The admin still presses Send; nothing is sent automatically. */
function whatsAppShareUrl(invite: { url: string; expiresAt: string; name: string; email: string | null; phone: string | null }, companyName?: string | null) {
    const message = [
        `Hello ${invite.name},`,
        `${companyName ? `${companyName} has` : 'You have been'} invited you to follow your investment in the Builder Docs investor portal.`,
        `Open this link: ${invite.url}`,
        invite.email ? `Sign up or sign in with this email: ${invite.email}` : 'Sign up or sign in with the email address we have for you.',
        `The link works once and expires on ${formatDate(invite.expiresAt)}. Please do not forward it.`,
    ].join('\n');
    const digits = (invite.phone ?? '').replace(/\D/g, '');
    const number = digits.length === 10 ? `91${digits}` : digits.length >= 11 && digits.length <= 15 ? digits : '';
    return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}
