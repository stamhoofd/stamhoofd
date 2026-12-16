import type { PlatformMember } from '@stamhoofd/structures';
import { Toast } from '../../overlays/Toast';

/**
 * Anonymized members cannot get data or registrations again. The server refuses it too.
 */
export function showErrorIfAnonymized(members: PlatformMember[]): boolean {
    if (members.some(m => m.member.anonymizedAt !== null)) {
        Toast.error($t('Een geanonimiseerd lid kan je niet meer wijzigen, inschrijven of uitnodigen.')).show();
        return true;
    }
    return false;
}

/**
 * The registrations of an anonymized member are kept for statistics. The server refuses to cancel or move them too.
 */
export function showErrorIfAnonymizedRegistrations(members: PlatformMember[]): boolean {
    if (members.some(m => m.member.anonymizedAt !== null)) {
        Toast.error($t('De inschrijving van een geanonimiseerd lid kan je niet meer wijzigen, verplaatsen of uitschrijven.')).show();
        return true;
    }
    return false;
}
