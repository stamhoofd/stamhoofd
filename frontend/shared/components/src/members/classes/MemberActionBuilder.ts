import { reportBrowserException, reportCaughtException } from '#errors/reportCaughtException';
import { createCompareAttendancesAction } from '#attendance/createCompareAttendancesAction.ts';
import { LoadComponent } from '#containers/AsyncComponent';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { useContext } from '#hooks/useContext.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import { checkoutDefaultItem, chooseOrganizationMembersForGroup } from '#members/checkout/useCheckoutRegisterItem.ts';
import EditMemberAllBox from '#members/components/edit/EditMemberAllBox.vue';
import type { MemberViewLoaders } from '#members/memberViewLoaders.ts';
import { useMemberViewLoaders } from '#members/memberViewLoaders.ts';
import { RegistrationInvitationEventBus } from '#registrations/classes/useRegistrationInvitationEventListener.ts';
import type { TableAction, TableActionSelection } from '#tables/classes/TableAction.ts';
import { AsyncTableAction, InMemoryTableAction, MenuTableAction } from '#tables/classes/TableAction.ts';
import type { Decoder, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder, PatchableArray } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import { markReviewMoment } from '@stamhoofd/frontend-application/markReviewMoment';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { useFetchOrganizationRegistrationPeriods } from '#hooks/networking/useFetchOrganizationRegistrationPeriods';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import type { Group, GroupCategoryTree, Organization, OrganizationRegistrationPeriod, Platform, PlatformMember } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { CountFilteredRequest, EmailRecipientSubfilter, ExcelExportType, GroupType, MemberDetails, MemberWithRegistrationsBlob, RegistrationInvitation, RegistrationInvitationRequest, RegistrationWithPlatformMember, mergeFilters } from '@stamhoofd/structures';
import { EmailRecipientFilterType } from '@stamhoofd/structures/email/EmailRecipientFilterType.js';
import { MailchimpSyncRequest, MailchimpSyncType } from '@stamhoofd/structures/mailchimp/MailchimpSyncRequest.js';
import { Formatter } from '@stamhoofd/utility';
import { markRaw } from 'vue';
import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus';
import type { RecipientChooseOneOption } from '../../email/EmailView.vue';
import { isMailchimpReady } from '../../mailchimp/useMailchimp';
import { CenteredMessage } from '../../overlays/CenteredMessage';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { NavigationActions } from '../../types/NavigationActions';
import type { PlatformFamilyManager } from '../PlatformFamilyManager';
import { usePlatformFamilyManager } from '../PlatformFamilyManager';
import EditMemberResponsibilitiesBox from '../components/edit/EditMemberResponsibilitiesBox.vue';
import { RegistrationsActionBuilder } from './RegistrationsActionBuilder';
import { getSelectableWorkbook } from './getSelectableWorkbook';

export function useDirectMemberActions(options?: { groups?: Group[]; organizations?: Organization[]; categories?: GroupCategoryTree[]; organizationPeriod?: OrganizationRegistrationPeriod | null }) {
    return useMemberActions()(options);
}

export function useMemberActions() {
    const present = usePresent();
    const context = useContext();
    const platformFamilyManager = usePlatformFamilyManager();
    const owner = useRequestOwner();
    const organization = useOrganization();
    const platform = usePlatform();
    const fetchOrganizationPeriods = useFetchOrganizationRegistrationPeriods();
    const memberViewLoaders = useMemberViewLoaders();

    return (options?: { groups?: Group[]; organizations?: Organization[]; categories?: GroupCategoryTree[]; forceWriteAccess?: boolean | null; organizationPeriod?: OrganizationRegistrationPeriod | null }) => {
        return new MemberActionBuilder({
            present,
            platform: platform.value,
            context: context.value,
            groups: options?.groups ?? [],
            organizations: organization.value ? [organization.value] : (options?.organizations ?? []),
            categories: options?.categories ?? [],
            platformFamilyManager,
            owner,
            forceWriteAccess: options?.forceWriteAccess,
            organizationPeriod: options?.organizationPeriod,
            fetchOrganizationPeriods,
            memberViewLoaders,
        });
    };
}

export class MemberActionBuilder {
    /**
     * Determines which registrations will get moved or removed
     */
    groups: Group[];
    platform: Platform;

    /**
     * Determines what to move or register the members to
     */
    organizations: Organization[];
    categories: GroupCategoryTree[];

    present: ReturnType<typeof usePresent>;
    memberViewLoaders: Pick<MemberViewLoaders, 'member' | 'messages'>;
    context: SessionContext;
    platformFamilyManager: PlatformFamilyManager;
    owner: any;

    forceWriteAccess: boolean | null = null;
    fetchOrganizationPeriods?: ReturnType<typeof useFetchOrganizationRegistrationPeriods>;

    /** The period the groups belong to, needed to resolve their categories */
    organizationPeriod: OrganizationRegistrationPeriod | null = null;

    /** Cache of periods, loadResolvedPeriods fills in */
    private resolvedPeriods: OrganizationRegistrationPeriod[] | null = null;

    private readonly isWaitingList: boolean;
    private _allGroupsLinkedToWaitingList: Group[] | null = null;

    get allGroupsLinkedToWaitingList() {
        return this._allGroupsLinkedToWaitingList?.slice() ?? [];
    }

    constructor(settings: {
        present: ReturnType<typeof usePresent>;
        memberViewLoaders: Pick<MemberViewLoaders, 'member' | 'messages'>;
        context: SessionContext;
        groups: Group[];
        platform: Platform;
        organizations: Organization[];
        platformFamilyManager: PlatformFamilyManager;
        owner: any;
        categories: GroupCategoryTree[];
        forceWriteAccess?: boolean | null;
        fetchOrganizationPeriods?: ReturnType<typeof useFetchOrganizationRegistrationPeriods>;
        organizationPeriod?: OrganizationRegistrationPeriod | null;
    }) {
        this.present = settings.present;
        this.memberViewLoaders = settings.memberViewLoaders;
        this.context = settings.context;
        this.organizationPeriod = settings.organizationPeriod ?? null;
        this.platform = settings.platform;
        this.groups = settings.groups;
        this.organizations = settings.organizations;
        this.categories = settings.categories;
        this.platformFamilyManager = settings.platformFamilyManager;
        this.owner = settings.owner;
        this.forceWriteAccess = settings.forceWriteAccess ?? null;
        this.fetchOrganizationPeriods = settings.fetchOrganizationPeriods;
        this.isWaitingList = this.groups.length === 1 && this.groups[0].type === GroupType.WaitingList;
    }

