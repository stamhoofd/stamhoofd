<template>
    <ModernTableView
        ref="modernTableView"
        :table-object-fetcher="tableObjectFetcher"
        :filter-builders="filterBuilders"
        :title="title"
        :column-configuration-id="configurationId"
        :actions="actions"
        :all-columns="allColumns"
        :list-fields="listFields"
        :prefix-column="allColumns[0]"
        :estimated-rows="estimatedRows"
        :route
    >
        <template #list-row="{ row, columns }">
            <OrganizationListRow :organization="row" :columns="columns" />
        </template>
        <template #empty>
            {{ $t('%39') }}
        </template>
    </ModernTableView>
</template>

<script lang="ts" setup>
import type { AutoEncoderPatchType, Decoder, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder, PatchableArray } from '@stamhoofd/common-encoding';
import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import OrganizationListRow from '@stamhoofd/components/organizations/components/OrganizationListRow.vue';
import type { ComponentExposed } from '@stamhoofd/components/VueGlobalHelper.ts';

import type { RecipientChooseOneOption, RecipientMultipleChoiceOption } from '@stamhoofd/components/email/EmailView.vue';
import { useOrganizationsObjectFetcher } from '@stamhoofd/components/fetchers/useOrganizationsObjectFetcher.ts';
import { useGetOrganizationUIFilterBuilders } from '@stamhoofd/components/filters/filter-builders/organizations.ts';
import { useAuth } from '@stamhoofd/components/hooks/useAuth.ts';
import { useContext } from '@stamhoofd/components/hooks/useContext.ts';
import { useGlobalEventListener } from '@stamhoofd/components/hooks/useGlobalEventListener.ts';
import { usePlatform } from '@stamhoofd/components/hooks/usePlatform.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { Column } from '@stamhoofd/components/tables/classes/Column.ts';
import type { TableAction, TableActionSelection } from '@stamhoofd/components/tables/classes/TableAction.ts';
import { AsyncTableAction, InMemoryTableAction, MenuTableAction } from '@stamhoofd/components/tables/classes/TableAction.ts';
import { useTableObjectFetcher } from '@stamhoofd/components/tables/classes/TableObjectFetcher.ts';
import ModernTableView from '@stamhoofd/components/tables/ModernTableView.vue';
import { I18nController } from '@stamhoofd/frontend-i18n/I18nController';
import { useRequestOwner } from '@stamhoofd/components/hooks/networking/useRequestOwner';
import type { OrganizationTag, OrganizationType, StamhoofdFilter, UmbrellaOrganization } from '@stamhoofd/structures';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { Address, CountryHelper, EmailRecipientSubfilter, ExcelExportType, isEmptyFilter, Organization, OrganizationMetaData, OrganizationPrivateMetaData, OrganizationTypeHelper, STPackageType, STPackageTypeHelper, TagHelper, UmbrellaOrganizationHelper } from '@stamhoofd/structures';
import { EmailRecipientFilterType } from '@stamhoofd/structures/email/EmailRecipientFilterType.js';
import type { Country } from '@stamhoofd/types/Country';
import { Formatter } from '@stamhoofd/utility';
import type { Ref } from 'vue';
import { computed, ref } from 'vue';

import { CenteredMessage } from '@stamhoofd/components/overlays/CenteredMessage';
import { useChargeOrganizationsPopup } from './composables/useChargeOrganizationsPopup';
import { getSelectableWorkbook } from './getSelectableWorkbook';

type ObjectType = Organization;

const owner = useRequestOwner();

const props = withDefaults(
    defineProps<{
        tag?: OrganizationTag | null;
    }>(),
    {
        tag: null,
    },
);

const title = computed(() => {
    if (props.tag) {
        if (props.tag.id !== '') {
            return props.tag.name;
        }
    }
    return $t('%53');
});

const estimatedRows = computed(() => {
    if (props.tag) {
        return props.tag.organizationCount;
    }
    return 30;
});

