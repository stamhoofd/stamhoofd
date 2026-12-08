import type { OrganizationRecordsConfiguration, RecordCategory } from '@stamhoofd/structures';
import {
    DATA_RETENTION_UNREGISTERED_MEMBER_MONTHS,
    DataRetentionMemberField,
} from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

/**
 * Data of a member with its own term: a built-in field, or the answers to a record category or a single record.
 */
export type DataRetentionMemberData =
    | { field: DataRetentionMemberField }
    | { recordCategoryId: string }
    | { recordId: string };

/**
 * Whether a group can ask for this data, with the records configuration that applies to it
 * (OrganizationRecordsConfiguration.build with the platform, organization and group).
 *
 * Uses the current settings: which questions a group asked in the past is not stored.
 * Conditions (filters, e.g. only below 18) are not evaluated per member: data counts as asked when the group can ask it.
 */
export function doesRecordsConfigurationAsk(
    config: OrganizationRecordsConfiguration,
    data: DataRetentionMemberData,
): boolean {
    if ('field' in data) {
        switch (data.field) {
            case DataRetentionMemberField.FinancialSupport:
                return config.financialSupport;
            case DataRetentionMemberField.NationalRegisterNumber:
                return config.nationalRegisterNumber !== null || config.taxCertificates;
            default:
                return config[data.field] !== null;
        }
    }

    const enabled = config.recordCategories.filter((category) => category.defaultEnabled);
    if ('recordCategoryId' in data) {
        return enabled.some((category) => containsCategory(category, data.recordCategoryId));
    }
    return enabled.some((category) =>
        category.getAllRecords().some((record) => record.id === data.recordId),
    );
}

function containsCategory(category: RecordCategory, id: string): boolean {
    return (
        category.id === id || category.childCategories.some((child) => containsCategory(child, id))
    );
}

/**
 * When the term of data of a member starts: the end of the last registration of a group that asks for it.
 * When none of the groups of the member asks for it anymore, the end of the last registration.
 * Without registrations, when the member was created.
 */
export function getMemberDataTermStart({
    createdAt,
    registrations,
    isAskedByGroup,
}: {
    createdAt: Date;
    registrations: { groupId: string; endDate: Date }[];
    isAskedByGroup: (groupId: string) => boolean;
}): Date {
    const asking = registrations.filter((registration) => isAskedByGroup(registration.groupId));
    const relevant = asking.length ? asking : registrations;
    if (!relevant.length) {
        return createdAt;
    }
    return new Date(Math.max(...relevant.map((registration) => registration.endDate.getTime())));
}

/**
 * Members that never had a registration are deleted a fixed time after they were created. There is no setting for this.
 * Whether something else keeps the member (e.g. an open balance) is checked by the planner.
 */
export function isUnregisteredMemberDue(
    member: { createdAt: Date; registrations: unknown[] },
    now: Date,
): boolean {
    if (member.registrations.length > 0) {
        return false;
    }
    return (
        Formatter.luxon(member.createdAt)
            .plus({ months: DATA_RETENTION_UNREGISTERED_MEMBER_MONTHS })
            .toJSDate() <= now
    );
}