    get hasWrite() {
        if (this.forceWriteAccess !== null) {
            return this.forceWriteAccess;
        }

        return this.canWriteAllGroups();
    }

    private canWriteAllGroups() {
        for (const group of this.groups) {
            if (!this.context.auth.canAccessGroup(group, PermissionLevel.Write, undefined, this.organizationPeriod)) {
                return false;
            }
        }

        if (this.groups.length === 0) {
            if (STAMHOOFD.userMode === 'platform') {
                return this.context.auth.hasPlatformFullAccess() || this.context.auth.hasFullAccess();
            }

            return this.context.auth.hasFullAccess();
        }

        return true;
    }

    getRegistrationActionBuilder(members: PlatformMember[]) {
        if (this.organizations.length !== 1) {
            return;
        }

        const groupOrganization = this.organizations[0];
        const registrations = members.flatMap(m => m.filterRegistrations({ groups: this.groups.length ? this.groups : null, organizationId: groupOrganization.id }));

        return new RegistrationsActionBuilder({
            context: this.context,
            owner: this.owner,
            present: this.present,
            organization: groupOrganization,
            registrations,
            members,
            platformFamilyManager: this.platformFamilyManager,
        });
    }

    getRegisterActions(organization?: Organization): TableAction<PlatformMember>[] {
        if (!organization) {
            if (this.organizations.length === 1) {
                return this.getRegisterActions(this.organizations[0]);
            }
            return this.organizations.map((org) => {
                return new MenuTableAction({
                    name: $t('%eg') + ' ' + org.name,
                    groupIndex: 0,
                    childActions: () => this.getRegisterActions(org),
                });
            });
        }

        const getForPeriod = (period: OrganizationRegistrationPeriod, addPeriodDescription = false) => {
            return [
                new MenuTableAction({
                    name: $t('%eh'),
                    groupIndex: 0,
                    description: addPeriodDescription ? period.period.name : undefined,
                    enabled: () => period.waitingLists.length > 0,
                    childActions: () => [
                        ...period.waitingLists.map((g) => {
                            return new InMemoryTableAction({
                                name: g.settings.name.toString(),
                                needsSelection: true,
                                allowAutoSelectAll: false,
                                handler: async (members: PlatformMember[]) => {
                                    await this.register(members, g);
                                },
                            });
                        }),
                    ],
                }),
                ...getActionsForCategory<PlatformMember>(period.adminCategoryTree, async (members, group) => await this.register(members, group)).map((r) => {
                    if (addPeriodDescription) {
                        r.description = period.period.name;
                    }
                    return r;
                }),
            ];
        };

        const periods = this.getResolvedPeriods(organization);

        if (periods.length > 1) {
            return periods.map((period) => {
                return new MenuTableAction({
                    name: period.period.name,
                    groupIndex: 0,
                    childActions: () => getForPeriod(period, false),
                });
            });
        }
        return getForPeriod(periods[0], true);
    }

    private getDeleteAction() {
        const enabled = () => (STAMHOOFD.userMode === 'platform' ? (!this.context.organization && this.context.auth.hasPlatformFullAccess()) : this.context.auth.hasFullAccess());

        if (!enabled()) {
            return [];
        }

        return [new InMemoryTableAction({
            name: $t('%16r'),
            destructive: true,
            priority: 1,
            groupIndex: 100,
            needsSelection: true,
            singleSelection: !canDeleteMembersInBulk(),
            allowAutoSelectAll: false,
            icon: 'trash',
            enabled: enabled,
            handler: async (members: PlatformMember[]) => {
                await presentDeleteMembers({
                    members,
                    present: this.present,
                    platformFamilyManager: this.platformFamilyManager,
                });
            },
        })];
    }

    private getClearDataAction() {
        return [new InMemoryTableAction({
            name: $t('%1Ku'),
            destructive: true,
            priority: 1,
            groupIndex: 100,
            needsSelection: true,
            singleSelection: true,
            allowAutoSelectAll: false,
            icon: 'code',
            enabled: () => !this.context.organization && this.context.auth.hasPlatformFullAccess(),
            handler: async (members: PlatformMember[]) => {
                if (!await CenteredMessage.confirm({
                    title: $t('%Zmd', {
                        names: Formatter.joinLastLimited(members.map(m => m.member.name), {
                            separator: ', ',
                            lastSeparator: ' ' + $t('%M1') + ' ',
                            maxLength: 70,
                            maxCount: 3,
                        }),
                    }),
                    confirmText: 'Ja, verwijderen',
                    destructive: true,
                    availabilityDelay: 2_000,
                })) {
                    return;
                }
                const patch = new PatchableArray() as PatchableArrayAutoEncoder<MemberWithRegistrationsBlob>;
                for (const member of members) {
                    const p = MemberDetails.patch({});
                    for (const record of member.patchedMember.details.recordAnswers.keys()) {
                        p.recordAnswers.set(record, null);
                    }
                    patch.addPatch(MemberWithRegistrationsBlob.patch({
                        id: member.id,
                        details: p,
                    }));
                }

                await this.platformFamilyManager.isolatedPatch(members, patch);

                Toast.success($t('%1Kv')).show();
                return;
            },
        })];
    }