const context = useContext();
const present = usePresent();
const platform = usePlatform();
const auth = useAuth();
const { getOrganizationUIFilterBuilders } = useGetOrganizationUIFilterBuilders();
const chargeOrganizationsSheet = useChargeOrganizationsPopup();

const modernTableView = ref(null) as Ref<null | ComponentExposed<typeof ModernTableView>>;
const configurationId = computed(() => {
    return 'organizations';
});
const filterBuilders = computed(() => getOrganizationUIFilterBuilders());

function getRequiredFilter(): StamhoofdFilter | null {
    if (props.tag) {
        if (props.tag.id === '') {
            return null;
        }

        if (props.tag.childTags.length > 0) {
            return {
                tags: {
                    $in: [...props.tag.childTags, props.tag.id],
                },
            };
        }

        return {
            tags: {
                $eq: props.tag.id,
            },
        };
    }

    return null;
}

useGlobalEventListener('organizations-deleted', async () => {
    tableObjectFetcher.reset(true, true);
});

const objectFetcher = useOrganizationsObjectFetcher({
    requiredFilter: getRequiredFilter(),
});

const tableObjectFetcher = useTableObjectFetcher<Organization>(objectFetcher);

const isPlatform = STAMHOOFD.userMode === 'platform';

const allColumns: Column<ObjectType, any>[] = [
    new Column<ObjectType, Organization>({
        id: 'uriPadded',
        name: '#',
        getValue: organization => organization,
        format: organization => organization.uri,
        getStyle: organization => organization.active ? 'info' : 'error',
        minimumWidth: 60,
        recommendedWidth: 100,
        index: 0,
    }),

    new Column<ObjectType, string>({
        id: 'name',
        name: $t('%1Os'),
        getValue: organization => organization.name,
        minimumWidth: 100,
        recommendedWidth: 200,
        grow: true,
    }),

    new Column<ObjectType, boolean>({
        id: 'status',
        name: $t('%1A'),
        getValue: organization => organization.active,
        format: active => active ? $t('%1H0') : $t('%7G'),
        getStyle: active => active ? 'success' : 'error',
        minimumWidth: 100,
        recommendedWidth: 200,
        grow: true,
        allowSorting: false,
        enabled: false,
    }),

    new Column<ObjectType, string>({
        id: 'city',
        name: $t('%1PP'),
        getValue: organization => organization.address.city,
        minimumWidth: 100,
        recommendedWidth: 200,
    }),
    new Column<ObjectType, Country>({
        id: 'country',
        name: $t('%Cp'),
        getValue: organization => organization.address.country,
        format: country => CountryHelper.getName(country),
        minimumWidth: 100,
        recommendedWidth: 150,
        enabled: false,
    }),

    // Organization mode only: type and umbrella organization
    ...(isPlatform
        ? []
        : [
                new Column<ObjectType, OrganizationType>({
                    id: 'type',
                    name: $t('%1LP'),
                    getValue: organization => organization.meta.type,
                    format: type => OrganizationTypeHelper.getName(type),
                    minimumWidth: 100,
                    recommendedWidth: 200,
                }),
                new Column<ObjectType, UmbrellaOrganization | null>({
                    id: 'umbrellaOrganization',
                    name: $t('%ZZd'),
                    getValue: organization => organization.meta.umbrellaOrganization,
                    format: umbrella => umbrella ? UmbrellaOrganizationHelper.getName(umbrella) : $t('%1FW'),
                    getStyle: umbrella => umbrella ? '' : 'gray',
                    minimumWidth: 100,
                    recommendedWidth: 200,
                    enabled: false,
                }),
            ]),
    new Column<ObjectType, string[]>({
        id: 'tags',
        name: $t('%13'),
        allowSorting: false,
        getValue: organization => organization.meta.tags.map(t => platform.value.config.tags.find(tt => tt.id === t)?.name ?? $t('%Gr')),
        format: tags => tags.length === 0 ? $t('%1FW') : tags.join(', '),
        getStyle: tags => tags.length === 0 ? 'gray' : '',
        minimumWidth: 100,
        recommendedWidth: 300,
    }),

    // Organization mode only: active packages
    ...(isPlatform
        ? []
        : [
                new Column<ObjectType, string[]>({
                    id: 'activePackages',
                    name: $t('%ZZl'),
                    allowSorting: false,
                    getValue: organization => Object.values(STPackageType)
                        .filter(type => organization.meta.packages.isActive(type))
                        .map(type => STPackageTypeHelper.getName(type)),
                    format: packages => packages.length === 0 ? $t('%1FW') : packages.join(', '),
                    getStyle: packages => packages.length === 0 ? 'gray' : '',
                    minimumWidth: 100,
                    recommendedWidth: 250,
                }),
            ]),

    // Platform mode only: setup steps (vlagmoment)
    ...(isPlatform
        ? [
                new Column<ObjectType, { completed: number; total: number }>({
                    id: 'setupSteps',
                    isListValueEmpty: progress => progress.total === 0,
                    name: $t('%Gs'),
                    allowSorting: false,
                    getValue: organization => organization.period.setupSteps.getProgress(),
                    format: (progress) => {
                        const { completed, total } = progress;
                        if (total === 0) {
                            return $t('%1FW');
                        }
                        if (completed >= total) {
                            return $t('%Gt');
                        }
                        return `${progress.completed}/${progress.total}`;
                    },
                    getStyle: (progress) => {
                        const { completed, total } = progress;
                        if (total === 0) {
                            return 'gray';
                        }
                        if (completed >= total) {
                            return 'success';
                        }
                        return 'gray';
                    },
                    minimumWidth: 50,
                    recommendedWidth: 100,
                }),
            ]
        : []),
    new Column<ObjectType, Date>({
        id: 'createdAt',
        name: $t('%1Jc'),
        getValue: organization => organization.createdAt,
        format: (v, width) => width < 200 ? Formatter.dateNumber(v, true) : Formatter.date(v, true),
        minimumWidth: 80,
        recommendedWidth: 160,
        enabled: false,
    }),
];

