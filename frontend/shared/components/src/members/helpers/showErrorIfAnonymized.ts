import type { PlatformMember } from '@stamhoofd/structures';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';

function getMemberError() {
    return $t('Een geanonimiseerd lid kan je niet meer wijzigen, inschrijven of uitnodigen.');
}

function getRegistrationError() {
    return $t('De inschrijving van een geanonimiseerd lid kan je niet meer wijzigen, verplaatsen of uitschrijven.');
}

/**
 * Anonymized members cannot get data or registrations again. The server refuses it too.
 */
export function showErrorIfAnonymized(members: PlatformMember[]): boolean {
    if (members.some(m => m.member.anonymizedAt !== null)) {
        Toast.error(getMemberError()).show();
        return true;
    }
    return false;
}

/**
 * The registrations of an anonymized member are kept for statistics. The server refuses to cancel or move them too.
 */
export function showErrorIfAnonymizedRegistrations(members: PlatformMember[]): boolean {
    if (members.some(m => m.member.anonymizedAt !== null)) {
        Toast.error(getRegistrationError()).show();
        return true;
    }
    return false;
}

/**
 * For actions on a selection of members: an anonymized member in the selection should not block the others.
 * Says how many were skipped. Returns null, after an error, when only anonymized members are selected.
 */
export function skipAnonymized(members: PlatformMember[]): PlatformMember[] | null {
    return skip(members, getMemberError);
}

/**
 * Like skipAnonymized, for actions on the registrations of a selection of members.
 */
export function skipAnonymizedRegistrations(members: PlatformMember[]): PlatformMember[] | null {
    return skip(members, getRegistrationError);
}

function skip(members: PlatformMember[], getError: () => string): PlatformMember[] | null {
    const remaining = members.filter(m => m.member.anonymizedAt === null);
    const skipped = members.length - remaining.length;
    if (skipped === 0) {
        return members;
    }
    if (remaining.length === 0) {
        Toast.error(getError()).show();
        return null;
    }
    const message = skipped === 1
        ? $t('1 geanonimiseerd lid overgeslagen.')
        : $t('{count} geanonimiseerde leden overgeslagen.', { count: skipped.toString() });
    new Toast(message, 'info').show();
    return remaining;
}
