import type { Group, OrganizationRegistrationPeriod } from '@stamhoofd/structures';
import { GroupType } from '@stamhoofd/structures';

/**
 * The groups of a period that imported members can be assigned to.
 * A period also lists its waiting lists, which have no age or gender restrictions and would match every member.
 */
export function getAssignableGroups(period: OrganizationRegistrationPeriod): Group[] {
    return period.groups.filter(g => g.type === GroupType.Membership);
}