const listFields = allColumns.filter(column => column.id !== 'name');

const route = {
    component: async () => (await import('./OrganizationView.vue')).default,
    objectKey: 'organization',
};

function buildTagMenuActions(tags: OrganizationTag[], allTags: OrganizationTag[], groupIndex = 0, tagAction: (organizations: Organization[], tag: OrganizationTag, allTags: OrganizationTag[]) => Promise<void>): TableAction<Organization>[] {
    return tags.map((tag) => {
        const children = tag.childTags.flatMap((id) => {
            const t = allTags.find(t => t.id === id);
            return t ? [t] : [];
        });

        if (children.length > 0) {
            return new MenuTableAction({
                name: tag.name,
                groupIndex,
                allowAutoSelectAll: true,
                needsSelection: true,
                childActions: [
                    new InMemoryTableAction({
                        name: tag.name,
                        groupIndex: 0,
                        allowAutoSelectAll: true,
                        needsSelection: true,
                        handler: async (orgs: Organization[]) => tagAction(orgs, tag, allTags),
                    }),
                    ...buildTagMenuActions(children, allTags, 1, tagAction),
                ],
            });
        }

        return new InMemoryTableAction({
            name: tag.name,
            groupIndex,
            allowAutoSelectAll: true,
            needsSelection: true,
            handler: async (orgs: Organization[]) => tagAction(orgs, tag, allTags),
        });
    });
}

async function applyTagsPatchToOrganizations(organizations: Organization[], tagsPatch: PatchableArray<string, string, string>) {
    for (const org of organizations) {
        const result = await context.value.getAuthenticatedServerForOrganization(org.id).request({
            method: 'PATCH',
            path: '/organization',
            body: Organization.patch({
                id: org.id,
                meta: OrganizationMetaData.patch({
                    tags: tagsPatch,
                }),
            }),
            shouldRetry: false,
            owner,
            decoder: Organization as Decoder<Organization>,
        });

        org.meta.deepSet(result.data.meta);
    }

    await context.value.fetchPlatform();
}

