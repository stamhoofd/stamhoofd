import { AuditLogPatchItem, AuditLogType } from '@stamhoofd/structures';

/**
 * Only these logs contain the details of a member. Other logs can have a property with the same name that is
 * not sensitive, such as the setting that makes the national register number required.
 */
export const memberDetailsLogTypes = [AuditLogType.MemberAdded, AuditLogType.MemberEdited];

/**
 * The properties of members and parents that were stored with their values before getDiffCensoredProperties()
 * existed. A stored change only has the name of the property, not the structure it belongs to.
 */
const censoredProperties = ['securityCode', 'nationalRegisterNumber'];

type StoredLog = { type: AuditLogType; patchList: AuditLogPatchItem[] };

function hasCensoredValue(item: AuditLogPatchItem): boolean {
    return (!!item.oldValue || !!item.value) && censoredProperties.includes(item.key.lastValue());
}

export function hasCensoredValues(log: StoredLog): boolean {
    return memberDetailsLogTypes.includes(log.type) && log.patchList.some(hasCensoredValue);
}

/**
 * The changes of a stored log without sensitive values. New logs never contain them.
 *
 * Keep using this when audit logs are returned, also after the seed that cleans them up has run: during a
 * deploy, a server with the old code can still store a value after the seed finished, and the seed never runs again.
 */
export function getCensoredPatchList(log: StoredLog): AuditLogPatchItem[] {
    if (!hasCensoredValues(log)) {
        return log.patchList;
    }
    return log.patchList.map((item) => {
        if (!hasCensoredValue(item)) {
            return item;
        }
        // Older logs do not always have a type: derive it from the values before removing them
        const type = item.type ?? item.clone().autoType().type;
        return AuditLogPatchItem.create({ key: item.key, type });
    });
}