    getMoveAction(selectedOrganizationRegistrationPeriod?: OrganizationRegistrationPeriod): TableAction<PlatformMember>[] {
        if (this.organizations.length !== 1) {
            return [];
        }

        let suggestedGroups = this.groups.map(g => g.waitingList).filter(g => g !== null);

        for (const g of this.groups) {
            const add = [g.event?.group, g.parentGroup, g.event?.group?.waitingList];
            for (const a of add) {
                if (a) {
                    if (suggestedGroups.find(gg => gg.id === a.id)) {
                        continue; // Already suggested
                    }
                    suggestedGroups.push(a);
                }
            }
        }

        suggestedGroups = suggestedGroups.filter(g => this.groups.find(gg => gg.id === g.id) === undefined); // Remove groups that are already selected

        const organization = this.organizations[0];
        const periods = this.getResolvedPeriods(organization, selectedOrganizationRegistrationPeriod);

        const getForPeriod = (period: OrganizationRegistrationPeriod, addPeriodDescription = false) => {
            return [
                new MenuTableAction({
                    name: $t('%eh'),
                    groupIndex: 1,
                    enabled: () => period.waitingLists.length > 0,
                    description: addPeriodDescription ? period.period.name : undefined,
                    childActions: () => [
                        ...period.waitingLists.map((g) => {
                            return new InMemoryTableAction({
                                name: g.settings.name.toString(),
                                needsSelection: true,
                                allowAutoSelectAll: false,
                                handler: async (members: PlatformMember[]) => {
                                    await this.moveRegistrations(members, g);
                                },
                            });
                        }),
                    ],
                }),
                ...getActionsForCategory<PlatformMember>(period.adminCategoryTree, (members, group) => this.moveRegistrations(members, group)).map((r) => {
                    if (addPeriodDescription) {
                        r.description = period.period.name;
                    }
                    return r;
                }),
            ];
        };

        return [
            new MenuTableAction({
                name: $t('%HB'),
                priority: 1,
                groupIndex: 5,
                needsSelection: true,
                allowAutoSelectAll: false,
                enabled: () => this.hasWrite,
                childActions: () => {
                    const base = suggestedGroups.map((g) => {
                        return new InMemoryTableAction({
                            name: g.settings.name.toString(),
                            needsSelection: true,
                            groupIndex: 0,
                            allowAutoSelectAll: false,
                            handler: async (members: PlatformMember[]) => {
                                await this.moveRegistrations(members, g);
                            },
                        });
                    });

                    if (periods.length > 1) {
                        return [
                            ...periods.map((period) => {
                                return new MenuTableAction({
                                    name: period.period.name,
                                    groupIndex: 1,
                                    childActions: () => getForPeriod(period, false),
                                });
                            }),
                            ...base,
                        ];
                    }

                    return [
                        ...base,
                        ...getForPeriod(periods[0], true),
                    ];
                },
            }),
        ];
    }

    getAuditLogAction(): TableAction<PlatformMember>[] {
        if ((this.organizations.length !== 1 || this.organizations[0].id !== this.context.organization?.id) && !this.context.auth.hasPlatformFullAccess()) {
            return [];
        }

        if (this.organizations.length === 1 && this.organizations[0].id === this.context.organization?.id && !this.context.auth.hasFullAccess()) {
            return [];
        }

        return [
            new InMemoryTableAction({
                name: $t('%1KS'),
                priority: 1,
                groupIndex: 7,
                needsSelection: true,
                allowAutoSelectAll: false,
                handler: async (members: PlatformMember[]) => {
                    if (members.length > 100) {
                        Toast.error($t('%ei')).show();
                        return;
                    }
                    await this.present({
                        components: [
                            AsyncComponent(() => import('#audit-logs/AuditLogsView.vue'), {
                                objectIds: members.map(m => m.id),
                            }),
                        ],
                        modalDisplayStyle: 'popup',
                    });
                },
                icon: 'history',
            }),
        ];
    }

    getShowMessagesAction(): TableAction<PlatformMember>[] {
        if (!this.context.auth.hasAccessForSomeResourceOfType(PermissionsResourceType.Senders, PermissionLevel.Read)) {
            return [];
        }

        return [
            new InMemoryTableAction({
                name: $t('%1GU'),
                priority: 1,
                groupIndex: 7,
                needsSelection: true,
                allowAutoSelectAll: false,
                handler: async (members: PlatformMember[]) => {
                    if (members.length > 100) {
                        Toast.error($t('%ei')).show();
                        return;
                    }
                    await this.present({
                        components: [
                            new ComponentWithProperties(NavigationController, {
                                root: AsyncComponent(this.memberViewLoaders.messages, {
                                    members,
                                }),
                            }),
                        ],
                        modalDisplayStyle: 'popup',
                    });
                },
                icon: 'history',
            }),
        ];
    }

    getEditAction(): TableAction<PlatformMember>[] {
        if (this.organizations.length !== 1 || this.groups.length === 0) {
            return [];
        }

        return [
            new InMemoryTableAction({
                name: $t('%zt'),
                priority: 1,
                groupIndex: 1,
                needsSelection: true,
                allowAutoSelectAll: false,
                enabled: () => this.hasWrite,
                handler: async (members: PlatformMember[]) => {
                    await this.editRegistrations(members);
                },
                icon: 'edit',
            }),
        ];
    }

    getUnsubscribeAction(): TableAction<PlatformMember>[] {
        if (this.groups.length === 0) {
            return [];
        }

        return [new InMemoryTableAction({
            name: $t('%zu'),
            icon: 'no-edit',
            destructive: true,
            priority: 10,
            groupIndex: 100,
            needsSelection: true,
            allowAutoSelectAll: false,
            enabled: () => this.hasWrite,
            handler: async (members) => {
                await this.deleteRegistration(members);
            },
        })];
    }

    getChargeAction() {
        return new AsyncTableAction({
            name: $t('%Gu'),
            icon: 'calculator',
            priority: 13,
            groupIndex: 4,
            allowAutoSelectAll: false,
            handler: async (selection: TableActionSelection<PlatformMember>) => {
                await this.present({
                    modalDisplayStyle: 'popup',
                    components: [
                        AsyncComponent(() => import('../../members/ChargeMembersView.vue'), {
                            selection: new CountFilteredRequest({
                                filter: selection.filter.filter,
                                search: selection.filter.search,
                            }),
                        }),
                    ],
                });
            },
        });
    }

    editResponsibilities(member: PlatformMember) {
        presentEditResponsibilities({ member, present: this.present }).catch(reportCaughtException('browser.components.member_action_builder'));
    }

    editMember(member: PlatformMember) {
        presentEditMember({ member, present: this.present, context: this.context }).catch(reportCaughtException('browser.components.member_action_builder'));
    }

