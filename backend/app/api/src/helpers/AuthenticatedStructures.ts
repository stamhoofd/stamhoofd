import { logs, SeverityNumber, trace } from '@opentelemetry/api';
import { instrument, withSpan } from '@stamhoofd/common-opentelemetry-decorators';
import { reportException, SimpleError } from '@stamhoofd/common-errors';
import type {
    AuditLog,
    Document,
    EventNotification,
    MemberWithUsersRegistrationsAndGroups,
    Order,
    Ticket,
} from '@stamhoofd/models';
import {
    BalanceItem,
    CachedBalance,
    EmailRecipient,
    Event,
    Group,
    Invoice,
    JudicialRecord,
    Member,
    MemberPlatformMembership,
    MemberResponsibilityRecord,
    Organization,
    OrganizationRegistrationPeriod,
    Payment,
    Platform as PlatformModel,
    Registration,
    RegistrationInvitation,
    RegistrationPeriod,
    User,
    Webshop,
} from '@stamhoofd/models';
import type { EmailRecipient as EmailRecipientStruct, PaymentGeneral } from '@stamhoofd/structures';
import {
    BaseOrganization,
    getAppHost,
    ImpersonatedBy,
    MemberJudicialRecord,
    OrganizationPrivateMetaData,
} from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    Payment as PaymentStruct,
    AuditLogReplacement,
    AuditLogReplacementType,
    AuditLog as AuditLogStruct,
    BalanceItem as BalanceItemStruct,
    DetailedReceivableBalance,
    Document as DocumentStruct,
    EventNotification as EventNotificationStruct,
    Event as EventStruct,
    GenericBalance,
    Group as GroupStruct,
    GroupType,
    InvitationGroupData,
    InvitationMemberData,
    InvoicedBalanceItem,
    InvoiceStruct,
    MemberPlatformMembership as MemberPlatformMembershipStruct,
    MemberRegistrationInvitation,
    MembersBlob,
    MemberWithRegistrationsBlob,
    NamedObject,
    OrganizationRegistrationPeriod as OrganizationRegistrationPeriodStruct,
    Organization as OrganizationStruct,
    PaymentCustomer,
    PrivateOrder,
    PrivateWebshop,
    ReceivableBalanceObject,
    ReceivableBalanceObjectContact,
    ReceivableBalancePicture,
    ReceivableBalance as ReceivableBalanceStruct,
    ReceivableBalanceType,
    RegistrationInvitation as RegistrationInvitationStruct,
    RegistrationsBlob,
    RegistrationWithMemberBlob,
    TicketPrivate,
    UserWithMembers,
    WebshopMetaData,
    WebshopPreview,
    WebshopPrivateMetaData,
    Webshop as WebshopStruct,
} from '@stamhoofd/structures';
import { Sorter } from '@stamhoofd/utility';

import { SQL } from '@stamhoofd/node-sql';
import { Formatter } from '@stamhoofd/utility';
import { getCensoredPatchList } from '../audit-logs/censoredPatchItems.js';
import { BelcotaxDocumentStateService } from '../services/belcotax/BelcotaxDocumentStateService.js';
import { isBelcotaxEnabled } from '../services/belcotax/isBelcotaxEnabled.js';
import { judicialRecordReviewedBy } from './judicialRecordStatus.js';
import { CreditUsageService } from '../services/CreditUsageService.js';
import { Context } from './Context.js';
import { fillRecipientReplacements } from './EmailBuilder.js';
import { loadProviderPaymentIds } from './loadProviderPaymentIds.js';
import { ProfilePictureService } from '../services/ProfilePictureService.js';
import { TwoFactorHelper } from './TwoFactorHelper.js';

const tracer = trace.getTracer('@stamhoofd/backend');
const logger = logs.getLogger('@stamhoofd/backend');

/**
 * Builds authenticated structures for the current user
 */
export class AuthenticatedStructures {
    static async paymentGeneral(
        payment: Payment,
        checkPermissions = true,
    ): Promise<PaymentGeneral> {
        return (await this.paymentsGeneral([payment], checkPermissions))[0];
    }

    /**
     *
     * @param payments
     * @param checkPermissions Only set to undefined when not returned in the API + not for public use
     * @returns
     */
    static async paymentsGeneral(
        payments: Payment[],
        checkPermissions = true,
    ): Promise<PaymentGeneral[]> {
        if (payments.length === 0) {
            return [];
        }

        const { balanceItemPayments, balanceItems } = await Payment.loadBalanceItems(payments);

        if (checkPermissions) {
            // Note: permission checking is moved here for performacne to avoid loading the data multiple times
            const permissionDenied = () =>
                new SimpleError({
                    code: 'permission_denied',
                    message: 'Permission denied',
                    human: $t('%FW'),
                });

            if (
                balanceItems.length > 0 &&
                !(await Context.optionalAuth?.canAccessBalanceItems(
                    balanceItems,
                    PermissionLevel.Read,
                ))
            ) {
                throw permissionDenied();
            }

            // Payments without balance items are not covered by the check above
            const balanceItemIds = new Set(balanceItems.map((b) => b.id));
            const checkedPaymentIds = new Set(
                balanceItemPayments
                    .filter((p) => balanceItemIds.has(p.balanceItemId))
                    .map((p) => p.paymentId),
            );
            for (const payment of payments) {
                if (checkedPaymentIds.has(payment.id)) {
                    continue;
                }

                if (!(await Context.optionalAuth?.canReadPaymentWithoutBalanceItems(payment))) {
                    throw permissionDenied();
                }
            }
        }

        // A payout tells an organization's whole story: its total, the bank reference and our sync
        // diagnostics. Being able to read a payment (e.g. as the manager of the member who made it)
        // is not enough — only someone who may manage the organization's payments sees them
        // The same rule applies to the id of the payment at the payment provider
        const canManagePayments =
            checkPermissions &&
            !!Context.user &&
            !!Context.user.permissions &&
            (
                await Promise.all(
                    Formatter.uniqueArray(payments.map((p) => p.organizationId)).map(
                        async (organizationId) =>
                            !!Context.optionalAuth?.checkScope(organizationId) &&
                            !!(await Context.optionalAuth?.canManagePayments(organizationId)),
                    ),
                )
            ).every((allowed) => allowed);

        const { payingOrganizations } = await Payment.loadPayingOrganizations(payments);
        const { paymentSettlements, settlements } = canManagePayments
            ? await Payment.loadSettlements(payments)
            : { paymentSettlements: [], settlements: [] };

        const structures = Payment.getGeneralStructureFromRelations(
            {
                payments,
                balanceItemPayments,
                balanceItems,
                payingOrganizations,
                paymentSettlements,
                settlements,
            },
            canManagePayments,
        );

        const creditUsages = await CreditUsageService.getForPayments(payments);
        for (const structure of structures) {
            structure.creditUsages = creditUsages.get(structure.id) ?? [];
        }

        if (canManagePayments) {
            await loadProviderPaymentIds(structures);
        }

        return structures;
    }

    /**
     *
     * @param payments
     * @param checkPermissions Only set to undefined when not returned in the API + not for public use
     * @returns
     */
    static async payments(payments: Payment[]): Promise<PaymentStruct[]> {
        if (payments.length === 0) {
            return [];
        }

        return payments.map((p) => {
            return PaymentStruct.create(p);
        });
    }

