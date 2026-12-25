import { SelectableColumn } from '@stamhoofd/frontend-excel-export/SelectableColumn';
import { SelectableSheet } from '@stamhoofd/frontend-excel-export/SelectableSheet';
import { SelectableWorkbook } from '@stamhoofd/frontend-excel-export/SelectableWorkbook';
import type { ContextPermissions } from '@stamhoofd/frontend-session/ContextPermissions';
import type { Platform } from '@stamhoofd/structures';
import { PermissionsResourceKey, RecordCategory } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';

/**
 * The backend leaves out the responsibilities of members the user can't open, and the premises of organizations the
 * user doesn't have full access to. The descriptions tell the user when that can happen.
 */
export function getSelectableWorkbook(_platform: Platform, auth: ContextPermissions) {
    const canReadAllMembers = auth.hasResourceAccess(PermissionsResourceType.OrganizationTags, PermissionsResourceKey.All, PermissionLevel.Read);
    const canReadAllPremises = auth.hasResourceAccess(PermissionsResourceType.OrganizationTags, PermissionsResourceKey.All, PermissionLevel.Full);
    const canReadSomePremises = auth.hasAccessForSomeResourceOfType(PermissionsResourceType.OrganizationTags, PermissionLevel.Full);
    const isLimited = !canReadAllMembers || (canReadSomePremises && !canReadAllPremises);

    const categories = _platform.config.organizationLevelRecordsConfiguration.recordCategories;
    const flattenedCategories = RecordCategory.flattenCategoriesWith(categories, r => r.excelColumns.length > 0);

    return new SelectableWorkbook({
        sheets: [
            new SelectableSheet({
                id: 'organizations',
                name: $t('%wP'),
                description: isLimited ? $t('De export bevat enkel gegevens die je mag bekijken.') : undefined,
                columns: [
                    new SelectableColumn({
                        id: 'id',
                        name: $t('%d'),
                        description: $t('%H0'),
                        enabled: false,
                    }),

                    // todo: only if platform?
                    new SelectableColumn({
                        id: 'uri',
                        name: $t('%1O1'),
                        description: $t('%H1'),
                    }),

                    new SelectableColumn({
                        id: 'name',
                        name: $t('%1Os'),
                    }),

                    new SelectableColumn({
                        id: 'tags',
                        name: $t('%3G'),
                    }),

                    new SelectableColumn({
                        id: 'address',
                        name: $t('%Cn'),
                    }),
                    new SelectableColumn({
                        id: 'website',
                        name: $t('%Zr2'),
                    }),
                    ...flattenedCategories.flatMap((category) => {
                        return category.getAllRecords().flatMap((record) => {
                            return new SelectableColumn({
                                id: `recordAnswers.${record.id}`,
                                name: record.name.toString(),
                                category: category.name.toString(),
                                description: record.description.toString(),
                            });
                        });
                    }),
                ],
            }),

            new SelectableSheet({
                id: 'responsibilities',
                name: $t('%7D'),
                description: canReadAllMembers ? undefined : $t('Bevat enkel personen waarvan je de gegevens mag bekijken.'),
                columns: [
                    new SelectableColumn({
                        id: 'organization.id',
                        name: $t('%d'),
                        description: $t('%H0'),
                        enabled: false,
                    }),

                    new SelectableColumn({
                        id: 'organization.uri',
                        name: $t('%1O1'),
                        description: $t('%H1'),
                    }),

                    new SelectableColumn({
                        id: 'organization.name',
                        name: $t('%CX'),
                    }),

                    new SelectableColumn({
                        id: 'responsibility.name',
                        name: $t('%H2'),
                    }),

                    new SelectableColumn({
                        id: 'responsibility.member.firstName',
                        name: $t('%1MT'),
                    }),

                    new SelectableColumn({
                        id: 'responsibility.member.lastName',
                        name: $t('%1MU'),
                    }),

                    new SelectableColumn({
                        id: 'responsibility.member.email',
                        name: $t('%2e'),
                    }),

                    new SelectableColumn({
                        id: 'responsibility.member.address',
                        name: $t('%Cn'),
                    }),
                ],
            }),
            ...(canReadSomePremises
                ? [
                        new SelectableSheet({
                            id: 'premises',
                            name: $t('%6c'),
                            description: canReadAllPremises ? undefined : $t('Bevat enkel lokalen van #groepen waar je volledige toegang tot hebt.'),
                            columns: [
                                new SelectableColumn({
                                    id: 'organization.id',
                                    name: $t('%d'),
                                    description: $t('%H0'),
                                    enabled: false,
                                }),

                                new SelectableColumn({
                                    id: 'organization.uri',
                                    name: $t('%1O1'),
                                    description: $t('%H1'),
                                }),

                                new SelectableColumn({
                                    id: 'organization.name',
                                    name: $t('%CX'),
                                }),

                                new SelectableColumn({
                                    id: 'premise.name',
                                    name: $t('%H3'),
                                }),

                                new SelectableColumn({
                                    id: 'premise.type',
                                    name: $t('%1i'),
                                }),

                                new SelectableColumn({
                                    id: 'premise.address',
                                    name: $t('%Cn'),
                                }),
                            ],
                        }),
                    ]
                : []),
        ],
    });
}