    /** Resolve (and cache) the organization periods */
    private async loadResolvedPeriods(selectedOrganizationRegistrationPeriod?: OrganizationRegistrationPeriod): Promise<void> {
        if (this.organizations.length !== 1) {
            this.resolvedPeriods = [];
            return;
        }

        const organization = this.organizations[0];
        const fallback = [selectedOrganizationRegistrationPeriod ?? organization.period];

        // Only the context organization's periods can be fetched, and only full-access users may switch periods.
        if (!this.context.auth.hasFullAccess() || !this.fetchOrganizationPeriods || this.context.organization?.id !== organization.id) {
            this.resolvedPeriods = fallback;
            return;
        }

        try {
            const list = await this.fetchOrganizationPeriods({ shouldRetry: true });
            const periods = list.organizationPeriods.filter(p => !p.period.locked);
            this.resolvedPeriods = periods.length > 0 ? periods : fallback;
        } catch (e) {
            reportBrowserException('browser.components.member_action_builder', e);
            console.error('Failed to load organization registration periods', e);
            this.resolvedPeriods = fallback;
        }
    }

    private getResolvedPeriods(organization: Organization, fallbackPeriod?: OrganizationRegistrationPeriod): OrganizationRegistrationPeriod[] {
        if (this.organizations.length === 1 && this.organizations[0].id === organization.id && this.resolvedPeriods && this.resolvedPeriods.length > 0) {
            return this.resolvedPeriods;
        }
        return [fallbackPeriod ?? organization.period];
    }

    async getActions(options: { includeMove?: boolean; includeEdit?: boolean;
        /** For a table: the view of one member has its own page with the attendance. */
        includeAttendance?: boolean;
        /** The view with this menu already has an edit button. The actions of `includeEdit` stay: they edit the registrations. */
        excludeEditButton?: boolean;
        // true if only actions that are relevant for a waiting list should be included (to limit the amount of actions shown)
        includeOnlyIfRelevantForWaitingList?: boolean; selectedOrganizationRegistrationPeriod?: OrganizationRegistrationPeriod; } = {}): Promise<TableAction<PlatformMember>[]> {
        await this.loadResolvedPeriods(options.selectedOrganizationRegistrationPeriod);

        const allActions: TableAction<PlatformMember>[] = [
            new InMemoryTableAction({
                name: $t('%XO'),
                icon: 'edit',
                priority: 2,
                groupIndex: 1,
                needsSelection: true,
                singleSelection: true,
                enabled: () => this.hasWrite && !options.excludeEditButton,
                handler: (members: PlatformMember[]) => {
                    this.editMember(members[0]);
                },
            }),
            new AsyncTableAction({
                name: $t('%1GW'),
                icon: 'send',
                priority: 12,
                groupIndex: 3,
                handler: async (selection: TableActionSelection<PlatformMember>) => {
                    await this.openMail(selection);
                },
            }),
            this.getSmsAction(),
            this.getExportAction(),
            ...this.getMailchimpAction(),
            ...this.getDeleteAction(),
            ...this.getUnsubscribeAction(),
            ...this.getAuditLogAction(),
            ...this.getShowMessagesAction(),
            new MenuTableAction({
                name: $t('%dh'),
                priority: 1,
                groupIndex: 5,
                needsSelection: true,
                allowAutoSelectAll: false,
                enabled: () => this.hasWrite && !!this.context.organization,
                childActions: () => this.getRegisterActions(),
            }),
            ...this.getInviteMemberForGroupActionsWithGroups(),
        ];

        const includeOnlyRelevantForWaitingList = options.includeOnlyIfRelevantForWaitingList && this.groups.length === 1 && this.groups[0].type === GroupType.WaitingList;

        if (!includeOnlyRelevantForWaitingList) {
            allActions.push(new InMemoryTableAction({
                name: $t('%ej'),
                icon: 'star',
                priority: 0,
                groupIndex: 1,
                needsSelection: true,
                singleSelection: true,
                enabled: () => this.context.auth.hasFullAccess(),
                handler: (members: PlatformMember[]) => {
                    this.editResponsibilities(members[0]);
                },
            }));
        }

        if (options.includeAttendance) {
            allActions.push(...createCompareAttendancesAction<PlatformMember>({ context: this.context, platform: this.platform, present: this.present, getMembers: members => members }));
        }

        if (options.includeMove) {
            allActions.push(...this.getMoveAction(options.selectedOrganizationRegistrationPeriod));
        }

        if (options.includeEdit) {
            allActions.push(...this.getEditAction());
        }

        if (STAMHOOFD.environment === 'development') {
            allActions.push(...this.getClearDataAction());
        }

        return allActions;
    }