async function addTagToOrganizations(organizations: Organization[], tag: OrganizationTag, _allTags: OrganizationTag[]) {
    // backend will ensure all predecessor tags are also added

    const toUpdate = organizations.filter(org => !org.meta.tags.includes(tag.id)); // filter out organizations that already have the tag

    if (toUpdate.length === 0) {
        if (organizations.length === 1) {
            Toast.info($t('%1ZF', { orgName: organizations[0].name, tagName: tag.name })).show();
        } else {
            Toast.info($t('%1Y4', { numOrganizations: organizations.length, tagName: tag.name })).show();
        }
        return;
    }

    const noUpdate = organizations.filter(org => org.meta.tags.includes(tag.id));
    let message = '';
    if (toUpdate.length === 1) {
        message += $t('%1at', { tagName: tag.name, orgName: toUpdate[0].name });
    } else {
        message += $t('%1Y1', { tagName: tag.name, numToUpdate: toUpdate.length });
    }
    if (noUpdate.length === 1) {
        message += ` ${$t('%1Wv', { orgName: noUpdate[0].name })}`;
    } else if (noUpdate.length > 1) {
        message += ` ${$t('%1Vh', { numNoUpdate: noUpdate.length })}`;
    }

    const confirmed = await CenteredMessage.confirm({
        title: message,
        confirmText: $t('%X9'),
    });
    if (!confirmed) {
        return;
    }

    const tagsPatch = new PatchableArray<string, string, string>();
    tagsPatch.addPut(tag.id);

    await applyTagsPatchToOrganizations(toUpdate, tagsPatch);

    // after add, no reset on table fetches is needed
}

async function removeTagFromOrganizations(organizations: Organization[], tag: OrganizationTag, allTags: OrganizationTag[]) {
    // frontend needs to remove all descendant tags as well, as the backend would otherwise re-add this tag
    const tagsToRemove = [tag.id, ...TagHelper.getAllDescendants(tag.id, { allTags })];

    const toUpdate = organizations.filter(org => org.meta.tags.some(t => tagsToRemove.includes(t))); // filter out organizations that don't have the tag
    if (toUpdate.length === 0) {
        if (organizations.length === 1) {
            Toast.info($t('%1WH', { orgName: organizations[0].name, tagName: tag.name })).show();
        } else {
            Toast.info($t('%1ZK', { numOrganizations: organizations.length, tagName: tag.name })).show();
        }
        return;
    }

    const noUpdate = organizations.filter(org => !org.meta.tags.some(t => tagsToRemove.includes(t)));
    let message = '';
    if (toUpdate.length === 1) {
        message += $t('%1WK', { tagName: tag.name, orgName: toUpdate[0].name });
    } else {
        message += $t('%1WM', { tagName: tag.name, numToUpdate: toUpdate.length });
    }
    if (noUpdate.length === 1) {
        message += ` ${$t('%1Wh', { orgName: noUpdate[0].name })}`;
    } else if (noUpdate.length > 1) {
        message += ` ${$t('%1ch', { numNoUpdate: noUpdate.length })}`;
    }

    const confirmed = await CenteredMessage.confirm({
        title: message,
        confirmText: $t('%X9'),
    });
    if (!confirmed) {
        return;
    }

    const tagsPatch = new PatchableArray<string, string, string>();
    for (const t of tagsToRemove) {
        tagsPatch.addDelete(t);
    }

    await applyTagsPatchToOrganizations(toUpdate, tagsPatch);

    if (props.tag && tagsToRemove.includes(props.tag.id)) {
        tableObjectFetcher.reset(true, true);
    }
}

const actions: TableAction<Organization>[] = [];