    static async invoices(
        invoices: Invoice[],
        incldueSettlements = false,
    ): Promise<InvoiceStruct[]> {
        if (invoices.length === 0) {
            return [];
        }

        const { invoicedBalanceItems } = await Invoice.loadBalanceItems(invoices);

        const paymentModels = await Payment.select()
            .where(
                'invoiceId',
                invoices.map((i) => i.id),
            )
            .fetch();
        const payments = await this.paymentsGeneral(paymentModels, incldueSettlements);

        return invoices.map((invoice) => {
            const items = invoicedBalanceItems.filter((i) => i.invoiceId === invoice.id);
            return InvoiceStruct.create({
                ...invoice,
                items: items.map((item) => {
                    return InvoicedBalanceItem.create(item);
                }),
                payments: payments.filter((p) => p.invoiceId === invoice.id),
            });
        });
    }

    static async group(group: Group) {
        return (await this.groups([group]))[0];
    }

    static async groups(groups: Group[]) {
        const waitingListIds = Formatter.uniqueArray(
            groups.map((g) => g.waitingListId).filter((id) => id !== null),
        );

        const waitingLists: Group[] = [];
        const waitingListsToFetch: string[] = [];

        for (const waitingListId of waitingListIds) {
            const existingGroup = groups.find((g) => g.id === waitingListId);

            if (existingGroup) {
                waitingLists.push(existingGroup);
            } else {
                waitingListsToFetch.push(waitingListId);
            }
        }

        if (waitingListsToFetch.length) {
            const fetchedWaitingLists = await Group.getByIDs(...waitingListsToFetch);
            waitingLists.push(...fetchedWaitingLists);
        }

        const structs: GroupStruct[] = [];
        for (const group of groups) {
            const waitingList = waitingLists.find((g) => g.id === group.waitingListId) ?? null;
            let waitingListStruct = waitingList ? GroupStruct.create(waitingList) : null;
            if (
                waitingList &&
                waitingListStruct &&
                !(await Context.optionalAuth?.canAccessGroup(waitingList))
            ) {
                waitingListStruct.privateSettings = null;
            }

            if (waitingListStruct?.deletedAt) {
                waitingListStruct = null;
            }

            const struct = GroupStruct.create({
                ...group,
                waitingList: waitingListStruct,
            });

            if (!(await Context.optionalAuth?.canAccessGroup(group))) {
                struct.privateSettings = null;
            }

            structs.push(struct);
        }

        return structs;
    }

    /** Loads period data in batches and assembles the registration periods visible to the caller. */
    @instrument('organization.period_groups', { tracer })
    static async organizationRegistrationPeriods(
        organizationRegistrationPeriods: OrganizationRegistrationPeriod[],
        periods?: RegistrationPeriod[],
        options?: { forceGroupIds?: string[] },
    ) {
        if (organizationRegistrationPeriods.length === 0) {
            return [];
        }

        const periodIds = periods
            ? Formatter.uniqueArray(periods.map((p) => p.id))
            : Formatter.uniqueArray(organizationRegistrationPeriods.map((p) => p.periodId));

        if (!periods) {
            periods = await RegistrationPeriod.getByIDs(...periodIds);
        }

        const organizationIds = Formatter.uniqueArray(
            organizationRegistrationPeriods.map((r) => r.organizationId),
        );

        const groupIds = Formatter.uniqueArray([
            ...organizationRegistrationPeriods.flatMap((p) =>
                p.settings.categories.flatMap((c) => c.groupIds),
            ),
            ...(options?.forceGroupIds ?? []),
        ]);

        let groups: Group[] = [];

        const whereWaitingList = SQL.where('organizationId', organizationIds)
            .and('periodId', periodIds)
            .and('type', GroupType.WaitingList)
            .and('eventId', null)
            .and('deletedAt', null);

        if (groupIds.length) {
            const whereGroupIds = SQL.where('id', groupIds);

            if (organizationIds.length && periodIds.length) {
                groups = await Group.select()
                    .where(whereGroupIds)
                    .orWhere(whereWaitingList)
                    .fetch();
            } else {
                groups = await Group.select().where(whereGroupIds).fetch();
            }
        } else if (organizationIds.length && periodIds.length) {
            groups = await Group.select().where(whereWaitingList).fetch();
        }

        const groupStructs = await this.groups(groups);

        const structs: OrganizationRegistrationPeriodStruct[] = [];
        for (const organizationPeriod of organizationRegistrationPeriods) {
            const period = periods.find((p) => p.id === organizationPeriod.periodId) ?? null;
            if (!period) {
                continue;
            }

            const struct = OrganizationRegistrationPeriodStruct.create({
                ...organizationPeriod,
                period: period.getStructure(),
                groups: groupStructs
                    .filter((gg) => {
                        if (gg.organizationId !== organizationPeriod.organizationId) {
                            return false;
                        }

                        if (gg.periodId !== organizationPeriod.periodId) {
                            return false;
                        }

                        return true;
                    })
                    .sort(GroupStruct.defaultSort),
            });

            structs.push(struct);
        }

        return structs;
    }

    static async organizationRegistrationPeriod(
        organizationRegistrationPeriod: OrganizationRegistrationPeriod,
        periods?: RegistrationPeriod[],
    ) {
        return (
            await this.organizationRegistrationPeriods([organizationRegistrationPeriod], periods)
        )[0];
    }

    static async webshop(webshop: Webshop) {
        if (await Context.optionalAuth?.canAccessWebshop(webshop)) {
            return PrivateWebshop.create(webshop);
        }
        return this.publicWebshop(webshop);
    }

    static publicWebshop(webshop: Webshop): WebshopStruct {
        const struct = WebshopStruct.create(webshop);
        struct.meta = this.publicWebshopMeta(struct.meta);
        return struct;
    }

    /**
     * A floor plan that is only used to trace a hall is not meant for customers
     */
    private static publicWebshopMeta(meta: WebshopMetaData): WebshopMetaData {
        if (!meta.seatingPlans.some((p) => p.masterplan?.elements.some((e) => e.onlyInEditor))) {
            return meta;
        }
        const cloned = meta.clone();
        for (const { masterplan } of cloned.seatingPlans) {
            if (masterplan) {
                masterplan.elements = masterplan.elements.filter((e) => !e.onlyInEditor);
            }
        }
        return cloned;
    }

    static async organization(organization: Organization): Promise<OrganizationStruct> {
        return (await this.organizations([organization]))[0];
    }

    static async webshopPreview(webshop: Webshop) {
        const preview = WebshopPreview.create(webshop);
        if (!(await Context.optionalAuth?.canAccessWebshop(webshop))) {
            preview.privateMeta = WebshopPrivateMetaData.create({});
            preview.meta = this.publicWebshopMeta(preview.meta);
        }
        return preview;
    }

    static async baseOrganizations(organizations: Organization[]): Promise<BaseOrganization[]> {
        if (organizations.length === 0) {
            return [];
        }

        return organizations.map((o) => {
            return BaseOrganization.create(o);
        });
    }