    private getInviteMemberForGroupActionsWithGroups(): TableAction<PlatformMember>[] {
        // Each entry is a period (null for waiting lists) and the category tree to invite into.
        const periodTrees: { period: OrganizationRegistrationPeriod | null; categoryTree: GroupCategoryTree }[] = [];

        if (this.isWaitingList) {
            // Platform admins have no organization in context: they can still invite via parentGroup below.
            if (this.organizations.length > 0) {
                const tree = getCategoryTreeOfGroupsLinkedToWaitingList({ waitingList: this.groups[0], periods: this.getResolvedPeriods(this.organizations[0]) });
                if (tree) {
                    periodTrees.push({ period: null, categoryTree: tree });
                }
            }
        } else if (this.organizations.length === 1) {
            for (const period of this.getResolvedPeriods(this.organizations[0])) {
                periodTrees.push({ period, categoryTree: period.adminCategoryTree });
            }
        }

        // An event waiting list reaches its event group only via parentGroup (event groups are
        // never part of a category tree), so a missing period tree may not block those invites.
        const parentGroups = this.groups.flatMap(g => g.parentGroup ? [g.parentGroup] : []);

        if (periodTrees.length === 0 && parentGroups.length === 0) {
            return [];
        }

        const allGroups = periodTrees.flatMap(t => t.categoryTree.getAllGroups()).concat(parentGroups);
        this._allGroupsLinkedToWaitingList = allGroups;

        if (allGroups.length === 0) {
            return [];
        }

        const eventGroups = allGroups.filter(g => g.type === GroupType.EventRegistration);

        const enabled = () => this.hasWrite;

        if (this.isWaitingList && allGroups.length === 1) {
            const group = allGroups[0];

            return [
                new InMemoryTableAction({
                    name: $t('%1Qq'),
                    icon: 'success',
                    priority: 15,
                    groupIndex: 2,
                    enabled,
                    needsSelection: true,
                    allowAutoSelectAll: false,
                    // disable if already invited
                    disableIfAll: (member: PlatformMember) => isMemberInvited(member, group) || isMemberRegistered(member, group),
                    handler: async (members: PlatformMember[], wereItemsFetched: boolean) => {
                        await this.inviteForGroup(members, group, wereItemsFetched);
                    },
                }),

                new InMemoryTableAction({
                    name: $t('%1Rb'),
                    icon: 'canceled',
                    priority: 14,
                    groupIndex: 2,
                    enabled,
                    needsSelection: true,
                    allowAutoSelectAll: false,
                    // disable if not invited
                    disableIfAll: (member: PlatformMember) => !isMemberInvited(member, group) && !isMemberRegistered(member, group),
                    handler: async (members: PlatformMember[], wereItemsFetched: boolean) => {
                        await this.deleteInvitations(members, group, wereItemsFetched);
                    },
                }),
            ];
        }

        const getChildActions = ({ action, disableIfAll }: { action: (items: PlatformMember[], group: Group, wereItemsFetched: boolean) => void | Promise<void>; disableIfAll: (item: PlatformMember, group: Group) => boolean }) => {
            const buildForTree = (categoryTree: GroupCategoryTree) => getActionsForCategory<PlatformMember>(categoryTree, action, disableIfAll);

            const childActions: TableAction<PlatformMember>[] = [];

            if (eventGroups.length > 0) {
                childActions.push(new MenuTableAction({
                    name: $t('%uB'),
                    groupIndex: 0,
                    enabled,
                    childActions: () => eventGroups.map((g) => {
                        return new InMemoryTableAction({
                            name: g.settings.name.toString(),
                            needsSelection: true,
                            allowAutoSelectAll: false,
                            disableIfAll: item => disableIfAll(item, g),
                            handler: async (items: PlatformMember[], wereItemsFetched: boolean) => {
                                await action(items, g, wereItemsFetched);
                            },
                        });
                    }),
                }));
            }

            // Group by period when more than one period is available, otherwise show a flat list.
            if (periodTrees.length > 1) {
                return childActions.concat(periodTrees.map((entry) => {
                    return new MenuTableAction({
                        name: entry.period?.period.name ?? '',
                        groupIndex: 1,
                        needsSelection: true,
                        allowAutoSelectAll: false,
                        enabled,
                        childActions: () => buildForTree(entry.categoryTree),
                    });
                }));
            }

            if (periodTrees.length === 0) {
                return childActions;
            }

            return childActions.concat(buildForTree(periodTrees[0].categoryTree));
        };

        const actions = [
            new MenuTableAction({
                name: $t('%1QU'),
                priority: this.isWaitingList ? 2 : 1,
                groupIndex: this.isWaitingList ? 2 : 5,
                needsSelection: true,
                allowAutoSelectAll: false,
                enabled,
                childActions: () => getChildActions({
                    // disable if already invited
                    disableIfAll: (member: PlatformMember, group: Group) => isMemberInvited(member, group) || isMemberRegistered(member, group),
                    action: async (members, group, wereItemsFetched) => await this.inviteForGroup(members, group, wereItemsFetched),
                }),
            }),
        ];

        if (this.isWaitingList) {
            actions.push(new MenuTableAction({
                name: $t('%1RK'),
                priority: 1,
                groupIndex: 2,
                needsSelection: true,
                allowAutoSelectAll: false,
                enabled,
                childActions: () => getChildActions({
                    // disable if not invited
                    disableIfAll: (member: PlatformMember, group: Group) => !isMemberInvited(member, group) && !isMemberRegistered(member, group),
                    action: async (members, group, wereItemsFetched) => await this.deleteInvitations(members, group, wereItemsFetched),
                }),
            }));
        }

        return actions;
    }

    private getSmsAction() {
        return new InMemoryTableAction({
            name: $t('%PI'),
            icon: 'feedback-line',
            priority: 9,
            groupIndex: 3,
            fetchLimitSettings: { limit: 200, createErrorMessage: (count, limit) => {
                return $t('%16s', { count: Formatter.float(count), limit: Formatter.float(limit) });
            } },
            handler: async (members: PlatformMember[]) => {
                await this.openSms(members);
            },
        });
    }

    private async openSms(members: PlatformMember[]) {
        const displayedComponent = await LoadComponent(() => import(/* webpackChunkName: "SMSView" */ '#views/SMSView.vue'), {
            members: members.map(pm => pm.member),
        });
        this.present(displayedComponent.setDisplayStyle('popup')).catch(reportCaughtException('browser.navigation.present'));
    }

    // Action implementations
    async openMail(selection: TableActionSelection<PlatformMember>) {
        const filter = selection.filter.filter;
        const search = selection.filter.search;

        const options: RecipientChooseOneOption[] = [];

        options.push({
            type: 'ChooseOne',
            options: [
                {
                    id: 'all',
                    name: $t('%L8'),
                    value: [
                        EmailRecipientSubfilter.create({
                            type: EmailRecipientFilterType.Members,
                            filter,
                            search,
                        }),
                    ],
                },
                {
                    id: 'none',
                    name: $t('%el'),
                    value: [],
                },
                {
                    id: 'adults',
                    name: $t('%em'),
                    value: [
                        EmailRecipientSubfilter.create({
                            type: EmailRecipientFilterType.Members,
                            filter: mergeFilters([
                                filter,
                                {
                                    age: {
                                        $gt: 17,
                                    },
                                },
                            ]),
                            search,
                        }),
                    ],
                },
            ],
        });

        options.push({
            type: 'ChooseOne',
            options: [
                {
                    id: 'minors',
                    name: $t('%en'),
                    value: [
                        EmailRecipientSubfilter.create({
                            type: EmailRecipientFilterType.MemberParents,
                            filter: mergeFilters([
                                filter,
                                {
                                    age: {
                                        $lt: 18,
                                    },
                                },
                            ]),
                            search,
                        }),
                    ],
                },
                {
                    id: 'all',
                    name: $t('%eo'),
                    value: [
                        EmailRecipientSubfilter.create({
                            type: EmailRecipientFilterType.MemberParents,
                            filter,
                            search,
                        }),
                    ],
                },
                {
                    id: 'none',
                    name: $t('%ep'),
                    value: [],
                },
            ],
        });

        options.push({
            type: 'ChooseOne',
            options: [
                {
                    id: 'none',
                    name: $t('%eq'),
                    value: [],
                },
                {
                    id: 'minors',
                    name: $t('%er'),
                    value: [
                        EmailRecipientSubfilter.create({
                            type: EmailRecipientFilterType.MemberUnverified,
                            filter: mergeFilters([
                                filter,
                                {
                                    age: {
                                        $lt: 18,
                                    },
                                },
                            ]),
                            search,
                        }),
                    ],
                },
                {
                    id: 'all',
                    name: $t('%es'),
                    value: [
                        EmailRecipientSubfilter.create({
                            type: EmailRecipientFilterType.MemberUnverified,
                            filter,
                            search,
                        }),
                    ],
                },
            ],
        });

        const displayedComponent = new ComponentWithProperties(NavigationController, {
            root: AsyncComponent(() => import('../../email/EmailView.vue'), {
                recipientFilterOptions: options,
                defaultSenderId: this.groups.length === 1 ? this.groups[0].privateSettings?.defaultEmailId : null,
                supportsTranslations: this.context.organization ? (this.context.organization.language === null) : (this.context.platform.language === null),
            }),
        });
        await this.present({
            components: [
                displayedComponent,
            ],
            modalDisplayStyle: 'popup',
        });
    }

