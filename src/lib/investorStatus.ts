import type { ProjectInvestorRecord } from '@/services/projectCost.service';

type Invitation = Pick<ProjectInvestorRecord, 'invitationStatus' | 'invitationExpiresAt' | 'userId'>;

/** What an investor's portal access is called, the same on the project and on Portal Access. */
export function investorAccessStatus(row: Invitation, now = Date.now()): { label: string; tone: 'success' | 'info' | 'warning' | 'neutral' } {
    if (row.invitationStatus === 'accepted') return { label: 'Accepted', tone: 'success' };
    if (row.invitationStatus === 'revoked') return { label: 'Access removed', tone: 'warning' };
    if (row.invitationStatus === 'pending') {
        const expired = !!row.invitationExpiresAt && new Date(row.invitationExpiresAt).getTime() <= now;
        return expired ? { label: 'Invite expired', tone: 'warning' } : { label: 'Invited', tone: 'info' };
    }
    return row.userId ? { label: 'Linked', tone: 'success' } : { label: 'Not invited', tone: 'neutral' };
}