actions.push(
    new MenuTableAction({
        name: $t('%73'),
        icon: 'label',
        priority: 2,
        groupIndex: 4,
        allowAutoSelectAll: true,
        needsSelection: true,
        enabled: () => auth.hasPlatformFullAccess() && platform.value.config.tags.length > 0,
        childActions: () => {
            const allTags = platform.value.config.tags;
            const rootTags = TagHelper.getRootTags(allTags);
            return buildTagMenuActions(rootTags, allTags, 0, addTagToOrganizations);
        },
    }),
);
actions.push(
    new MenuTableAction({
        name: $t('%1WD'),
        icon: 'label_off',
        priority: 1,
        groupIndex: 4,
        allowAutoSelectAll: true,
        needsSelection: true,
        enabled: () => auth.hasPlatformFullAccess() && platform.value.config.tags.length > 0,
        childActions: () => {
            const allTags = platform.value.config.tags;
            const rootTags = TagHelper.getRootTags(allTags);
            return buildTagMenuActions(rootTags, allTags, 0, removeTagFromOrganizations);
        },
    }),
);

async function openMail(selection: TableActionSelection<Organization>) {
    const filter = selection.filter.filter;
    const search = selection.filter.search;

    const option: RecipientMultipleChoiceOption = {
        type: 'MultipleChoice',
        options: [],
        build: (selectedIds: string[]) => {
            const q = EmailRecipientSubfilter.create({
                type: EmailRecipientFilterType.Members,
                filter: {
                    responsibilities: {
                        $elemMatch: {
                            responsibilityId: {
                                $in: selectedIds,
                            },
                            endDate: null,
                            ...(isEmptyFilter(filter) ? {} : { organization: filter }),
                        },
                    },
                },
                search,
            });

            return [
                q,
            ];
        },
    };

    for (const responsibility of platform.value.config.responsibilities) {
        if (!responsibility.organizationBased) {
            continue;
        }
        option.options.push(
            {
                id: responsibility.id,
                name: responsibility.name,
            },
        );
    }

    const adminSelector: RecipientChooseOneOption = {
        type: 'ChooseOne',
        options: [
            {
                id: 'full',
                name: $t('%ZZm'),
                value: [
                    EmailRecipientSubfilter.create({
                        type: EmailRecipientFilterType.Organizations,
                        filter,
                        search,
                        subfilter: {
                            permissions: {
                                level: PermissionLevel.Full,
                            },
                        },
                    }),
                ],
            },
            {
                id: 'finance',
                name: $t('%ZZs'),
                value: [
                    EmailRecipientSubfilter.create({
                        type: EmailRecipientFilterType.Organizations,
                        filter,
                        search,
                        subfilter: {
                            permissions: {
                                $or: [
                                    {
                                        level: PermissionLevel.Full,
                                    },
                                    {

                                        accessRights: {
                                            $elemMatch: AccessRight.OrganizationFinanceDirector,
                                        },
                                    },
                                ],
                            },
                        },
                    }),
                ],
            },
            {
                id: 'all',
                name: $t('%ZZh'),
                value: [
                    EmailRecipientSubfilter.create({
                        type: EmailRecipientFilterType.Organizations,
                        filter,
                        search,
                    }),
                ],
            },
        ],
    };

    const displayedComponent = new ComponentWithProperties(NavigationController, {
        root: AsyncComponent(() => import('@stamhoofd/components/email/EmailView.vue'), {
            recipientFilterOptions: option.options.length && STAMHOOFD.userMode === 'platform' ? [option] : [adminSelector],
            supportsTranslations: platform.value.language === null,
        }),
    });
    await present({
        components: [
            displayedComponent,
        ],
        modalDisplayStyle: 'popup',
    });
}