    async showMember(member: PlatformMember) {
        const component = new ComponentWithProperties(NavigationController, {
            root: AsyncComponent(this.memberViewLoaders.member, {
                member,
            }),
        });

        await this.present({
            components: [component],
            modalDisplayStyle: 'popup',
        });
    }

    private getExportAction() {
        return new MenuTableAction({
            name: $t('%17e'),
            icon: 'download',
            priority: 8,
            groupIndex: 3,
            childActions: [
                this.getExportToExcelAction(),
                this.getExportToPdfAction(),
            ],
        });
    }

    private getMailchimpAction() {
        if (!isMailchimpReady(this.context, this.platform, this.context.organization ?? null)) {
            return [];
        }
        return [
            new AsyncTableAction({
                name: $t('%Zv8'),
                icon: 'sync',
                priority: 7,
                groupIndex: 3,
                handler: async (selection: TableActionSelection<PlatformMember>) => {
                    await this.present({
                        components: [
                            new ComponentWithProperties(NavigationController, {
                                root: AsyncComponent(() => import('../../mailchimp/MailchimpSyncView.vue'), {
                                    request: MailchimpSyncRequest.create({
                                        type: MailchimpSyncType.Members,
                                        filter: selection.filter.filter,
                                        search: selection.filter.search,
                                    }),
                                }),
                            }),
                        ],
                        modalDisplayStyle: 'popup',
                    });
                },
            }),
        ];
    }

    private getExportToExcelAction() {
        return new AsyncTableAction({
            name: $t('%17U'),
            icon: 'file-excel',
            priority: 0,
            groupIndex: 0,
            handler: async (selection: TableActionSelection<PlatformMember>) => {
                await this.exportToExcel(selection);
            },
        });
    }

    async exportToExcel(selection: TableActionSelection<PlatformMember>) {
        await this.present({
            components: [
                new ComponentWithProperties(NavigationController, {
                    root: AsyncComponent(() => import('#export/ExcelExportView.vue'), {
                        type: ExcelExportType.Members,
                        filter: selection.filter,
                        workbook: getSelectableWorkbook(this.platform, this.organizations.length === 1 ? this.organizations[0] : null, this.groups, this.context.auth),
                        configurationId: 'members',
                        title: this.getExcelTitle(selection),
                    }),
                }),
            ],
            modalDisplayStyle: 'popup',
        });
    }

    private getExcelTitle(selection: TableActionSelection<PlatformMember>) {
        if (selection.markedRows && selection.markedRowsAreSelected && selection.markedRows.size === 1) {
            return [...selection.markedRows.values()][0].member.name;
        }
        const parts = [
            this.organizations.length === 1 && this.context.auth.hasSomePlatformAccess() ? this.organizations[0].name : null,
            this.organizations.length === 1 && this.organizations[0].period.period.id !== this.platform.period.id ? this.organizations[0].period.period.name : null,
            this.categories.length === 1
                ? this.categories[0].settings.name
                : (this.groups.length === 1 ? this.groups[0].settings.name : null),
            $t('%1EH'),
        ];

        return parts.filter(Boolean).join(' - ');
    }

    private getExportToPdfAction() {
        return new InMemoryTableAction({
            name: $t('%17V'),
            icon: 'file-pdf',
            priority: 0,
            groupIndex: 0,
            fetchLimitSettings: { limit: 500, createErrorMessage: (count, limit) => {
                return $t('%17W', { count: Formatter.float(count), limit: Formatter.float(limit) });
            } },
            handler: async (members: PlatformMember[]) => {
                await this.exportToPdf(members);
            },
        });
    }

    private async exportToPdf(members: PlatformMember[]) {
        await presentExportMembersToPdf({
            members,
            platform: this.platform,
            organizations: this.organizations,
            groups: this.groups,
            present: this.present,
        });
    }

    async deleteRegistration(members: PlatformMember[]) {
        const deleteRegistrations = members.flatMap(member => member.filterRegistrations({ groups: this.groups }).map(registration => new RegistrationWithPlatformMember({
            registration,
            member,
        })));
        return await chooseOrganizationMembersForGroup({
            members,
            group: this.groups[0],
            context: this.context,
            owner: this.owner,
            deleteRegistrations,
            items: [],
            navigate: {
                present: this.present,
                show: this.present,
                pop: () => Promise.resolve(),
                dismiss: () => Promise.resolve(),
            },
        });
    }

    get groupIds() {
        return this.groups?.map(g => g.id) ?? [];
    }

    async moveRegistrations(members: PlatformMember[], group: Group) {
        return this.getRegistrationActionBuilder(members)?.moveRegistrations(group);
    }

    async editRegistrations(members: PlatformMember[]) {
        return this.getRegistrationActionBuilder(members)?.editRegistrations();
    }

