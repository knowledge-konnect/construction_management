import { AppButton, PremiumCard } from '@/components/ui/DesignSystem';
import { useCompany } from '@/context/CompanyContext';
import { missingPdfDetails, type PdfDetail } from '@/lib/companySettings';
import { FileText, X } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

const DETAILS: Record<PdfDetail, { title: string; to: string }> = {
    logo: { title: 'Logo', to: '/settings#logo' },
    gstin: { title: 'GST number', to: '/settings#profile' },
    address: { title: 'Address', to: '/settings#profile' },
    payment: { title: 'Bank or UPI', to: '/settings#payment' },
    showPayment: { title: 'Show bank details on PDFs', to: '/settings#payment' },
    signature: { title: 'Signature', to: '/settings#signature' },
};
const closedKey = (companyId: string) => `builderdocs.pdfDetailsClosed.${companyId}`;

/** What the company's quotations and invoices still miss, until it is added or the user closes this. */
export default function PdfDetails() {
    const { company } = useCompany();
    const navigate = useNavigate();
    const [closed, setClosed] = useState(false);
    if (!company || closed || localStorage.getItem(closedKey(company.companyId))) return null;
    const missing = missingPdfDetails(company.settings);
    if (!missing.length) return null;
    return (
        <PremiumCard className="p-5">
            <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-fg)]"><FileText className="h-5 w-5" aria-hidden="true" /></span>
                <div className="min-w-0 flex-1">
                    <h2 className="text-base font-semibold text-[var(--text)]">Complete your quotation and invoice PDFs</h2>
                    <p className="mt-0.5 text-sm text-[var(--text-secondary)]">Your customers do not see these yet. Add what you have.</p>
                </div>
                <button
                    type="button"
                    aria-label="Do not show this again"
                    onClick={() => {
                        localStorage.setItem(closedKey(company.companyId), '1');
                        setClosed(true);
                    }}
                    className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-[var(--surface-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                >
                    <X className="h-4 w-4" aria-hidden="true" />
                </button>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
                {missing.map((detail) => <AppButton key={detail} variant="secondary" onClick={() => navigate(DETAILS[detail].to)}>{DETAILS[detail].title}</AppButton>)}
            </div>
        </PremiumCard>
    );
}
