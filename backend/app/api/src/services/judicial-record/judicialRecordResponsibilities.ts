import type { Member, MemberResponsibilityRecord } from '@stamhoofd/models';
import { JudicialRecordHelper } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

/**
 * The organizations in which this member holds a responsibility that asks them for an extract today.
 *
 * Scopes the reviewer notification. An approval is a fact about the person and binds every organization, but
 * being asked for one is not: an organization that never asks has no reason to hear that a delivery is
 * waiting, and no business looking at the document.
 */
export function getRequiringOrganizationIds(
    member: Member,
    records: MemberResponsibilityRecord[],
    minimumAges: Map<string, number>,
    atDate = new Date(),
): string[] {
    const organizationIds = records
        .filter(
            (record) =>
                record.organizationId !== null &&
                JudicialRecordHelper.requiresExtract({
                    responsibility: {
                        startDate: record.startDate,
                        endDate: record.endDate,
                        minimumAge: minimumAges.get(record.responsibilityId) ?? null,
                    },
                    birthDay: member.details.birthDay,
                    atDate,
                }),
        )
        .map((record) => record.organizationId!);

    return Formatter.uniqueArray(organizationIds);
}