    async register(members: PlatformMember[], group: Group) {
        if (members.length === 1) {
            return await checkoutDefaultItem({
                member: members[0],
                group,
                admin: true,
                groupOrganization: this.organizations.find(o => o.id === group.organizationId)!,
                context: this.context,
                navigate: {
                    present: this.present,
                    show: this.present,
                    pop: () => Promise.resolve(),
                    dismiss: () => Promise.resolve(),
                },
                displayOptions: {
                    action: 'present',
                    modalDisplayStyle: 'popup',
                },

                // Immediately checkout instead of only adding it to the cart
                startCheckoutFlow: true,
            });
        }

        return await chooseOrganizationMembersForGroup({
            members,
            group,
            context: this.context,
            owner: this.owner,
            navigate: {
                present: this.present,
                show: this.present,
                pop: () => Promise.resolve(),
                dismiss: () => Promise.resolve(),
            },
        });
    }

    private async inviteForGroup(members: PlatformMember[], group: Group, wereItemsFetched: boolean) {
        return await inviteMembersForGroup({
            members,
            group,
            context: this.context,
            owner: this.owner,
            wereItemsFetched,
        });
    }

    private async deleteInvitations(members: PlatformMember[], group: Group, wereItemsFetched: boolean) {
        await deleteInvitationsForMembers({
            members,
            group,
            context: this.context,
            owner: this.owner,
            wereItemsFetched,
        });
    }
}

export function getActionsForCategory<T extends { id: string }>(
    category: GroupCategoryTree,
    action: (items: T[], group: Group, wereItemsFetched: boolean) => void | Promise<void>,
    disableIfAll?: (item: T, group: Group) => boolean): TableAction<T>[] {
    const r = [
        ...category.categories.map((c) => {
            return new MenuTableAction({
                name: c.settings.name,
                groupIndex: 2,
                needsSelection: true,
                allowAutoSelectAll: false,
                enabled: () => c.groups.length > 0 || c.categories.length > 0,
                childActions: getActionsForCategory(c, action, disableIfAll),
            });
        }),
        ...category.groups.map((g) => {
            return new InMemoryTableAction({
                name: g.settings.name.toString(),
                needsSelection: true,
                allowAutoSelectAll: false,
                disableIfAll: disableIfAll ? item => disableIfAll(item, g) : undefined,
                handler: async (items: T[], wereItemsFetched: boolean) => {
                    await action(items, g, wereItemsFetched);
                },
            });
        }),
    ];

    if (r.filter(rr => rr.enabled()).length === 1) {
        const rr = r.filter(rr => rr.enabled())[0];
        if (rr instanceof MenuTableAction && Array.isArray(rr.childActions)) {
            return rr.childActions;
        }
    }

    return r;
}

