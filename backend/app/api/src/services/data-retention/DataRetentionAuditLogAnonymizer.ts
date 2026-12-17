import { AuditLog } from '@stamhoofd/models';
import type { AuditLogReplacement } from '@stamhoofd/structures';
import { AuditLogReplacementType } from '@stamhoofd/structures';

/**
 * Audit log replacements of these types never hold personal data of the member, so they keep their value.
 * Every other value is emptied, so a type added later is emptied by default.
 */
const KEPT_REPLACEMENT_TYPES = new Set<AuditLogReplacementType>([
    AuditLogReplacementType.Key,
    AuditLogReplacementType.Uuid,
    AuditLogReplacementType.Color,
    AuditLogReplacementType.Enum,
    AuditLogReplacementType.User,
    AuditLogReplacementType.Organization,
    AuditLogReplacementType.Group,
    AuditLogReplacementType.Event,
    AuditLogReplacementType.RegistrationPeriod,
    AuditLogReplacementType.Webshop,
    AuditLogReplacementType.PlatformMembershipType,
    AuditLogReplacementType.MemberResponsibility,
    AuditLogReplacementType.DocumentTemplate,
    AuditLogReplacementType.EmailTemplate,
]);

export function getAnonymousName() {
    return $t('Geanonimiseerd lid');
}

/**
 * Logs with one of these objects keep what happened, but lose the values: the changes, the description and personal replacements.
 */
export async function anonymizeAuditLogsOf(objectIds: string[]) {
    if (objectIds.length === 0) {
        return;
    }
    const logs = await AuditLog.select().where('objectId', objectIds).fetch();
    for (const log of logs) {
        log.patchList = [];
        log.description = '';
        for (const replacement of log.replacements.values()) {
            anonymizeReplacement(replacement);
        }
        await log.save();
    }
}

function anonymizeReplacement(replacement: AuditLogReplacement) {
    for (const value of replacement.values) {
        anonymizeReplacement(value);
    }
    if (replacement.type === AuditLogReplacementType.Member) {
        replacement.value = getAnonymousName();
        return;
    }
    if (!replacement.type || !KEPT_REPLACEMENT_TYPES.has(replacement.type)) {
        replacement.value = '';
        replacement.description = '';
    }
}