    /** Assembles organization responses with their registration periods and accessible webshops. */
    @instrument('organization.assemble', { tracer })
    static async organizations(organizations: Organization[]): Promise<OrganizationStruct[]> {
        if (organizations.length === 0) {
            return [];
        }

        const periodIdOrganizationsMap = new Map<string, Organization[]>();
        const organizationIdsToGetWebshopsFor: string[] = [];

        for (const organization of organizations) {
            const periodId = organization.periodId;
            const array = periodIdOrganizationsMap.get(periodId);
            if (array !== undefined) {
                array.push(organization);
            } else {
                periodIdOrganizationsMap.set(periodId, [organization]);
            }
        }

        // Get registration period and whether private data can be accessed for each organization
        const organizationData: Map<
            string,
            {
                organizationRegistrationPeriod: OrganizationRegistrationPeriodStruct;
                canAccessPrivateData: boolean;
                doesFrontendExpectPrivateMeta: boolean;
            }
        > = new Map();
        const allPeriodIds = periodIdOrganizationsMap.keys();
        const allPeriods = await RegistrationPeriod.getByIDs(...allPeriodIds);
        const periodMap = new Map<string, RegistrationPeriod>(allPeriods.map((p) => [p.id, p]));

        for (const [periodId, organizations] of periodIdOrganizationsMap.entries()) {
            const result = await OrganizationRegistrationPeriod.where({
                periodId,
                organizationId: {
                    sign: 'IN',
                    value: Formatter.uniqueArray(organizations.map((o) => o.id)),
                },
            });
            const period = periodMap.get(periodId);
            if (!period) {
                throw new Error('Registration period not found');
            }

            // Automatically create missing organization periods for now
            for (const organization of organizations) {
                const organizationPeriodModel = result.find(
                    (r) => r.organizationId === organization.id,
                );
                if (!organizationPeriodModel) {
                    result.push(await organization.getPeriod());
                }
            }

            // Do this onece per period, because otherwise we can't optimize fetching the groups for each period
            const organizationRegistrationPeriods = await this.organizationRegistrationPeriods(
                result,
                [period],
            );

            for (const organization of organizations) {
                const organizationId = organization.id;
                const organizationPeriodModel = result.find(
                    (r) => r.organizationId === organizationId,
                );
                if (organizationPeriodModel) {
                    const organizationRegistrationPeriod = organizationRegistrationPeriods.find(
                        (o) => o.id === organizationPeriodModel.id,
                    );
                    if (!organizationRegistrationPeriod) {
                        throw new Error(
                            'Organization registration period not found for id ' +
                                organizationPeriodModel.id,
                        );
                    }

                    // check if private data can be accessed
                    const canAccessPrivateData =
                        (await Context.optionalAuth?.canAccessPrivateOrganizationData(
                            organization,
                        )) ?? false;
                    const doesFrontendExpectPrivateMeta =
                        canAccessPrivateData ||
                        ((await Context.optionalAuth?.doesFrontendExpectPrivateMeta(
                            organization,
                        )) ??
                            false);

                    if (canAccessPrivateData) {
                        organizationIdsToGetWebshopsFor.push(organization.id);
                    }
                    organizationData.set(organizationId, {
                        organizationRegistrationPeriod,
                        canAccessPrivateData,
                        doesFrontendExpectPrivateMeta,
                    });
                } else {
                    // Should never happen
                    throw new Error(
                        'Organization registration period model not found for organization id ' +
                            organizationId +
                            ' and period id ' +
                            periodId,
                    );
                }
            }
        }

        const webshopPreviews = await withSpan(
            'organization.webshop_previews',
            async () => {
                const webshops =
                    organizationIdsToGetWebshopsFor.length > 0
                        ? await Webshop.where(
                              {
                                  organizationId: {
                                      sign: 'IN',
                                      value: organizationIdsToGetWebshopsFor,
                                  },
                              },
                              {
                                  select: Webshop.selectColumnsWithout(
                                      undefined,
                                      'products',
                                      'categories',
                                  ),
                              },
                          )
                        : [];

                const previews = new Map<string, WebshopPreview[]>();
                for (const w of webshops) {
                    if (!(await Context.auth.canAccessWebshop(w))) {
                        continue;
                    }

                    const organizationId = w.organizationId;
                    const array = previews.get(organizationId);
                    const preview = await this.webshopPreview(w);

                    if (array) {
                        array.push(preview);
                    } else {
                        previews.set(organizationId, [preview]);
                    }
                }
                return previews;
            },
            { tracer },
        );

        // Create organization structs
        const results: OrganizationStruct[] = [];

        for (const organization of organizations) {
            const registrationPeriod = periodMap.get(organization.periodId);
            if (!registrationPeriod) {
                void reportException({
                    error: new Error(
                        'Registration period missing while building organization structure',
                    ),
                    boundary: 'backend.organization.structure_missing_period',
                    logger,
                    body: 'Registration period is undefined',
                });
                continue;
            }

            const organizationId = organization.id;
            const data = organizationData.get(organizationId);
            if (data === undefined) {
                void reportException({
                    error: new Error(
                        'Organization data missing while building organization structure',
                    ),
                    boundary: 'backend.organization.structure_missing_data',
                    logger,
                    body: 'Organization data is undefined',
                });
                continue;
            }

            let result: OrganizationStruct;

            const period = data.organizationRegistrationPeriod;
            const baseStruct = organization.getBaseStructure();

            if (data.canAccessPrivateData) {
                result = OrganizationStruct.create({
                    ...baseStruct,
                    period,
                    privateMeta: organization.privateMeta.removedPrivateKeys,
                    webshops: webshopPreviews
                        .get(organization.id)
                        ?.sort((a, b) => Sorter.byDateValue(b.createdAt, a.createdAt)),
                });
            } else {
                result = OrganizationStruct.create({
                    ...baseStruct,
                    period,
                    privateMeta: data.doesFrontendExpectPrivateMeta
                        ? OrganizationPrivateMetaData.create({})
                        : undefined,
                });
            }

            if (Context.optionalAuth?.hasPlatformFullAccess()) {
                result.anonymizeAfter = organization.anonymizeAfter;
                result.anonymizedAt = organization.anonymizedAt;
            }

            results.push(result);
        }

        return results;
    }

    static async adminOrganizations(organizations: Organization[]): Promise<OrganizationStruct[]> {
        const structs: OrganizationStruct[] = [];

        for (const organization of organizations) {
            const base = organization.getBaseStructure();
            if (Context.auth.hasPlatformFullAccess()) {
                base.anonymizeAfter = organization.anonymizeAfter;
                base.anonymizedAt = organization.anonymizedAt;
            }
            structs.push(base);
        }

        return Promise.resolve(structs);
    }

    static async userWithMembers(
        user: User,
        options?: { impersonatedBy?: User | null },
    ): Promise<UserWithMembers> {
        const members = await Member.getMembersWithRegistrationForUser(user);
        const filtered: MemberWithUsersRegistrationsAndGroups[] = [];
        for (const member of members) {
            if (STAMHOOFD.userMode === 'organization') {
                if (!Context.organization) {
                    // Don't list any members
                    continue;
                }
                if (member.organizationId !== Context.organization.id) {
                    continue;
                }
            }
            if (await Context.auth.canAccessMember(member, PermissionLevel.Read)) {
                filtered.push(member);
            }
        }

        const impersonatedBy = options?.impersonatedBy;

        const struct = UserWithMembers.create({
            ...user,
            hasAccount: user.hasAccount(),
            hasPassword: user.hasPasswordBasedAccount(),
            profilePicture: ProfilePictureService.getForUser(user, filtered),

            // Always include the current context organization - because it is possible we switch organization and we don't want to refetch every time
            members: await this.membersBlob(filtered, true, user),

            impersonatedBy: impersonatedBy
                ? ImpersonatedBy.create({
                      id: impersonatedBy.id,
                      email: impersonatedBy.email,
                      firstName: impersonatedBy.firstName,
                      lastName: impersonatedBy.lastName,
                  })
                : null,
        });
        await TwoFactorHelper.fillTwoFactorStatus([struct]);
        return struct;
    }

