import { STPackageType } from '@stamhoofd/structures';

/** The order in which packages are listed: members before webshops. */
export const packageTypeOrder: STPackageType[] = [
    STPackageType.Members,
    STPackageType.LegacyMembers,
    STPackageType.TrialMembers,
    STPackageType.Webshops,
    STPackageType.SingleWebshop,
    STPackageType.TrialWebshops,
];

/** What the package is for. A trial has the same icon. */
export function getPackageIcon(type: STPackageType): string {
    switch (type) {
        case STPackageType.Members:
        case STPackageType.LegacyMembers:
        case STPackageType.TrialMembers: return 'group';
        case STPackageType.Webshops:
        case STPackageType.SingleWebshop:
        case STPackageType.TrialWebshops: return 'basket';
    }
}
