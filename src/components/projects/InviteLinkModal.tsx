import { AppButton, Modal } from '@/components/ui/DesignSystem';
import { TextInput } from '@/components/ui/Form';
import { useCompany } from '@/context/CompanyContext';
import { useToast } from '@/context/ToastContext';
import { formatDate } from '@/lib/utils';
import { whatsAppUrl } from '@/lib/whatsApp';

export type PortalInvite = { name: string; email: string; mobile: string; token: string; expiresAt: string; what: string };

/** Shows an invitation link once, ready to copy or to send on WhatsApp. */
export default function InviteLinkModal({ invite, onClose }: { invite: PortalInvite; onClose: () => void }) {
    const { company } = useCompany();
    const { push } = useToast();
    const url = `${window.location.origin}/invite/${invite.token}`;
    const message = [
        `Hello ${invite.name},`,
        `${company?.settings?.companyName || 'We'} invited you to ${invite.what} in BuilderDocs.`,
        `Open this link: ${url}`,
        `Create an account with this email: ${invite.email}`,
        `The link works once, until ${formatDate(invite.expiresAt)}.`,
    ].join('\n');
    const copy = () => {
        void (navigator.clipboard?.writeText(message) ?? Promise.reject(new Error('no clipboard'))).then(() => push('success', 'Message copied.'), () => push('error', 'Could not copy. Select the link and copy it.'));
    };

    return (
        <Modal eyebrow="Portal access" title={`Send this link to ${invite.name}`} onClose={onClose} size="lg">
            <div className="space-y-3 text-sm text-[var(--text-secondary)]">
                <p>It works once, only for <span className="font-medium text-[var(--text)]">{invite.email}</span>, until {formatDate(invite.expiresAt)}. It is shown only now. If it is lost, invite the person again.</p>
                <TextInput readOnly aria-label="Invitation link" value={url} onFocus={(event) => event.currentTarget.select()} />
                <div className="flex flex-wrap justify-end gap-2">
                    <AppButton variant="secondary" onClick={copy}>Copy message</AppButton>
                    <AppButton variant="primary" onClick={() => window.open(whatsAppUrl(invite.mobile, message), '_blank', 'noopener,noreferrer')}>Send on WhatsApp</AppButton>
                </div>
            </div>
        </Modal>
    );
}