export async function presentEditMember({ member, present, context }: { member: PlatformMember; present: ReturnType<typeof usePresent>; context: SessionContext }) {
    await present({
        components: [
            AsyncComponent(() => import('#members/MemberStepView.vue'), {
                member,
                title: $t('%15E', { firstName: member.member.firstName }),
                component: markRaw(EditMemberAllBox),
                categorized: true,
                saveHandler: async ({ dismiss }: NavigationActions) => {
                    Toast.success($t('%ZeV', { firstName: member.patchedMember.firstName })).show();
                    await dismiss({ force: true });

                    // Mark review moment
                    markReviewMoment(context.organization);
                },
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

export async function presentEditResponsibilities({ member, present }: { member: PlatformMember; present: ReturnType<typeof usePresent> }) {
    await present({
        components: [
            AsyncComponent(() => import('#members/MemberStepView.vue'), {
                member,
                title: $t('%et') + ' ' + member.member.firstName,
                component: markRaw(EditMemberResponsibilitiesBox),
                saveHandler: async ({ dismiss }: NavigationActions) => {
                    Toast.success($t('%ZeU', { firstName: member.patchedMember.firstName })).show();
                    await dismiss({ force: true });
                    GlobalEventBus.sendEvent('members-responsibilities-changed', [member]).catch(reportCaughtException('browser.application.event_listener'));
                },
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

/**
 * Bulk deletion is only meant for cleaning up test data, so it is never available in production.
 */
export function canDeleteMembersInBulk() {
    return STAMHOOFD.environment === 'development' || STAMHOOFD.environment === 'staging';
}

export async function presentDeleteMembers({ members, present, platformFamilyManager }: { members: PlatformMember[]; present: ReturnType<typeof usePresent>; platformFamilyManager: PlatformFamilyManager }) {
    if (members.length > 1 && !canDeleteMembersInBulk()) {
        throw new SimpleError({
            code: 'not-supported',
            message: $t('%ef'),
        });
    }

    const isBulk = members.length > 1;
    const name = members[0].patchedMember.name;
    const count = members.length;

    await present({
        components: [
            AsyncComponent(() => import('../../views/DeleteView.vue'), {
                title: isBulk ? $t('%Zne', { count }) : $t('%15Y', { name }),
                description: isBulk ? $t('%Znl', { count }) : $t('%15X', { name }),
                confirmationTitle: $t('%eu'),
                confirmationPlaceholder: isBulk ? $t('%ZgB') : $t('%10H'),
                confirmationCode: isBulk ? count.toString() : name,
                checkboxText: $t('%6P'),
                onDelete: async () => {
                    const patch = new PatchableArray() as PatchableArrayAutoEncoder<MemberWithRegistrationsBlob>;
                    for (const member of members) {
                        patch.addDelete(member.id);
                    }

                    await platformFamilyManager.isolatedPatch(members, patch);
                    GlobalEventBus.sendEvent('members-deleted', members).catch(reportCaughtException('browser.application.event_listener'));

                    Toast.success(
                        members.length === 1 ? $t('%14q') : $t('%14r', { count: members.length }),
                    ).show();
                    return true;
                },
            }),
        ],
        modalDisplayStyle: 'sheet',
    });
}

export async function presentExportMembersToPdf({ members, platform, organizations, groups, present }: { members: PlatformMember[]; platform: Platform; organizations: Organization[]; groups: Group[]; present: ReturnType<typeof usePresent> }) {
    await present({
        components: [
            new ComponentWithProperties(NavigationController, {
                root: AsyncComponent(() => import('../../export/MembersPdfExportView.vue'), {
                    platform,
                    organization: organizations.length === 1 ? organizations[0] : null,
                    groups,
                    configurationId: 'members',
                    items: members,
                }),
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

export function isMemberInvited(member: PlatformMember, group: Group) {
    return member.member.registrationInvitations.some(invitation => invitation.group.id === group.id);
}

export function isMemberRegistered(member: PlatformMember, group: Group) {
    return member.member.registrations.some(r => r.groupId === group.id && r.registeredAt !== null && r.deactivatedAt === null);
}

export async function inviteMembersForGroup({ members, group, context, owner, wereItemsFetched }: { members: PlatformMember[]; group: Group; context: SessionContext; owner: any; wereItemsFetched: boolean }) {
    if (members.length === 0) {
        return;
    }

    let alreadyRegisteredCount = 0;
    let alreadyInvitedCount = 0;

    const invitations: PatchableArrayAutoEncoder<RegistrationInvitationRequest> = new PatchableArray();
    for (const member of members) {
        if (isMemberInvited(member, group)) {
            // already invited
            alreadyInvitedCount += 1;
            continue;
        }

        if (isMemberRegistered(member, group)) {
            // already registered
            alreadyRegisteredCount += 1;
            continue;
        }

        const invitation = RegistrationInvitationRequest.create({
            groupId: group.id,
            memberId: member.member.id,
        });

        invitations.addPut(invitation);
    }

    if (alreadyRegisteredCount || alreadyInvitedCount) {
        const groupName = group.settings.name.toString();

        if (members.length === 1) {
            if (alreadyInvitedCount) {
                Toast.warning($t('%1Qr', { group: groupName })).show();
            } else {
                Toast.warning($t('%1Rr', { group: groupName })).show();
            }
        } else {
            if (alreadyInvitedCount === 1) {
                Toast.warning($t('%1QS', { group: groupName })).show();
            } else if (alreadyInvitedCount) {
                Toast.warning($t('%1SE', { count: alreadyInvitedCount, group: groupName })).show();
            }

            if (alreadyRegisteredCount === 1) {
                Toast.warning($t('%1SG', { group: groupName })).show();
            } else if (alreadyRegisteredCount) {
                Toast.warning($t('%1UM', { count: alreadyRegisteredCount, group: groupName })).show();
            }
        }
    }

    if (invitations.getPuts().length === 0) {
        return;
    }

    try {
        const response = await context.authenticatedServer.request({
            method: 'PATCH',
            path: '/registration-invitations',
            body: invitations,
            owner,
            decoder: new ArrayDecoder(RegistrationInvitation as Decoder<RegistrationInvitation>),
        });

        const responseInvitations: RegistrationInvitation[] = response.data;

        // update the invitations of the member
        for (const invitation of responseInvitations) {
            const member = members.find(m => m.member.id === invitation.member.id);
            if (member && !member.member.registrationInvitations.find(i => i.id === invitation.id)) {
                member.member.registrationInvitations.push(invitation);
            }
        }

        if (responseInvitations.length > 0) {
            RegistrationInvitationEventBus.sendEvent('updated', {
                groupIds: new Set([group.id]),
                // the members table should only be refreshed if the items were fetched from the server because the reference of the items will be different then the objects of the rows, therefore setting the invitations will not update the column with invitations
                origin: wereItemsFetched ? 'members-table-async' : 'members-table-sync',
            }).catch(reportCaughtException('browser.application.event_listener'));
        }

        const successMessage = responseInvitations.length === 1
            ? $t('%Zet', { name: responseInvitations[0].member.name })
            : $t('%Zeh', { count: responseInvitations.length });
        new Toast(successMessage, 'success green').show();
    } catch (e) {
        reportBrowserException('browser.components.member_action_builder', e);
        console.error(e);
        Toast.fromError(e).show();
        return;
    }
}

export async function deleteInvitationsForMembers({ members, group, context, owner, wereItemsFetched }: { members: PlatformMember[]; group: Group; context: SessionContext; owner: any; wereItemsFetched: boolean }) {
    const invitations: PatchableArrayAutoEncoder<RegistrationInvitationRequest> = new PatchableArray();

    for (const member of members) {
        for (const invitation of member.member.registrationInvitations.filter(i => i.group.id === group.id)) {
            invitations.addDelete(invitation.id);
        }
    }

    if (invitations.getDeletes().length === 0) {
        const groupName = group.settings.name.toString();
        Toast.warning(members.length === 1
            ? $t('%1Qh', { group: groupName })
            : $t('%Zef', { group: groupName })).show();
        return;
    }

    try {
        await context.authenticatedServer.request({
            method: 'PATCH',
            path: '/registration-invitations',
            body: invitations,
            owner,
        });

        for (const invitationId of invitations.getDeletes()) {
            for (const registrationInvitations of members.map(m => m.member.registrationInvitations)) {
                const indexOfInvitation = registrationInvitations.findIndex(i => i.id === invitationId);
                if (indexOfInvitation !== -1) {
                    registrationInvitations.splice(indexOfInvitation, 1);
                    break;
                }
            }
        }

        RegistrationInvitationEventBus.sendEvent('updated', {
            groupIds: new Set([group.id]),
            origin: wereItemsFetched ? 'members-table-async' : 'members-table-sync',
            deleted: invitations.getDeletes().map(id => ({ id })),
        }).catch(reportCaughtException('browser.application.event_listener'));
    } catch (e) {
        reportBrowserException('browser.components.member_action_builder', e);
        console.error(e);
        Toast.fromError(e).show();
        return;
    }

    const successMessage = members.length === 1
        ? $t('%1RC', { name: members[0].member.name })
        : $t('%Zex', { count: members.length });
    new Toast(successMessage, 'success green').show();
}

export function getCategoryTreeOfGroupsLinkedToWaitingList({ waitingList, periods }: { waitingList: Group; periods: OrganizationRegistrationPeriod[] }): null | GroupCategoryTree {
    const isWaitingList = waitingList.type === GroupType.WaitingList;
    if (!isWaitingList) {
        return null;
    }

    const period = periods.find(p => p.period.id === waitingList.periodId);
    if (!period) {
        return null;
    }

    return period.getCategoryTree({
        admin: true,
        filterGroups: group => group.waitingList !== null && group.waitingList.id === waitingList.id,
    });
}