    /**
     * This version only returns connected members that are 1:1, skips other members
     */
    static async usersWithMembers(users: User[]): Promise<UserWithMembers[]> {
        const structs: UserWithMembers[] = [];
        const memberIds = Formatter.uniqueArray(
            users.map((u) => u.memberId).filter((id) => id !== null),
        );
        const members = memberIds.length > 0 ? await Member.getBlobByIds(...memberIds) : [];

        for (const user of users) {
            const filteredMembers = user.memberId
                ? members.filter((m) => m.id === user.memberId)
                : [];
            structs.push(
                UserWithMembers.create({
                    ...user,
                    hasAccount: user.hasAccount(),
                    hasPassword: user.hasPasswordBasedAccount(),
                    profilePicture: ProfilePictureService.getForUser(user, filteredMembers),
                    members: await this.membersBlob(filteredMembers, false),
                }),
            );
        }

        await TwoFactorHelper.fillTwoFactorStatus(structs);

        return structs;
    }

    static async members(
        members: MemberWithUsersRegistrationsAndGroups[],
    ): Promise<MemberWithRegistrationsBlob[]> {
        return (await this.membersBlob(members, false)).members;
    }

    static async membersBlob(
        members: MemberWithUsersRegistrationsAndGroups[],
        includeContextOrganization = false,
        includeUser?: User,
        options?: { forAdminCartCalculation?: boolean },
    ): Promise<MembersBlob> {
        if (members.length === 0 && !includeUser) {
            return MembersBlob.create({ members: [], organizations: [] });
        }

        const platform = await PlatformModel.getSharedStruct();
        const organizations = new Map<string, Organization>();
        const relevantPeriodIds = Formatter.uniqueArray(
            [
                platform.period.previousPeriodId,
                platform.period.id,
                platform.period.nextPeriodId,
                Context.organization?.periodId ?? null,
            ].filter((id) => id !== null),
        ) as string[];

        const registrationIds = Formatter.uniqueArray(
            members.flatMap((m) => m.registrations.map((r) => r.id)),
        );

        // This code is a bit messy, we need to optimize it a bit. But it is this complex because it tries
        // to load as many relations as possible in advance in one go, to avoid doing queries inside the loops.
        // this is very important as this method is called very often.

        // Load responsibilities
        const responsibilities =
            members.length > 0
                ? await MemberResponsibilityRecord.select()
                      .where(
                          'memberId',
                          members.map((m) => m.id),
                      )
                      .where(SQL.where('endDate', null).or('endDate', '>', new Date()))
                      .fetch()
                : [];
        const platformMemberships =
            members.length > 0
                ? await MemberPlatformMembership.select()
                      .where(
                          'memberId',
                          members.map((m) => m.id),
                      )
                      .where('deletedAt', null)
                      .where('periodId', relevantPeriodIds)
                      .fetch()
                : [];

        // The judicial record of each member, one row per member at most. Without it the member list and the
        // member view would disagree, the list reading the status from SQL and the view falling back to
        // Required for an approved member.
        const judicialRecords =
            members.length > 0
                ? await JudicialRecord.select()
                      .where(
                          'memberId',
                          members.map((m) => m.id),
                      )
                      .fetch()
                : [];

        const registrationInvitations =
            members.length > 0
                ? await RegistrationInvitation.select()
                      .where(
                          'memberId',
                          members.map((m) => m.id),
                      )
                      .fetch()
                : [];

        const memberRegistrationInvitations: Map<string, MemberRegistrationInvitation[]> =
            registrationInvitations.length > 0
                ? await this.memberRegistrationInvitations(registrationInvitations)
                : new Map();

        // Load organizations
        const organizationIds = responsibilities
            .map((r) => r.organizationId)
            .concat(platformMemberships.map((r) => r.organizationId))
            .filter((id) => id !== null);

        if (includeUser) {
            for (const organizationId of includeUser.permissions?.organizationPermissions.keys() ??
                []) {
                if (
                    includeContextOrganization ||
                    organizationId !== Context.auth.organization?.id
                ) {
                    organizationIds.push(organizationId);
                }
            }
        }

        if (STAMHOOFD.singleOrganization && !Context.auth.organization) {
            organizationIds.push(STAMHOOFD.singleOrganization);
        }

        const membershipOrganizationId = platform.membershipOrganizationId;
        if (membershipOrganizationId && Context.auth.hasSomePlatformAccess()) {
            if (await Context.auth.hasSomeAccess(membershipOrganizationId)) {
                organizationIds.push(membershipOrganizationId);
            }
        }

        for (const member of members) {
            if (member.organizationId) {
                organizationIds.push(member.organizationId);
            }
            for (const registration of member.registrations) {
                organizationIds.push(registration.organizationId);
            }
        }

        // Now fetch organizations
        // todo: optimize this
        for (const id of organizationIds) {
            if (includeContextOrganization || id !== Context.auth.organization?.id) {
                const found = organizations.get(id);
                if (!found) {
                    const organization = await Context.auth.getOrganization(id);
                    organizations.set(organization.id, organization);
                }
            }
        }

        // Already fetch these organizations fully, because then we can reuse the groups in here
        const activeOrganizations: Organization[] = [];

        for (const organization of organizations.values()) {
            if (organization.active || (await Context.auth.hasFullAccess(organization.id))) {
                activeOrganizations.push(organization);
            }
        }
        const organizationStructs = await this.organizations(activeOrganizations);

        let groupIds = Formatter.uniqueArray([
            ...members
                .flatMap((m) => m.registrations.map((r) => r.groupId))
                .filter((id) => id !== null),
            ...responsibilities.map((r) => r.groupId).filter((id) => id !== null),
        ]);

        // Set gropus that we already loaded
        const allGroups = new Map<string, GroupStruct>();
        for (const organization of organizationStructs) {
            for (const group of organization.period.groups) {
                allGroups.set(group.id, group);
            }
        }

        const preloadedGroupModels: Map<string, Group> = new Map();

        for (const member of members) {
            for (const registration of member.registrations) {
                if (
                    !allGroups.has(registration.groupId) &&
                    !preloadedGroupModels.has(registration.groupId)
                ) {
                    preloadedGroupModels.set(registration.group.id, registration.group);
                }
            }
        }

        // Remove duplicates and already loaded ones
        groupIds = groupIds.filter((id) => !allGroups.has(id) && !preloadedGroupModels.has(id));
        const groups =
            groupIds.length > 0
                ? [...preloadedGroupModels.values(), ...(await Group.getByIDs(...groupIds))]
                : [...preloadedGroupModels.values()];
        if (groupIds.length > 0 && STAMHOOFD.environment === 'development') {
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'Doing extra group query for groups',
            });
        }
        const groupStructs = await this.groups(groups);
        for (const group of groupStructs) {
            allGroups.set(group.id, group);
        }

        const balances = await CachedBalance.getForObjects(
            registrationIds,
            null,
            ReceivableBalanceType.registration,
        );
        const memberIds = members.map((m) => m.id);
        const allMemberBalances = Context.organization
            ? await CachedBalance.getForObjects(
                  memberIds,
                  Context.organization.id,
                  ReceivableBalanceType.member,
              )
            : [];

        // Delete organizations that no longer exist in the permissions of the user
        /* if (includeUser) {
            for (const organizationId of includeUser.permissions?.organizationPermissions.keys() ?? []) {
                if (includeContextOrganization || organizationId !== Context.auth.organization?.id) {
                    const found = organizations.get(organizationId);
                    if (!found) {
                        try {
                            const organization = await Context.auth.getOrganization(organizationId);
                            organizations.set(organization.id, organization);
                        }
                        catch (e) {
                            if (e.message.includes('Unexpected missing organization')) {
                                // This user has permissions for an organization that is deleted
                                logger.emit({
                                    severityNumber: SeverityNumber.WARN,
                                    body: 'Removing permissions for an organization that no longer exists',
                                });

                                // Remove permissions for this organization
                                if (includeUser.permissions) {
                                    includeUser.permissions.organizationPermissions.delete(organizationId);
                                    await includeUser.save();
                                }
                            }
                            else {
                                throw e;
                            }
                        }
                    }
                }
            }
        } */

        const memberBlobs: MemberWithRegistrationsBlob[] = [];
        for (const member of members) {
            const filtered: (Registration & {
                group: Group;
            })[] = [];
            const userManager = Context.auth.isUserManager(member);

            for (const registration of member.registrations) {
                if (
                    organizations.get(registration.organizationId)?.active ||
                    (Context.auth.organization &&
                        Context.auth.organization.active &&
                        registration.organizationId === Context.auth.organization.id) ||
                    (await Context.auth.hasFullAccess(registration.organizationId))
                ) {
                    if (
                        !!options?.forAdminCartCalculation ||
                        registration.group.settings.implicitlyAllowViewRegistrations ||
                        userManager ||
                        (await Context.auth.canAccessRegistration(
                            registration,
                            PermissionLevel.Read,
                            member,
                        ))
                    ) {
                        filtered.push(registration);
                    }
                }
            }

            member.registrations = filtered;
            const balancesPermission =
                !!options?.forAdminCartCalculation ||
                (await Context.auth.hasFinancialMemberAccess(
                    member,
                    PermissionLevel.Read,
                    Context.organization?.id,
                ));

            let memberBalances: GenericBalance[] = [];

            if (balancesPermission && Context.organization) {
                // Only return balances if in an organization scope and you have permission for the finances of that specific organization AND member
                memberBalances = allMemberBalances
                    .filter(
                        (b) =>
                            member.id === b.objectId &&
                            b.objectType === ReceivableBalanceType.member,
                    )
                    .map((b) => {
                        return GenericBalance.create(b);
                    });
            }

            const blob = MemberWithRegistrationsBlob.create({
                ...member,
                balances: memberBalances,
                registrations: await Promise.all(
                    member.registrations.map(async (r) => {
                        const base = r.getStructure();

                        base.balances = balancesPermission
                            ? balances
                                  .filter(
                                      (b) =>
                                          r.id === b.objectId &&
                                          b.objectType === ReceivableBalanceType.registration,
                                  )
                                  .map((b) => {
                                      return GenericBalance.create(b);
                                  })
                            : [];
                        const g = allGroups.get(r.groupId);
                        if (g) {
                            base.group = g;
                        } else {
                            void reportException({
                                error: new Error('Group not preloaded for registration'),
                                boundary: 'backend.registration.structure_missing_group',
                                logger,
                                body: 'Group not preloaded for registration',
                            });
                        }

                        return base;
                    }),
                ),
                details: member.details,
                users: member.users.map((u) => u.getStructure()),
                platformMemberships: platformMemberships
                    .filter((r) => r.memberId === member.id)
                    .map((r) => MemberPlatformMembershipStruct.create(r)),
            });

            memberBlobs.push(
                await Context.auth.filterMemberData(member, blob, {
                    forAdminCartCalculation: options?.forAdminCartCalculation ?? false,
                    responsibilities: responsibilities.filter((r) => r.memberId === member.id),
                }),
            );
        }

        // After filterMemberData, so we only query for the users we actually return.
        await TwoFactorHelper.fillTwoFactorStatus(memberBlobs.flatMap((b) => b.users));

        for (const blob of memberBlobs) {
            blob.responsibilities = responsibilities
                .filter((r) => r.memberId == blob.id)
                .map((r) => {
                    const group = allGroups.get(r.groupId ?? '') ?? null;
                    return r.getStructure(group);
                });
            blob.registrationInvitations = memberRegistrationInvitations.get(blob.id) ?? [];

            const record = judicialRecords.find((r) => r.memberId === blob.id);
            const member = members.find((m) => m.id === blob.id);

            // The status says something about a person that access to the member does not by itself entitle
            // anyone to. A member reads their own either way.
            const mayReadStatus =
                member !== undefined &&
                (Context.auth.isUserManager(member) ||
                    (await Context.auth.canViewJudicialRecordStatus(member)));

            // identityMatches is answered here rather than in the struct: the hash is a backend concern and
            // the frontend has no business being able to recompute one.
            blob.judicialRecord =
                record && member && mayReadStatus
                    ? MemberJudicialRecord.create({
                          reviewDecision: record.reviewDecision,
                          identityMatches: record.identityHash === member.identityHash,
                          // A new delivery replaces the row, so the row is as old as the extract on it
                          deliveredAt: record.createdAt,
                          reviewedAt: record.reviewedAt,
                          hasDocument: (record.file?.reference ?? null) !== null,
                          comment: record.reviewDetails?.comment ?? null,
                          reviewedBy: judicialRecordReviewedBy(record),
                          reviewDetails: (await Context.auth.canReviewJudicialRecord(member))
                              ? record.reviewDetails
                              : null,
                      })
                    : null;
        }

        return MembersBlob.create({
            members: memberBlobs,
            organizations: organizationStructs,
        });
    }

    static async events(events: Event[]): Promise<EventStruct[]> {
        // Load groups
        const groupIds = events.map((e) => e.groupId).filter((id) => id !== null);
        const groups = groupIds.length > 0 ? await Group.getByIDs(...groupIds) : [];
        const groupStructs = await this.groups(groups);

        const result: EventStruct[] = [];

        for (const event of events) {
            const group = groupStructs.find((g) => g.id == event.groupId) ?? null;

            const struct = EventStruct.create({
                ...event,
                group,
            });

            result.push(struct);
        }

        return result;
    }

    static async eventNotification(
        eventNotification: EventNotification,
    ): Promise<EventNotificationStruct> {
        return (await this.eventNotifications([eventNotification]))[0];
    }

    static async registrationsBlob(
        registrations: (Registration & { group: Group })[],
        members: MemberWithUsersRegistrationsAndGroups[],
        includeContextOrganization = false,
        includeUser?: User,
    ): Promise<RegistrationsBlob> {
        const membersBlob = await this.membersBlob(
            members,
            includeContextOrganization,
            includeUser,
        );

        const memberBlobs = membersBlob.members;

        const registrationWithMemberBlobs: RegistrationWithMemberBlob[] = [];
        for (const registration of registrations) {
            const memberBlob = memberBlobs.find((m) => m.id === registration.memberId);
            if (!memberBlob) {
                throw new Error('Member not found');
            }

            let r = memberBlob.registrations.find((r) => r.id === registration.id);

            if (!r) {
                const member = members.find((m) => m.id === registration.memberId);
                const balancesPermission = member
                    ? await Context.auth.hasFinancialMemberAccess(
                          member,
                          PermissionLevel.Read,
                          Context.organization?.id,
                      )
                    : false;
                r = registration.getStructure();
                r.balances = balancesPermission
                    ? (
                          await CachedBalance.getForObjects(
                              [registration.id],
                              null,
                              ReceivableBalanceType.registration,
                          )
                      ).map((b) => {
                          return GenericBalance.create(b);
                      })
                    : [];
                r.group = await this.group(registration.group);

                memberBlob.registrations.push(r);

                // Add organization if missing
                if (!membersBlob.organizations.find((o) => o.id === r!.organizationId)) {
                    const organization = await Context.auth.getOrganization(r!.organizationId);
                    membersBlob.organizations.push(organization.getBaseStructure());
                }
            }

            const struct = RegistrationWithMemberBlob.create({
                ...r,
                member: memberBlob,
            });
            registrationWithMemberBlobs.push(struct);
        }

        return RegistrationsBlob.create({
            registrations: registrationWithMemberBlobs,
            organizations: membersBlob.organizations,
        });
    }

    static async eventNotifications(
        eventNotifications: EventNotification[],
    ): Promise<EventNotificationStruct[]> {
        if (eventNotifications.length === 0) {
            return [];
        }

        // Load events
        const rows = await SQL.select()
            .from('_event_notifications_events')
            .where(
                'event_notificationsId',
                eventNotifications.map((n) => n.id),
            )
            .fetch();

        const eventIdsMapping = new Map<string, string[]>();
        const allEvents = new Set<string>();

        for (const row of rows) {
            const notificationId = row['_event_notifications_events']['event_notificationsId'];
            const eventId = row['_event_notifications_events']['eventsId'];

            if (typeof eventId !== 'string') {
                void reportException({
                    error: new Error('Invalid event ID in notification relation'),
                    boundary: 'backend.event_notification.invalid_event_id',
                    logger,
                    body: 'Invalid event id',
                });
                continue;
            }

            if (typeof notificationId !== 'string') {
                void reportException({
                    error: new Error('Invalid notification ID in event relation'),
                    boundary: 'backend.event_notification.invalid_notification_id',
                    logger,
                    body: 'Invalid notification id',
                });
                continue;
            }

            const array = eventIdsMapping.get(notificationId);
            if (array) {
                array.push(eventId);
            } else {
                eventIdsMapping.set(notificationId, [eventId]);
            }

            allEvents.add(eventId);
        }

        const events = allEvents.size > 0 ? await Event.getByIDs(...Array.from(allEvents)) : [];
        const eventStructs = await this.events(events);
        const organizationIds = Formatter.uniqueArray(
            eventNotifications.map((n) => n.organizationId),
        );
        const organizationModels =
            organizationIds.length > 0 ? await Organization.getByIDs(...organizationIds) : [];
        const userIds = Formatter.uniqueArray(
            eventNotifications
                .flatMap((n) => [n.createdBy, n.submittedBy])
                .filter((id) => id !== null),
        );
        const users = userIds.length > 0 ? await User.getByIDs(...userIds) : [];
        const userStructs = users.map((user) => {
            return NamedObject.create({
                id: user.id,
                name: user.name ?? user.email,
            });
        });

        const result: EventNotificationStruct[] = [];

        for (const notification of eventNotifications) {
            const thisEventStructs =
                eventIdsMapping
                    .get(notification.id)
                    ?.map((id) => eventStructs.find((e) => e.id === id))
                    .filter((e) => !!e) ?? [];
            const organizationModel = organizationModels.find(
                (o) => o.id === notification.organizationId,
            );
            if (!organizationModel) {
                throw new SimpleError({
                    code: 'organization_not_found',
                    message: 'Organization not found',
                    human: $t('%we'),
                });
            }

            const organizationStruct = organizationModel.getBaseStructure();

            const struct = EventNotificationStruct.create({
                ...notification,
                organization: organizationStruct,
                createdBy: notification.createdBy
                    ? userStructs.find((u) => u.id === notification.createdBy)
                    : null,
                submittedBy: notification.submittedBy
                    ? userStructs.find((u) => u.id === notification.submittedBy)
                    : null,
                events: thisEventStructs,
            });

            result.push(struct);
        }

        return result;
    }

    static async orders(orders: Order[]): Promise<PrivateOrder[]> {
        if (orders.length === 0) {
            return [];
        }

        const result: PrivateOrder[] = [];
        const webshopIds = new Set(orders.map((o) => o.webshopId));

        for (const webshopId of webshopIds) {
            const organizationId = orders.find((o) => o.webshopId === webshopId)!.organizationId;

            const canAccess = await Context.auth.canAccessOrder(
                {
                    id: webshopId,
                    organizationId,
                },
                PermissionLevel.Read,
            );

            if (!canAccess) {
                throw new SimpleError({
                    code: 'permission_denied',
                    message: 'Permission denied',
                    human: $t('%wf'),
                });
            }
        }
        const allBalanceItems = await BalanceItem.select()
            .where(
                'orderId',
                orders.map((o) => o.id),
            )
            .fetch();

        for (const order of orders) {
            const balanceItems = allBalanceItems.filter((b) => b.orderId === order.id);

            const struct = PrivateOrder.create({
                ...order,
                balanceItems: await BalanceItem.getStructureWithPrivatePayments(balanceItems),
            });

            result.push(struct);
        }

        return result;
    }

    static async documents(documents: Document[]): Promise<DocumentStruct[]> {
        const result: DocumentStruct[] = [];
        const templateIds = new Set(documents.map((d) => d.templateId));

        for (const templateId of templateIds) {
            const organizationId = documents.find(
                (d) => d.templateId === templateId,
            )!.organizationId;

            const canAccess = await Context.auth.canAccessDocumentTemplate(
                {
                    organizationId,
                },
                PermissionLevel.Read,
            );

            if (!canAccess) {
                throw new SimpleError({
                    code: 'permission_denied',
                    message: 'Permission denied',
                    human: $t('%wg'),
                });
            }
        }

        const belcotaxUpToDate =
            documents.length > 0 && (await isBelcotaxEnabled(Context.organization ?? null))
                ? await BelcotaxDocumentStateService.getUpToDate(documents)
                : new Map<string, boolean | null>();

        for (const document of documents) {
            const struct = DocumentStruct.create({
                ...document,
                belcotaxUpToDate: belcotaxUpToDate.get(document.id) ?? null,
            });

            result.push(struct);
        }

        return result;
    }

    // todo?
    static async tickets(tickets: Ticket[]): Promise<TicketPrivate[]> {
        const result: TicketPrivate[] = [];
        const webshopIds = new Set(tickets.map((t) => t.webshopId));

        for (const webshopId of webshopIds) {
            const organizationId = tickets.find((t) => t.webshopId === webshopId)!.organizationId;

            const canAccess = await Context.auth.canAccessWebshopTickets(
                {
                    id: webshopId,
                    organizationId,
                },
                PermissionLevel.Read,
            );

            if (!canAccess) {
                throw new SimpleError({
                    code: 'permission_denied',
                    message: 'Permission denied',
                    human: $t('%wh'),
                });
            }
        }

        for (const ticket of tickets) {
            const struct = TicketPrivate.create({ ...ticket });

            result.push(struct);
        }

        return result;
    }

    static async receivableBalance(balance: CachedBalance): Promise<ReceivableBalanceStruct> {
        return (await this.receivableBalances([balance]))[0];
    }

    static async receivableBalances(balances: CachedBalance[]): Promise<ReceivableBalanceStruct[]> {
        return (await this.receivableBalancesHelper(balances)).map(({ balance, object }) =>
            ReceivableBalanceStruct.create({ ...balance, object }),
        );
    }

    private static async receivableBalancesHelper(
        balances: CachedBalance[],
    ): Promise<{ balance: CachedBalance; object: ReceivableBalanceObject }[]> {
        if (balances.length === 0) {
            return [];
        }

        for (const balance of balances) {
            if (!(await Context.auth.canAccessReceivableBalance(balance))) {
                throw Context.auth.notFoundOrNoAccess();
            }
        }

        const organizationIds = Formatter.uniqueArray(
            balances
                .filter((b) => b.objectType === ReceivableBalanceType.organization)
                .map((b) => b.objectId),
        );
        const organizations =
            organizationIds.length > 0 ? await Organization.getByIDs(...organizationIds) : [];

        const responsibilities =
            organizationIds.length > 0
                ? await MemberResponsibilityRecord.select()
                      .where('organizationId', organizationIds)
                      .where('endDate', null)
                      .fetch()
                : [];

        const organizationStructs = await this.organizations(organizations);

        const registrationIds = Formatter.uniqueArray([
            ...balances
                .filter((b) => b.objectType === ReceivableBalanceType.registration)
                .map((b) => b.objectId),
        ]);
        const registrations = await Registration.getByIDs(...registrationIds);

        const memberIds = Formatter.uniqueArray([
            ...balances
                .filter((b) => b.objectType === ReceivableBalanceType.member)
                .map((b) => b.objectId),
            ...responsibilities.map((r) => r.memberId),
            ...registrations.map((r) => r.memberId),
        ]);
        const members = memberIds.length > 0 ? await Member.getByIDs(...memberIds) : [];

        const userIds = Formatter.uniqueArray([
            ...balances
                .filter(
                    (b) =>
                        b.objectType === ReceivableBalanceType.user ||
                        b.objectType === ReceivableBalanceType.userWithoutMembers,
                )
                .map((b) => b.objectId),
        ]);
        const users = userIds.length > 0 ? await User.getByIDs(...userIds) : [];
        const platform = await PlatformModel.getSharedStruct();

        const result: { balance: CachedBalance; object: ReceivableBalanceObject }[] = [];

        function getMemberContacts(member: Member, balance: CachedBalance) {
            const url =
                Context.organization && Context.organization.id === balance.organizationId
                    ? 'https://' + getAppHost('registration', Context.organization, false)
                    : '';
            return [
                ...(member.details.getMemberEmails().length
                    ? [
                          ReceivableBalanceObjectContact.create({
                              firstName: member.details.firstName ?? '',
                              lastName: member.details.lastName ?? '',
                              emails: member.details.getMemberEmails(),
                              meta: {
                                  type: 'member',
                                  responsibilityIds: [],
                                  url,
                              },
                          }),
                      ]
                    : []),

                ...(member.details.calculatedParentsHaveAccess ||
                member.details.getMemberEmails().length === 0
                    ? member.details.parents
                          .filter((p) => p.getEmails().length > 0)
                          .map((p) =>
                              ReceivableBalanceObjectContact.create({
                                  firstName: p.firstName ?? '',
                                  lastName: p.lastName ?? '',
                                  emails: p.getEmails(),
                                  meta: {
                                      type: 'parent',
                                      responsibilityIds: [],
                                      url,
                                  },
                              }),
                          )
                    : []),
            ];
        }

        function getMemberCustomers(member: Member): PaymentCustomer[] {
            return [
                ...(member.details.defaultAge >= 14 ||
                member.details.parents.length === 0 ||
                !member.details.calculatedParentsHaveAccess
                    ? [
                          PaymentCustomer.create({
                              firstName: member.details.firstName ?? '',
                              lastName: member.details.lastName ?? '',
                              email: member.details.getMemberEmails()[0] ?? null,
                              phone: member.details.phone,
                          }),
                      ]
                    : []),

                ...(member.details.calculatedParentsHaveAccess ||
                member.details.getMemberEmails().length === 0
                    ? member.details.parents.map((parent) =>
                          PaymentCustomer.create({
                              firstName: parent.firstName ?? '',
                              lastName: parent.lastName ?? '',
                              email: parent.getEmails()[0] ?? null,
                              phone: parent.phone,
                          }),
                      )
                    : []),
            ];
        }

        function getPersonPicture(person: { firstName: string | null; lastName: string | null }) {
            return ReceivableBalancePicture.create({
                initials:
                    Formatter.firstLetters(person.firstName ?? '', 1) +
                    Formatter.firstLetters(person.lastName ?? '', 1),
            });
        }

        for (const balance of balances) {
            let object = ReceivableBalanceObject.create({
                id: balance.objectId,
                name: $t('%Gr'),
            });

            if (balance.objectType === ReceivableBalanceType.organization) {
                const organization =
                    organizationStructs.find((o) => o.id === balance.objectId) ?? null;
                if (organization) {
                    const theseResponsibilities = responsibilities.filter(
                        (r) => r.organizationId === organization.id,
                    );
                    const thisMembers = members.flatMap((m) => {
                        const resp = theseResponsibilities.filter((r) => r.memberId === m.id);
                        return resp.length > 0
                            ? [
                                  {
                                      member: m,
                                      responsibilities: resp,
                                  },
                              ]
                            : [];
                    });

                    object = ReceivableBalanceObject.create({
                        id: balance.objectId,
                        name: organization.name,
                        uri: organization.uri,
                        picture: ReceivableBalancePicture.create({
                            image: organization.meta.squareLogo,
                            initials: Formatter.firstLetters(organization.name, 3),
                            color: organization.meta.color,
                        }),
                        customers: organization.defaultCompanies.map((company) =>
                            PaymentCustomer.create({ company }),
                        ),
                        contacts: thisMembers.map(({ member, responsibilities }) =>
                            ReceivableBalanceObjectContact.create({
                                firstName: member.firstName ?? '',
                                lastName: member.lastName ?? '',
                                emails: member.details.getMemberEmails(),
                                meta: {
                                    type: 'organization',
                                    responsibilityIds: responsibilities.map(
                                        (r) => r.responsibilityId,
                                    ),
                                    url:
                                        organization.dashboardUrl +
                                        '/boekhouding/openstaand/' +
                                        (Context.organization?.uri ?? ''),
                                },
                            }),
                        ),
                    });
                }
            } else if (balance.objectType === ReceivableBalanceType.member) {
                const member = members.find((m) => m.id === balance.objectId) ?? null;
                if (member) {
                    object = ReceivableBalanceObject.create({
                        id: balance.objectId,
                        name: member.details.name,
                        picture: getPersonPicture(member.details),
                        customers: getMemberCustomers(member),
                        contacts: getMemberContacts(member, balance),
                    });
                }
            } else if (balance.objectType === ReceivableBalanceType.registration) {
                const registration = registrations.find((r) => r.id === balance.objectId) ?? null;
                if (!registration) {
                    continue;
                }
                const member = members.find((m) => m.id === registration.memberId) ?? null;
                if (member) {
                    object = ReceivableBalanceObject.create({
                        id: balance.objectId,
                        name: member.details.name,
                        customers: getMemberCustomers(member),
                        contacts: getMemberContacts(member, balance),
                    });
                }
            } else if (
                balance.objectType === ReceivableBalanceType.user ||
                balance.objectType === ReceivableBalanceType.userWithoutMembers
            ) {
                const user = users.find((m) => m.id === balance.objectId) ?? null;
                if (user) {
                    const url =
                        Context.organization && Context.organization.id === balance.organizationId
                            ? 'https://' +
                              getAppHost(
                                  'registration',
                                  Context.organization,
                                  user.permissions?.forOrganization(
                                      Context.organization,
                                      platform,
                                      user.email,
                                      { inheritFromPlatform: false },
                                  )?.isEmpty === false,
                              )
                            : '';
                    object = ReceivableBalanceObject.create({
                        id: balance.objectId,
                        name: user.name || user.email,
                        picture: getPersonPicture(user),
                        customers: [
                            PaymentCustomer.create({
                                firstName: user.firstName,
                                lastName: user.lastName,
                                email: user.email,
                            }),
                        ],
                        contacts: [
                            ReceivableBalanceObjectContact.create({
                                firstName: user.firstName ?? '',
                                lastName: user.lastName ?? '',
                                emails: [user.email],
                                meta: {
                                    responsibilityIds: [],
                                    url,
                                },
                            }),
                        ],
                    });
                }
            }

            result.push({
                balance,
                object,
            });
        }

        return result;
    }

    static async detailedReceivableBalances(
        organizationId: string,
        balances: CachedBalance[],
    ): Promise<DetailedReceivableBalance[]> {
        const items = await this.receivableBalancesHelper(balances);
        const results: DetailedReceivableBalance[] = [];

        for (const { balance, object } of items) {
            const balanceItems = await CachedBalance.balanceForObjects(
                organizationId,
                [balance.objectId],
                balance.objectType,
            );
            const balanceItemsWithPayments =
                await BalanceItem.getStructureWithPayments(balanceItems);

            const result = DetailedReceivableBalance.create({
                ...balance,
                object,
                balanceItems: balanceItemsWithPayments,
                // todo!!!
                payments: [],
            });

            results.push(result);
        }

        return results;
    }

    static async auditLogs(logs: AuditLog[]): Promise<AuditLogStruct[]> {
        const structs: AuditLogStruct[] = [];

        const userIds = Formatter.uniqueArray(
            logs.map((l) => l.userId).filter((id) => id !== null),
        );
        const users = await User.getByIDs(...userIds);
        const organizationsIds = Formatter.uniqueArray(
            logs.map((l) => l.organizationId).filter((id) => id !== null),
        );
        const organizations = await Organization.getByIDs(...organizationsIds);
        const platform = await PlatformModel.getSharedStruct();

        const canAccessIp = Context.auth.hasPlatformFullAccess();

        for (const log of logs) {
            const user = log.userId ? (users.find((u) => u.id === log.userId) ?? null) : null;
            let userStruct: NamedObject | null = null;

            if (user) {
                if (!(await Context.auth.canAccessUser(user))) {
                    if (user.permissions?.forPlatform(platform, user.email)) {
                        userStruct = NamedObject.create({
                            id: '',
                            name: $t('%wi') + ' ' + platform.config.name,
                        });
                    } else {
                        userStruct = NamedObject.create({
                            id: '',
                            name: $t('%Gr'),
                        });
                    }
                } else {
                    userStruct = NamedObject.create({
                        id: user.id,
                        name:
                            user.firstName || user.lastName
                                ? user.firstName + ' ' + user.lastName
                                : user.email,
                    });
                }
            }

            let replacements = log.replacements;

            if (log.organizationId && log.organizationId !== Context.organization?.id) {
                replacements = new Map(log.replacements);
                const org = organizations.find((o) => o.id === log.organizationId);
                replacements.set(
                    'org',
                    AuditLogReplacement.create({
                        id: log.organizationId,
                        value: org?.name ?? $t('%wj'),
                        type: AuditLogReplacementType.Organization,
                    }),
                );
            }

            structs.push(
                AuditLogStruct.create({
                    ...log,
                    replacements,
                    patchList: getCensoredPatchList(log),
                    user: userStruct,
                    // The IP address is private: organization admins never get it, not even for their own organization.
                    ip: canAccessIp ? log.ip : null,
                }),
            );
        }

        return structs;
    }

    /**
     * Stored replacements contain secrets (e.g. unsubscribe tokens), so they are regenerated in preview mode.
     */
    static async emailRecipients(recipients: EmailRecipient[]): Promise<EmailRecipientStruct[]> {
        return await Promise.all(
            (await EmailRecipient.getStructures(recipients)).map(async (r) => {
                const rr = r.getRecipient();
                await fillRecipientReplacements(rr, {
                    organization: Context.organization ?? null,
                    from: null,
                    replyTo: null,
                    forPreview: true,
                    forceRefresh: false,
                });
                r.replacements = rr.replacements;
                return r;
            }),
        );
    }

    static async balanceItems(balanceItems: BalanceItem[]) {
        return balanceItems.map((balanceItem) => {
            return BalanceItemStruct.create({
                ...balanceItem,
            });
        });
    }

    static async balanceItemsWithPayments(balanceItems: BalanceItem[]) {
        return await BalanceItem.getStructureWithPayments(balanceItems);
    }

    static async memberRegistrationInvitations(
        invitations: RegistrationInvitation[],
    ): Promise<Map<string, MemberRegistrationInvitation[]>> {
        const results = new Map<string, MemberRegistrationInvitation[]>();
        const groups = await Group.getByIDs(...invitations.map((i) => i.groupId));

        for (const invitation of invitations) {
            const group = groups.find((g) => g.id === invitation.groupId);
            if (!group) {
                throw new SimpleError({
                    code: 'group_not_found',
                    message: 'Group not found',
                    human: $t('%1SM'),
                });
            }

            const result = MemberRegistrationInvitation.create({
                id: invitation.id,
                group: InvitationGroupData.create({
                    id: invitation.groupId,
                    name: group.settings.name,
                    type: group.type,
                    periodId: group.periodId,
                }),
                organizationId: invitation.organizationId,
                createdAt: invitation.createdAt,
            });

            let array = results.get(invitation.memberId);
            if (!array) {
                array = [result];
                results.set(invitation.memberId, array);
            } else {
                array.push(result);
            }
        }

        return results;
    }

    static async registrationInvitations(
        invitations: RegistrationInvitation[],
    ): Promise<RegistrationInvitationStruct[]> {
        const members = await Member.getByIDs(...invitations.map((i) => i.memberId));
        const groups = await Group.getByIDs(...invitations.map((i) => i.groupId));

        return invitations.map((invitation) => {
            const member = members.find((m) => m.id === invitation.memberId);
            if (!member) {
                throw new SimpleError({
                    code: 'member_not_found',
                    message: 'Member not found',
                    human: $t('%EO'),
                });
            }

            const group = groups.find((g) => g.id === invitation.groupId);
            if (!group) {
                throw new SimpleError({
                    code: 'group_not_found',
                    message: 'Group not found',
                    human: $t('%1SM'),
                });
            }

            return RegistrationInvitationStruct.create({
                id: invitation.id,
                group: InvitationGroupData.create({
                    id: group.id,
                    name: group.settings.name,
                    type: group.type,
                    periodId: group.periodId,
                }),
                organizationId: invitation.organizationId,
                member: InvitationMemberData.create({
                    id: member.id,
                    firstName: member.firstName,
                    lastName: member.lastName,
                    birthDay: member.details.birthDay,
                }),
                createdAt: invitation.createdAt,
            });
        });
    }
}