async function exportToExcel(selection: TableActionSelection<ObjectType>) {
    const workbook = getSelectableWorkbook(platform.value);
    if (!auth.hasAccessForSomeResourceOfType(PermissionsResourceType.OrganizationTags, PermissionLevel.Full)) {
        // The backend only exports the premises of organizations the user has full access to
        workbook.sheets = workbook.sheets.filter(sheet => sheet.id !== 'premises');
    }

    for (const sheet of workbook.sheets) {
        if (sheet.id === 'responsibilities' && auth.getPlatformAccessibleOrganizationTags(PermissionLevel.Read) !== 'all') {
            sheet.description = $t('Bevat enkel personen waarvan je de gegevens mag bekijken.');
        }
        if (sheet.id === 'premises' && auth.getPlatformAccessibleOrganizationTags(PermissionLevel.Full) !== 'all') {
            sheet.description = $t('Bevat enkel lokalen van groepen waar je volledige toegang tot hebt.');
        }
    }

    await present({
        components: [
            new ComponentWithProperties(NavigationController, {
                root: AsyncComponent(() => import('@stamhoofd/components/export/ExcelExportView.vue'), {
                    type: ExcelExportType.Organizations,
                    filter: selection.filter,
                    workbook,
                    configurationId: configurationId.value,
                    title: getExcelTitle(selection),
                }),
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

function getExcelTitle(selection: TableActionSelection<ObjectType>) {
    if (selection.markedRows && selection.markedRowsAreSelected && selection.markedRows.size === 1) {
        return [...selection.markedRows.values()][0].name;
    }
    const parts = [
        props.tag?.id ? props.tag.name : null,
        $t('%83'),
    ];

    return parts.filter(Boolean).join(' - ');
}

if (auth.platformPermissions?.hasAccessRightForSomeResourceOfType(PermissionsResourceType.OrganizationTags, AccessRight.PlatformCreateOrganizations)) {
    actions.push(
        new InMemoryTableAction({
            name: $t('%3E'),
            icon: 'add',
            priority: 0,
            groupIndex: 1,
            needsSelection: false,
            handler: async () => {
                const tagId = props.tag?.id && auth.platformPermissions?.hasResourceAccessRight(PermissionsResourceType.OrganizationTags, props.tag.id, AccessRight.PlatformCreateOrganizations) ? props.tag.id : null;
                const organization = Organization.create({
                    address: Address.createDefault(I18nController.shared.countryCode),
                    meta: OrganizationMetaData.create({
                        tags: tagId ? [...TagHelper.getAllAncestors(tagId, { allTags: platform.value.config.tags }), tagId] : [],
                    }),
                    privateMeta: OrganizationPrivateMetaData.create({}),
                });

                const component = AsyncComponent(() => import('./EditOrganizationView.vue'), {
                    isNew: true,
                    organization,
                    saveHandler: async (patch: AutoEncoderPatchType<Organization>) => {
                        const put = organization.patch(patch);

                        const arr: PatchableArrayAutoEncoder<Organization> = new PatchableArray();
                        arr.addPut(put);

                        await context.value.authenticatedServer.request({
                            method: 'PATCH',
                            path: '/admin/organizations',
                            body: arr,
                            shouldRetry: false,
                            owner,
                            decoder: new ArrayDecoder(Organization as Decoder<Organization>),
                        });
                        new Toast($t('%34'), 'success green').show();

                        // Reload table
                        tableObjectFetcher.reset(true, true);
                    },
                });

                await present({
                    modalDisplayStyle: 'popup',
                    components: [component],
                });
            },
        }),
    );
}

if (auth.hasPlatformFullAccess()) {
    actions.push(new AsyncTableAction({
        name: $t('%Gb'),
        icon: 'send',
        priority: 12,
        groupIndex: 3,
        handler: async (selection: TableActionSelection<Organization>) => {
            await openMail(selection);
        },
    }));

    actions.push(new AsyncTableAction({
        name: $t('%Gu'),
        icon: 'calculator',
        priority: 13,
        groupIndex: 4,
        handler: async (selection: TableActionSelection<Organization>) => {
            await chargeOrganizationsSheet.present(selection.filter.filter);
        },
    }));
}

if (auth.hasAccessForSomeResourceOfType(PermissionsResourceType.OrganizationTags, PermissionLevel.Read)) {
    actions.push(
        new AsyncTableAction({
            name: $t('%Gc'),
            icon: 'download',
            priority: 11,
            groupIndex: 3,
            handler: async (selection) => {
                await exportToExcel(selection);
            },
        }),
    );
}
</script>
