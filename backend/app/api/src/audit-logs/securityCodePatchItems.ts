import { AuditLogPatchItem } from '@stamhoofd/structures';

/**
 * Audit logs from before MemberLogger marked the security code of a member as sensitive can contain it.
 *
 * Keep using this when audit logs are returned, also after the seed that cleans them up has run: during a
 * deploy, a server with the old code can still store a code after the seed finished, and the seed never runs again.
 */
export function hasSecurityCodeValue(item: AuditLogPatchItem): boolean {
    if (item.key.lastValue() !== 'securityCode') {
        return false;
    }
    return !!item.oldValue || !!item.value;
}

/**
 * Keeps the change itself (added, changed or removed), in the same way new audit logs store it.
 */
export function removeSecurityCodeValues(patchList: AuditLogPatchItem[]): AuditLogPatchItem[] {
    return patchList.map((item) => {
        if (!hasSecurityCodeValue(item)) {
            return item;
        }
        // Older logs do not always have a type: derive it from the values before removing them
        const type = item.type ?? item.clone().autoType().type;
        return AuditLogPatchItem.create({ key: item.key, type });
    });
}
