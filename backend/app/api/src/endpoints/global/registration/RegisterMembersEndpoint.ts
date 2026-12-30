import { logs, SeverityNumber } from '@opentelemetry/api';
import { AsyncLocalStorage } from 'node:async_hooks';
import { ManyToOneRelation } from '@stamhoofd/node-database';
import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { reportException, SimpleError } from '@stamhoofd/common-errors';
import { Email } from '@stamhoofd/email';
import type {
    MemberWithUsersRegistrationsAndGroups,
    Organization,
    Payment,
    User,
} from '@stamhoofd/models';
import {
    BalanceItem,
    CachedBalance,
    Group,
    Member,
    Platform,
    RateLimiter,
    Registration,
    RegistrationPeriod,
} from '@stamhoofd/models';
import { QueueHandler } from '@stamhoofd/queues';
import type {
    BalanceItem as BalanceItemStruct,
    Group as GroupStruct,
    Organization as OrganizationStruct,
    PlatformMember,
    RegisterCheckout,
    RegisterItem,
} from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    BalanceItemRelation,
    BalanceItemRelationType,
    BalanceItemStatus,
    BalanceItemType,
    GroupType,
    IDRegisterCheckout,
    Payment as PaymentStruct,
    PlatformFamily,
    ReceivableBalanceType,
    RegisterResponse,
    StockReservation,
    TranslatedString,
} from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

import { MemberTrustService } from '../../../services/MemberTrustService.js';
import { AuthenticatedStructures } from '../../../helpers/AuthenticatedStructures.js';
import { recordRegistrationCheckout } from '../../../helpers/CheckoutMetrics.js';
import { Context } from '../../../helpers/Context.js';
import { StaleCheckoutError } from '../../../helpers/StaleCheckoutError.js';
import { updateMemberDetailsUitpasNumber } from '../../../helpers/updateMemberDetailsUitpasNumber.js';
import { BalanceItemService } from '../../../services/BalanceItemService.js';
import { GroupService } from '../../../services/GroupService.js';
import { PaymentService } from '../../../services/PaymentService.js';
import { RegistrationService } from '../../../services/RegistrationService.js';

const logger = logs.getLogger('@stamhoofd/backend');
type Params = Record<string, never>;
type Query = undefined;
type Body = IDRegisterCheckout;
type ResponseBody = RegisterResponse;

export const demoLimiter = new RateLimiter({
    limits: [
        {
            // Max 10 per hour
            limit: 10,
            duration: 60 * 1000 * 60,
        },
        {
            // Max 20 a day
            limit: 20,
            duration: 24 * 60 * 1000 * 60,
        },
    ],
});

/**
 * The HTTP server closes a connection after 61 seconds without activity (see boot.ts). A checkout
 * that waited this long still has enough time to finish under a high load.
 */
const maxQueueWaitTime = 30_000;

export type RegistrationWithMemberAndGroup = Registration & { member: Member } & { group: Group };

type CheckoutContext = {
    organization: Organization;
    user: User;
    whoWillPayNow: 'member' | 'organization' | 'nobody';
};

type Deactivation = { registration: Registration; cancellationFeePercentage: number };

type WaitingReservation = {
    request: DecodedRequest<Params, Query, Body>;
    prepared: PreparedCheckout;
    queuedAt: number;
    /**
     * Runs a function in the context of this checkout's request (user, audit log context...)
     */
    runInContext: <R>(fn: () => R) => R;
    resolve: (reserved: ReservedCheckout) => void;
    reject: (error: unknown) => void;
};

/**
 * A validated checkout of which nothing was saved yet.
 */
type PreparedCheckout = {
    body: IDRegisterCheckout;
    checkout: RegisterCheckout;
    members: MemberWithUsersRegistrationsAndGroups[];
    platformMembers: PlatformMember[];
    accessibleMemberIds: Set<string>;
    groups: Group[];
    organizationStruct: OrganizationStruct;
    memberBalanceItemsStructs: BalanceItemStruct[];
    payRegistrations: { registration: RegistrationWithMemberAndGroup; item: RegisterItem }[];
    deactivations: Deactivation[];
    balanceItemsModels: BalanceItem[];
    payingOrganization: Organization | null;
    /** Members an administrator moves to another group, who the organization trusts because of the registration that ends */
    trustedMovedMemberIds: string[];
    /**
     * Set as soon as anything of the checkout might have been saved
     */
    startedSaving: boolean;
};

/**
 * What the last phase of a checkout continues with after the stock was reserved.
 */
type ReservedCheckout = PreparedCheckout & {
    deactivatedRegistrations: Registration[];
};

function createRegistrationMemberRelation() {
    const relation = new ManyToOneRelation(Member, 'member');
    relation.foreignKey = 'memberId';
    return relation;
}

function hasStockLimit(group: Group) {
    return (
        group.settings.maxMembers !== null ||
        group.settings.prices.some((p) => p.stock !== null) ||
        group.settings.optionMenus.some((m) => m.options.some((o) => o.stock !== null))
    );
}

/**
 * Allow to add, patch and delete multiple members simultaneously, which is needed in order to sync relational data that is saved encrypted in multiple members (e.g. parents)
 */
export class RegisterMembersEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = IDRegisterCheckout as Decoder<IDRegisterCheckout>;

    /**
     * Members, balance items and registrations of checkouts that are still running. Like the queue,
     * this only protects checkouts handled by the same process.
     */
    static readonly lockedKeys = new Set<string>();

    /**
     * When each key was released last (performance.now), so a checkout can detect that the data it loaded
     * before locking a key was changed by a checkout that finished in between
     */
    static readonly lockReleasedAt = new Map<string, number>();
    static lastPrunedLockReleases = 0;

    /**
     * Per organization, the checkouts that wait for the next batch in the queue
     */
    static readonly waitingReservations = new Map<string, WaitingReservation[]>();

    /**
     * Keeps the work of one batch short, so it doesn't block other requests for long
     */
    static get maxBatchSize() {
        return 100;
    }

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'POST') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/members/register', {});

        if (params) {
            if (request.getVersion() < 257) {
                throw new SimpleError({
                    code: 'not_supported',
                    message: 'This version is no longer supported',
                    human: $t('%vd'),
                });
            }
            return [true, params as Params];
        }
        return [false];
    }

    @recordRegistrationCheckout
    async handle(request: DecodedRequest<Params, Query, Body>): Promise<Response<ResponseBody>> {
        const organization = await Context.setOrganizationScope();
        const { user } = await Context.authenticate();

        // Registering creates balance items and payments, which have to belong to somebody
        // for real: not to the administrator who is only looking, and not to the account
        // they are looking through either. Refuse instead of guessing.
        Context.assertNotImpersonating();

        // Who is going to pay?
        let whoWillPayNow: 'member' | 'organization' | 'nobody' = 'member'; // if this is set to 'organization', there will also be created separate balance items so the member can pay back the paying organization

        if (request.body.asOrganizationId && request.body.asOrganizationId === organization.id) {
            // Fast fail
            if (!(await Context.auth.hasSomeAccess(request.body.asOrganizationId))) {
                throw new SimpleError({
                    code: 'forbidden',
                    message: 'No permission to register members manually',
                    human: $t('%ve'),
                    statusCode: 403,
                });
            }

            // We won't create a payment. The balance will get added to the outstanding amount of the member / already paying organization
            whoWillPayNow = 'nobody';
        } else if (
            request.body.asOrganizationId &&
            request.body.asOrganizationId !== organization.id
        ) {
            // Paying balance to a different organization requires finance permissions
            // we'll check later if you are also registering members, which requires full permissions
            if (!(await Context.auth.canManageFinances(request.body.asOrganizationId))) {
                throw new SimpleError({
                    code: 'forbidden',
                    message:
                        'No permission to checkout as this organization for a different organization',
                    human: $t('%1HR'),
                    statusCode: 403,
                });
            }

            // The organization will pay to the organizing organization, and it will get added to the outstanding amount of the member towards the paying organization
            whoWillPayNow = 'organization';
        }

        // For non paid organizations, limit amount of tests
        if (!organization.meta.packages.isPaid) {
            const limiter = demoLimiter;

            try {
                limiter.track(organization.id, 1);
            } catch (e) {
                Email.sendWebmaster({
                    subject: '[Limiet] Limiet bereikt voor aantal inschrijvingen',
                    text:
                        'Beste, \nDe limiet werd bereikt voor het aantal inschrijvingen per dag. \nVereniging: ' +
                        organization.id +
                        ' (' +
                        organization.name +
                        ')' +
                        '\n\n' +
                        e.message +
                        '\n\nStamhoofd',
                });

                throw new SimpleError({
                    code: 'too_many_emails_period',
                    message: 'Too many e-mails limited',
                    human: $t('%vf'),
                    field: 'recipients',
                });
            }
        }

        // Update balances before we start
        await BalanceItemService.flushCaches(organization.id);

        const context = { organization, user, whoWillPayNow };
        const heldKeys: string[] = [];
        let prepared: PreparedCheckout | undefined;
        try {
            this.lock(this.getRequestLockKeys(organization, request.body), heldKeys);
            prepared = await this.prepare(request, context, heldKeys);

            // Administrators of the organization can exceed the stock, so it is not validated for them
            const validatesStock =
                !prepared.checkout.isAdminFromSameOrganization &&
                prepared.groups.some(hasStockLimit);

            let reserved: ReservedCheckout;
            if (validatesStock) {
                reserved = await this.reserveInQueue(organization, request, prepared);
            } else {
                this.throwIfCheckoutIsStale(request, { queuedAt: null });
                reserved = await this.reserve(prepared, prepared.groups);
            }

            // The reservations hold the stock, so the slow part (balance items and the payment provider)
            // can run outside the queue
            return await this.finish(request, context, reserved);
        } finally {
            this.unlock(heldKeys, { changedData: prepared?.startedSaving ?? false });
        }
    }

    /**
     * Releases the locks of a checkout. When it saved anything, the release is recorded, so
     * checkouts that loaded the same members or registrations before they could lock them are
     * refused (see lock).
     */
    private unlock(keys: string[], { changedData }: { changedData: boolean }) {
        const now = performance.now();
        for (const key of keys) {
            RegisterMembersEndpoint.lockedKeys.delete(key);
            if (changedData) {
                RegisterMembersEndpoint.lockReleasedAt.set(key, now);
            }
        }

        // Only recent releases matter: loading the data of a checkout takes seconds
        if (now - RegisterMembersEndpoint.lastPrunedLockReleases > 60 * 1000) {
            RegisterMembersEndpoint.lastPrunedLockReleases = now;
            for (const [key, releasedAt] of RegisterMembersEndpoint.lockReleasedAt) {
                if (releasedAt < now - 10 * 60 * 1000) {
                    RegisterMembersEndpoint.lockReleasedAt.delete(key);
                }
            }
        }
    }

    /**
     * The members, balance items and deleted or replaced registrations in the request. They are locked
     * before anything is loaded, so their data can't change while the checkout runs.
     */
    private getRequestLockKeys(organization: Organization, body: IDRegisterCheckout) {
        return [
            ...body.memberIds.map((id) => organization.id + '/member-' + id),
            ...body.cart.balanceItems.map((b) => organization.id + '/balance-item-' + b.item.id),
            ...[
                ...body.cart.deleteRegistrations.map((d) => d.registrationId),
                ...body.cart.items.flatMap((i) => i.replaceRegistrationIds),
            ].map((id) => organization.id + '/registration-' + id),
        ];
    }

    /**
     * Locks keys until the checkout is finished, and adds them to `held` so they are released.
     * Another checkout for the same members, balance items or registrations would be validated
     * before this one is activated or its payment is pending, so the same member could be registered
     * twice or the same balance item paid twice.
     */
    private lock(keys: string[], held: string[], { loadedAt }: { loadedAt?: number } = {}) {
        const newKeys = Formatter.uniqueArray(keys).filter((key) => !held.includes(key));

        // Checking and adding happens synchronously, so two checkouts can't both pass
        if (
            newKeys.some(
                (key) =>
                    RegisterMembersEndpoint.lockedKeys.has(key) ||
                    // The data we loaded for it might be outdated
                    (loadedAt !== undefined &&
                        (RegisterMembersEndpoint.lockReleasedAt.get(key) ?? 0) >= loadedAt),
            )
        ) {
            throw new SimpleError({
                code: 'checkout_in_progress',
                message:
                    'Another checkout for the same members, balance items or registrations is in progress',
                human: $t('%aA6'),
                statusCode: 409,
            });
        }
        for (const key of newKeys) {
            RegisterMembersEndpoint.lockedKeys.add(key);
            held.push(key);
        }
    }

    /**
     * Called right before anything is saved. When the connection is gone, nobody receives the
     * response: the checkout would still reserve stock and create a payment. A checkout that waited
     * too long in the queue might not finish before the connection times out either. The time spent
     * before the queue is not limited: that only depends on the size of the checkout itself.
     */
    private throwIfCheckoutIsStale(
        request: DecodedRequest<Params, Query, Body>,
        { queuedAt }: { queuedAt: number | null },
    ): void {
        if (request.request.request?.socket.destroyed) {
            throw new StaleCheckoutError('disconnected');
        }
        if (queuedAt !== null && Date.now() - queuedAt > maxQueueWaitTime) {
            throw new StaleCheckoutError('queue_timeout');
        }
    }

    private async loadBalanceItems(organization: Organization, body: IDRegisterCheckout) {
        const balanceItemIds = body.cart.balanceItems.map((i) => i.item.id);
        if (balanceItemIds.length === 0) {
            return [];
        }
        const balanceItems = await BalanceItem.where({
            id: { sign: 'IN', value: balanceItemIds },
            organizationId: organization.id,
        });
        if (balanceItems.length !== balanceItemIds.length) {
            throw new SimpleError({
                code: 'invalid_data',
                message: $t('%vg'),
            });
        }
        return balanceItems;
    }

    /**
     * Only allow balance items of the user, the user's members or the paying organization
     * (members of balance items are access checked separately when registering as an organization)
     */
    private assertBalanceItemsAllowed(
        body: IDRegisterCheckout,
        user: User,
        members: MemberWithUsersRegistrationsAndGroups[],
        balanceItems: BalanceItem[],
    ) {
        const userMemberIds = new Set(members.map((m) => m.id));
        for (const balanceItem of balanceItems) {
            const allowed = body.asOrganizationId
                ? balanceItem.memberId !== null ||
                  balanceItem.payingOrganizationId === body.asOrganizationId
                : (balanceItem.memberId !== null && userMemberIds.has(balanceItem.memberId)) ||
                  balanceItem.userId === user.id;

            if (!allowed) {
                throw new SimpleError({
                    code: 'invalid_data',
                    message: $t('%vg'),
                });
            }
        }
    }

    /**
     * Loads, authorizes and validates the checkout, and builds the registrations without saving
     * anything yet. Runs outside the queue: a cart that doesn't fit the stock is refused without
     * waiting for other checkouts.
     */
    private async prepare(
        request: DecodedRequest<Params, Query, Body>,
        { organization, user, whoWillPayNow }: CheckoutContext,
        heldKeys: string[],
    ): Promise<PreparedCheckout> {
        const loadedAt = performance.now();
        const deleteRegistrationIds = request.body.cart.deleteRegistrations.map(
            (i) => i.registrationId,
        );
        const deleteRegistrationModels = (
            deleteRegistrationIds.length
                ? await Registration.getByIDs(...deleteRegistrationIds)
                : []
        ).filter((r) => r.organizationId === organization.id);

        // Validate balance items (can only happen serverside)
        const balanceItemsModels = await this.loadBalanceItems(organization, request.body);

        let members: MemberWithUsersRegistrationsAndGroups[] = [];
        if (request.body.asOrganizationId) {
            const memberIds = Formatter.uniqueArray([
                ...request.body.memberIds,
                ...deleteRegistrationModels.map((i) => i.memberId),
                ...balanceItemsModels.map((i) => i.memberId).filter((m) => m !== null),
            ]);
            members = await Member.getBlobByIds(...memberIds);
        } else {
            // Load the user family (required to correctly calculate discounts across family members)
            members = await Member.getMembersWithRegistrationForUser(user);
        }

        this.assertBalanceItemsAllowed(request.body, user, members, balanceItemsModels);
        const groupIds = request.body.groupIds;
        const groups = await Group.getByIDs(...groupIds);

        for (const group of groups) {
            if (group.organizationId !== organization.id) {
                throw new SimpleError({
                    code: 'invalid_data',
                    message: $t('%vh'),
                });
            }
        }

        const isBulkUpdate = members.length > 5;

        for (const member of members) {
            if (
                !(await Context.auth.canAccessMember(
                    member,
                    request.body.asOrganizationId ? PermissionLevel.Read : PermissionLevel.Write,
                ))
            ) {
                throw new SimpleError({
                    code: 'forbidden',
                    message: 'No permission to register this member',
                    human: $t('%vi'),
                    statusCode: 403,
                });
            }

            // update uitpas social tariff
            if (
                !isBulkUpdate &&
                member.details.uitpasNumberDetails &&
                member.details.uitpasNumberDetails.socialTariff.shouldUpdateForRegistration(
                    member.details.requiresFinancialSupport?.value,
                )
            ) {
                let isUpdated: boolean = false;

                try {
                    isUpdated = await updateMemberDetailsUitpasNumber(member.details);
                } catch (e) {
                    // catch all errors
                }

                if (isUpdated) {
                    member.details.cleanData();
                    await member.save();
                }
            }
        }

        // Family members are added below for discount calculations, but only these members can be returned to the caller
        const accessibleMemberIds = new Set(members.map((m) => m.id));

        const platformMembers: PlatformMember[] = [];

        let payingOrganization: Organization | null = null;
        const organizationStruct = await AuthenticatedStructures.organization(organization);

        if (request.body.asOrganizationId) {
            const memberIds = Formatter.uniqueArray([
                ...request.body.memberIds,
                ...deleteRegistrationModels.map((i) => i.memberId),
                ...balanceItemsModels.map((i) => i.memberId).filter((m) => m !== null),
            ]);

            // todo: optimize performance of this
            // Load family for each member
            // this is required for family based discounts
            const platformStruct = await Platform.getSharedStruct();
            for (const memberId of memberIds) {
                const familyMembers = await Member.getFamilyWithRegistrations(memberId);
                members.push(...familyMembers);
                const blob = await AuthenticatedStructures.membersBlob(
                    familyMembers,
                    true,
                    undefined,
                    { forAdminCartCalculation: true },
                );
                const family = PlatformFamily.create(blob, {
                    platform: platformStruct,
                    contextOrganization: organizationStruct,
                });
                const platformMember = family.members.find((m) => m.id === memberId);
                if (!platformMember) {
                    throw new SimpleError({
                        code: 'invalid_data',
                        message: 'Something went wrong while configuring the data',
                    });
                }
                platformMembers.push(platformMember);
            }

            payingOrganization = await Context.auth.getOrganization(request.body.asOrganizationId);
            if (
                memberIds.length > 0 &&
                request.body.asOrganizationId &&
                request.body.asOrganizationId !== organization.id
            ) {
                // For registering members at a different organization, you need full permissions
                if (!(await Context.auth.hasFullAccess(request.body.asOrganizationId))) {
                    throw new SimpleError({
                        code: 'forbidden',
                        message:
                            'No permission to register as this organization for a different organization',
                        human: $t('%ve'),
                        statusCode: 403,
                    });
                }
            }
        } else {
            const blob = await AuthenticatedStructures.membersBlob(members, true);
            const family = PlatformFamily.create(blob, {
                platform: await Platform.getSharedStruct(),
                contextOrganization: organizationStruct,
            });
            platformMembers.push(...family.members);
        }

        // Also lock the other members we loaded, such as family members used for bundle discounts,
        // and the registrations of the balance items, because deleting or replacing a registration
        // cancels its balance items.
        // They were loaded before they were locked: when a checkout for them finished in between,
        // this one is refused too, because its discounts or balance items could be outdated.
        // Note: two checkouts for different members of the same family can refuse each other this
        // way, and then both have to try again.
        this.lock(
            [
                ...[
                    ...members.map((m) => m.id),
                    // Balance items of the user can belong to a member that is not linked to the user
                    ...balanceItemsModels.flatMap((b) => (b.memberId ? [b.memberId] : [])),
                ].map((id) => organization.id + '/member-' + id),
                // Balance items paid by an organization have no member
                ...balanceItemsModels.flatMap((b) =>
                    b.registrationId ? [organization.id + '/registration-' + b.registrationId] : [],
                ),
            ],
            heldKeys,
            { loadedAt },
        );
        const memberBalanceItemsStructs = balanceItemsModels.map((i) => i.getStructure());

        const checkout = request.body.hydrate({
            members: platformMembers,
            groups: await AuthenticatedStructures.groups(groups),
            organizations: [organizationStruct],
        });

        // Set circular references
        for (const member of platformMembers) {
            member.family.checkout = checkout;
        }

        checkout.setDefaultOrganization(organizationStruct);

        const registrations: RegistrationWithMemberAndGroup[] = [];
        const payRegistrations: {
            registration: RegistrationWithMemberAndGroup;
            item: RegisterItem;
        }[] = [];
        const deactivations: Deactivation[] = [];

        if (checkout.cart.isEmpty) {
            throw new SimpleError({
                code: 'empty_data',
                message: $t('%vj'),
            });
        }

        // Validate the cart
        checkout.validate({ memberBalanceItems: memberBalanceItemsStructs });

        const totalPrice = checkout.totalPrice;

        if (totalPrice !== request.body.totalPrice) {
            if (whoWillPayNow === 'nobody') {
                // Safe and important to ignore: we are only updating the outstanding amounts
                // If we would throw here, that could leak personal data (e.g. that the user uses financial support)
                request.body.totalPrice = totalPrice;
            } else {
                // when whoWillPay = organization/member, we should throw or the payment amount could be different / incorrect.
                // This never leaks information because in this case the user already has full access to the organization (asOrganizationId) or the member
                throw new SimpleError({
                    code: 'changed_price',
                    message: 'The price of the checkout changed',
                    human: $t('%vk', { total: Formatter.price(totalPrice) }),
                });
            }
        }

        if (totalPrice % 100 !== 0) {
            throw new SimpleError({
                code: 'more_than_2_decimal_places',
                message:
                    'Unexpected total price. The total price should be rounded to maximum 2 decimal places',
            });
        }

        if (checkout.cart.balanceItems.length && whoWillPayNow === 'nobody') {
            throw new SimpleError({
                code: 'cannot_pay_balance_items',
                message: 'Not possible to pay balance items as the organization',
                statusCode: 400,
            });
        }

        const registrationMemberRelation = createRegistrationMemberRelation();

        for (const item of checkout.cart.items) {
            const member = members.find((m) => m.id == item.memberId);
            if (!member) {
                throw new SimpleError({
                    code: 'invalid_member',
                    message: $t('%vm'),
                });
            }

            const group = groups.find((g) => g.id == item.groupId);
            if (!group) {
                throw new SimpleError({
                    code: 'invalid_member',
                    message: $t('%vn'),
                });
            }

            if (request.body.asOrganizationId) {
                // Do you have write access to this group?
                if (
                    !(await Context.auth.canRegisterMembersInGroup(
                        group,
                        request.body.asOrganizationId,
                    ))
                ) {
                    throw new SimpleError({
                        code: 'forbidden',
                        message: 'No permission to register in this group',
                        human: $t('%C9', { group: group.settings.name.toString() }),
                        statusCode: 403,
                    });
                }
            }

            // Check if this member is already registered in this group?
            const existingRegistrations = await Registration.where({
                memberId: member.id,
                groupId: item.groupId,
                cycle: group.cycle,
                periodId: group.periodId,
                registeredAt: { sign: '!=', value: null },
            });

            for (const existingRegistration of existingRegistrations) {
                if (
                    item.replaceRegistrations.some(
                        (r) => r.registration.id === existingRegistration.id,
                    )
                ) {
                    // Safe
                    continue;
                }

                if (
                    checkout.cart.deleteRegistrations.some((r) => r.id === existingRegistration.id)
                ) {
                    // Safe
                    continue;
                }

                if (
                    existingRegistration.registeredAt !== null &&
                    existingRegistration.deactivatedAt === null
                ) {
                    throw new SimpleError({
                        code: 'already_registered',
                        message: $t('%vo', {
                            member: member.firstName,
                            group: group.settings.name,
                        }),
                    });
                }
            }

            let reuseRegistration: Registration | null = null;

            // For now don't reuse replace registrations - it has too many side effects and not a lot of added value
            if (
                item.replaceRegistrations.length === 1 &&
                item.replaceRegistrations[0].group.id === item.group.id
            ) {
                // Try to reuse this specific one
                reuseRegistration =
                    (await Registration.getByID(item.replaceRegistrations[0].registration.id)) ??
                    null;
            }

            let startDate = item.calculatedStartDate;

            if (!reuseRegistration) {
                // Otherwise try to reuse a registration in the same period, for the same group that has been deactived for less than 7 days since the start of the new registration
                const possibleReuseRegistrations = existingRegistrations.filter(
                    (r) =>
                        r.deactivatedAt !== null &&
                        r.deactivatedAt.getTime() > startDate.getTime() - 7 * 24 * 60 * 60 * 1000,
                );

                // Never reuse a registration that has a balance - that means they had a cancellation fee and not all balance items were canceled (we don't want to merge in that state)
                const balances = await CachedBalance.getForObjects(
                    possibleReuseRegistrations.map((r) => r.id),
                    null,
                    ReceivableBalanceType.registration,
                );

                reuseRegistration =
                    possibleReuseRegistrations.find((r) => {
                        const balance = balances
                            .filter((b) => b.objectId === r.id)
                            .reduce((a, b) => a + b.amountOpen + b.amountPaid + b.amountPending, 0);
                        return balance === 0;
                    }) ?? null;

                if (
                    !item.customStartDate &&
                    reuseRegistration &&
                    reuseRegistration.startDate &&
                    reuseRegistration.startDate < startDate &&
                    reuseRegistration.startDate >= group.settings.startDate &&
                    !item.trial
                ) {
                    startDate = reuseRegistration.startDate;
                }
            }

            const registration = (reuseRegistration ?? new Registration())
                .setRelation(registrationMemberRelation, member as Member)
                .setRelation(Registration.group, group);
            registration.organizationId = organization.id;
            registration.periodId = group.periodId;

            registration.memberId = member.id;
            registration.groupId = group.id;
            registration.price = 0; // will get filled by balance items themselves
            registration.groupPrice = item.groupPrice;
            registration.options = item.options;
            registration.recordAnswers = item.recordAnswers;
            registration.startDate = startDate;
            registration.endDate = item.calculatedEndDate;

            // Clear if we are reusing an existing registration
            registration.trialUntil = null;
            registration.pricePaid = 0;
            registration.payingOrganizationId = null;
            registration.registeredByMember = !checkout.asOrganizationId;

            if (checkout.isAdminFromSameOrganization) {
                registration.sendConfirmationEmail = checkout.sendConfirmationEmail;
            } else {
                registration.sendConfirmationEmail = true;
                if (checkout.asOrganizationId) {
                    // use group default
                    registration.sendConfirmationEmail =
                        group.privateSettings.sendConfirmationEmailForManualRegistrations;
                }
            }

            // NOTE: we don't reset deactivatedAt - registeredAt, because those will get reset when markValid is called later on (while keeping the original registeredAt date)
            // registration.deactivatedAt = null;
            // registration.registeredAt = null; // this is required to trigger platform membership updates

            if (item.trial) {
                registration.trialUntil = item.calculatedTrialUntil;
            }

            if (whoWillPayNow === 'organization' && request.body.asOrganizationId) {
                registration.payingOrganizationId = request.body.asOrganizationId;
            }

            if (whoWillPayNow === 'nobody' && item.replaceRegistrations.length > 0) {
                // If the replace registration was paid by an organization
                // Make sure this updated registration will also be paid by the organization, not the member
                const paidAsOrganization =
                    item.replaceRegistrations[0].registration.payingOrganizationId;
                if (paidAsOrganization) {
                    registration.payingOrganizationId = paidAsOrganization;
                }
            }

            payRegistrations.push({
                registration,
                item,
            });

            registrations.push(registration);
        }

        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Registering members using whoWillPayNow',
        });

        // Create negative balance items
        for (const { registration: registrationStruct, cancellationFeePercentage } of [
            ...checkout.cart.deleteRegistrations,
            ...checkout.cart.items
                .flatMap((i) => i.replaceRegistrations)
                .map((r) => ({ registration: r, cancellationFeePercentage: 0 })),
        ]) {
            if (whoWillPayNow !== 'nobody') {
                // this also fixes the issue that we cannot delete the registration right away if we would need to wait for a payment
                throw new SimpleError({
                    code: 'forbidden',
                    message: 'Permission denied: you are not allowed to delete registrations',
                    human: $t('%vr'),
                    statusCode: 403,
                });
            }

            const existingRegistration = await Registration.getByID(
                registrationStruct.registration.id,
            );
            if (!existingRegistration || existingRegistration.organizationId !== organization.id) {
                throw new SimpleError({
                    code: 'invalid_data',
                    message: $t('%vs'),
                });
            }

            if (
                !(await Context.auth.canAccessRegistration(
                    existingRegistration,
                    PermissionLevel.Write,
                ))
            ) {
                throw new SimpleError({
                    code: 'forbidden',
                    message: 'No permission to delete this registration',
                    human: $t('%vt'),
                    statusCode: 403,
                });
            }

            if (existingRegistration.deactivatedAt || !existingRegistration.registeredAt) {
                throw new SimpleError({
                    code: 'invalid_data',
                    message: 'Cannot delete inactive registration',
                    human: $t('%vu'),
                });
            }

            deactivations.push({ registration: existingRegistration, cancellationFeePercentage });
        }

        const movedMemberIds = checkout.isAdminFromSameOrganization
            ? payRegistrations
                  .filter(({ item }) =>
                      item.replaceRegistrations.some((r) => r.group.type === GroupType.Membership),
                  )
                  .map(({ registration }) => registration.memberId)
            : [];

        return {
            body: request.body,
            checkout,
            members,
            platformMembers,
            accessibleMemberIds,
            groups,
            organizationStruct,
            memberBalanceItemsStructs,
            payRegistrations,
            deactivations,
            balanceItemsModels,
            payingOrganization,
            trustedMovedMemberIds: await MemberTrustService.getTrustedIds(
                movedMemberIds,
                organization.id,
            ),
            startedSaving: false,
        };
    }

    /**
     * Saves the registrations of a prepared checkout with a reservation and deactivates the deleted
     * registrations. For groups with limited stock this runs in the checkout queue of the
     * organization: keep this as short as possible.
     */
    private async reserve(
        prepared: PreparedCheckout,
        currentGroups: Group[],
        reservedInGroups: Registration[] = [],
    ): Promise<ReservedCheckout> {
        prepared.startedSaving = true;
        const { members, payRegistrations, deactivations } = prepared;
        const groups = [...currentGroups];
        const registrations = payRegistrations.map((p) => p.registration);
        const deactivatedRegistrations: Registration[] = [];

        for (const { registration, cancellationFeePercentage } of deactivations) {
            // We can alter right away since whoWillPayNow is nobody, and shouldMarkValid will always be true
            // Find all balance items of this registration and set them to Canceled
            if (cancellationFeePercentage !== 100_00) {
                // Only cancel balances if we don't charge 100% cancellation fee
                // Also - this avoid creating a new cancellation fee balance item together with canceling the registration balance item, which is more complicated
                await BalanceItem.deleteForDeletedRegistration(registration.id, {
                    cancellationFeePercentage,
                });
            }

            // Clear the registration
            let group = groups.find((g) => g.id === registration.groupId);
            if (!group) {
                group = await Group.getByID(registration.groupId);
                if (group) {
                    groups.push(group);
                }
            }
            const member = members.find((m) => m.id === registration.memberId);

            await RegistrationService.deactivate(registration, group, member);
            deactivatedRegistrations.push(registration);
        }

        try {
            // Reserve the stock until the registration is activated, or until the reservation expires
            // when the payment is never completed
            for (const { registration } of payRegistrations) {
                const group = groups.find((g) => g.id === registration.groupId);
                registration.reservedUntil =
                    group && hasStockLimit(group)
                        ? new Date(new Date().getTime() + 1000 * 60 * 30)
                        : null;
                if (reservedInGroups.includes(registration)) {
                    // Its stock was already added to the group
                    registration.stockReservations =
                        RegistrationService.getStockReservations(registration);
                }
                await registration.save();
            }

            // Apply the stock changes before the next queued checkout is validated. A checkout whose
            // stock could not be reserved fails.
            for (const registration of registrations) {
                if (!reservedInGroups.includes(registration)) {
                    await RegistrationService.updateStock(registration.id);
                }
            }
        } catch (e) {
            await this.freeReservationsAfterError(registrations);
            throw e;
        }

        // Awaited, so checkouts that start after this one see the freed stock. The deactivations are
        // already saved, so failing to free their stock is only logged.
        for (const registration of deactivatedRegistrations) {
            await RegistrationService.scheduleStockUpdateAsync(registration.id);
        }

        return { ...prepared, groups, deactivatedRegistrations };
    }

    /**
     * Checkouts of the same organization reserve their stock in the queue, so the stock a cart is
     * validated against includes the reservations made just before it. Checkouts that wait for the
     * queue at the same time are reserved together in one batch.
     */
    private async reserveInQueue(
        organization: Organization,
        request: DecodedRequest<Params, Query, Body>,
        prepared: PreparedCheckout,
    ) {
        return await new Promise<ReservedCheckout>((resolve, reject) => {
            const waiting: WaitingReservation = {
                request,
                prepared,
                queuedAt: Date.now(),
                runInContext: AsyncLocalStorage.snapshot(),
                resolve,
                reject,
            };

            const batch = RegisterMembersEndpoint.waitingReservations.get(organization.id);
            if (batch && batch.length < RegisterMembersEndpoint.maxBatchSize) {
                // The batch did not start yet
                batch.push(waiting);
                return;
            }

            const newBatch = [waiting];
            // Set before scheduling: the queue can run the batch right away, and the batch removes it again
            RegisterMembersEndpoint.waitingReservations.set(organization.id, newBatch);

            QueueHandler.schedule({
                queue: 'register-members',
                id: organization.id,
                handler: async () => {
                    // Checkouts from now on are reserved in a next batch
                    if (
                        RegisterMembersEndpoint.waitingReservations.get(organization.id) ===
                        newBatch
                    ) {
                        RegisterMembersEndpoint.waitingReservations.delete(organization.id);
                    }
                    await this.reserveBatch(newBatch);
                },
            }).catch((e) => {
                // Only when the batch was canceled before it started: reserveBatch handles its own errors
                if (RegisterMembersEndpoint.waitingReservations.get(organization.id) === newBatch) {
                    RegisterMembersEndpoint.waitingReservations.delete(organization.id);
                }
                for (const w of newBatch) {
                    w.reject(e);
                }
            });
        });
    }

    /**
     * Validates the checkouts of a batch one by one against the stock, including the stock reserved
     * by the checkouts before them in the batch, and then saves them all at the same time.
     */
    private async reserveBatch(batch: WaitingReservation[]) {
        const active: WaitingReservation[] = [];
        for (const waiting of batch) {
            try {
                this.throwIfCheckoutIsStale(waiting.request, { queuedAt: waiting.queuedAt });
                active.push(waiting);
            } catch (e) {
                waiting.reject(e);
            }
        }
        if (active.length === 0) {
            return;
        }

        let groups: Group[];
        let groupStructs: GroupStruct[];
        try {
            groups = await Group.getByIDs(
                ...Formatter.uniqueArray(active.flatMap((w) => w.prepared.groups.map((g) => g.id))),
            );
            groupStructs = await AuthenticatedStructures.groups(groups);

            // The batch is shared by the checkouts of different users, but runs in the request context of
            // the checkout that scheduled it. Validating doesn't need the private settings, so remove
            // them instead of depending on that user's permissions.
            for (const struct of groupStructs) {
                struct.privateSettings = null;
                if (struct.waitingList) {
                    struct.waitingList.privateSettings = null;
                }
            }
        } catch (e) {
            for (const waiting of active) {
                waiting.reject(e);
            }
            return;
        }

        const accepted: WaitingReservation[] = [];
        for (const waiting of active) {
            try {
                this.validateCurrentGroups(waiting.prepared, groupStructs);
            } catch (e) {
                waiting.reject(e);
                continue;
            }

            // The next checkouts in this batch are validated against the stock this one reserves
            for (const { registration } of waiting.prepared.payRegistrations) {
                const group = groupStructs.find((g) => g.id === registration.groupId);
                if (group) {
                    group.stockReservations = StockReservation.added(
                        group.stockReservations,
                        RegistrationService.getGroupStockReservations(registration),
                    );
                }
            }
            accepted.push(waiting);
        }

        // Reserve the stock of all new registrations with one update per group, before saving them.
        // Updating the group for each registration separately is too slow when many people register.
        // Note: if the process crashes before the registrations are saved, this stock stays used.
        const stockRegistrations = new Map<WaitingReservation, Registration[]>();
        const groupReservations = new Map<string, StockReservation[]>();
        for (const waiting of accepted) {
            const registrations = waiting.prepared.payRegistrations
                .map((p) => p.registration)
                .filter(
                    (r) =>
                        !r.existsInDatabase &&
                        groups.some((g) => g.id === r.groupId && hasStockLimit(g)),
                );
            stockRegistrations.set(waiting, registrations);
            for (const registration of registrations) {
                groupReservations.set(
                    registration.groupId,
                    StockReservation.added(
                        groupReservations.get(registration.groupId) ?? [],
                        RegistrationService.getGroupStockReservations(registration),
                    ),
                );
            }
        }

        const updatedGroupIds: string[] = [];
        try {
            for (const [groupId, add] of groupReservations) {
                await Group.updateStockReservations(groupId, { free: [], add });
                updatedGroupIds.push(groupId);
            }
        } catch (e) {
            await this.freeGroupStockAfterError(
                updatedGroupIds.map((id) => [id, groupReservations.get(id) ?? []]),
            );
            for (const waiting of accepted) {
                waiting.reject(e);
            }
            return;
        }

        // The request context of a checkout doesn't know it runs in the queue. Keep that, so scheduling
        // on this queue again from here is detected instead of waiting for itself.
        const queues = QueueHandler.asyncLocalStorage.getStore() ?? [];

        // The stock was validated for all of them together, so they can be saved at the same time
        await Promise.all(
            accepted.map(async (waiting) => {
                const registrations = stockRegistrations.get(waiting) ?? [];
                try {
                    const ids = waiting.prepared.groups.map((g) => g.id);
                    waiting.resolve(
                        await waiting.runInContext(() =>
                            QueueHandler.asyncLocalStorage.run(queues, () =>
                                this.reserve(
                                    waiting.prepared,
                                    groups.filter((g) => ids.includes(g.id)),
                                    registrations,
                                ),
                            ),
                        ),
                    );
                } catch (e) {
                    // Saved registrations are freed by reserve(), the stock of the others is still in the group
                    await this.freeGroupStockAfterError(
                        registrations
                            .filter((r) => !r.existsInDatabase)
                            .map((r) => [
                                r.groupId,
                                RegistrationService.getGroupStockReservations(r),
                            ]),
                    );
                    waiting.reject(e);
                }
            }),
        );
    }

    private async freeGroupStockAfterError(reservations: [string, StockReservation[]][]) {
        for (const [groupId, stock] of reservations) {
            try {
                await Group.freeStockReservations(groupId, stock);
            } catch (e) {
                void reportException({
                    error: e,
                    boundary: 'backend.checkout.free_stock',
                    logger,
                    body: 'Failed to free the stock of a failed checkout',
                });
            }
        }
    }

    /**
     * Validates the cart again against the current groups. The checkout was validated before entering
     * the queue, but the checkouts before it may have used the last spots, and the groups may have
     * changed in the meantime.
     */
    private validateCurrentGroups(prepared: PreparedCheckout, groups: GroupStruct[]) {
        const { platformMembers, organizationStruct, memberBalanceItemsStructs } = prepared;
        const preparedTotalPrice = prepared.checkout.totalPrice;

        // A clone, because hydrating reuses objects of the body that the prepared checkout uses
        const checkout = prepared.body.clone().hydrate({
            members: platformMembers,
            groups,
            organizations: [organizationStruct],
        });

        // The cart's pending stock is read through the family's checkout
        for (const member of platformMembers) {
            member.family.checkout = checkout;
        }
        checkout.setDefaultOrganization(organizationStruct);

        try {
            checkout.validate({ memberBalanceItems: memberBalanceItemsStructs });

            // The balance items are created with the prices of the prepared checkout
            if (checkout.totalPrice !== preparedTotalPrice) {
                throw new SimpleError({
                    code: 'changed_price',
                    message: 'The price of the checkout changed',
                    human: $t('%vk', { total: Formatter.price(checkout.totalPrice) }),
                });
            }
        } finally {
            for (const member of platformMembers) {
                member.family.checkout = prepared.checkout;
            }
        }
    }

    /**
     * Creates the balance items and the payment of a reserved checkout. When that fails, the
     * reserved stock is freed again.
     */
    private async finish(
        request: DecodedRequest<Params, Query, Body>,
        context: CheckoutContext,
        reserved: ReservedCheckout,
    ) {
        const { members, accessibleMemberIds, groups, payRegistrations, deactivatedRegistrations } =
            reserved;
        const registrations = payRegistrations.map((p) => p.registration);
        const changedRegistrations = [...registrations, ...deactivatedRegistrations];

        let result: Awaited<ReturnType<typeof this.createBalanceItemsAndPayment>>;
        try {
            result = await this.createBalanceItemsAndPayment(request, context, reserved);
        } catch (e) {
            await this.freeReservationsAfterError(registrations);
            try {
                await this.updateOccupancy(groups, changedRegistrations);

                // The next checkout of these members can start as soon as this one returns
                await BalanceItemService.flushCaches(context.organization.id);
            } catch (cleanupError) {
                void reportException({
                    error: cleanupError,
                    boundary: 'backend.checkout.flush_balance_caches_after_failure',
                    logger,
                    body: 'Failed to clean up after a failed checkout',
                });
            }
            throw e;
        }

        try {
            await this.updateOccupancy(groups, changedRegistrations);
        } catch (e) {
            // The occupancy is only informative: the checkout itself succeeded
            void reportException({
                error: e,
                boundary: 'backend.checkout.update_occupancy',
                logger,
                body: 'Failed to update the occupancy after a checkout',
            });
        }

        // Flush caches so data is up to date in response
        await BalanceItemService.flushCaches(context.organization.id);

        // Force reload registrations and group data
        Member.unloadRegistrations(members);
        await Member.loadRegistrations(members, true);

        // The members' registrations only include registered ones (e.g. activated by this checkout).
        // Reload the others (e.g. waiting for a payment) separately, so each one is loaded once.
        const memberRegistrations = members.flatMap((m) => m.registrations);
        const reloadedRegistrations = new Map<string, Registration>(
            memberRegistrations.map((r) => [r.id, r]),
        );
        const missingIds = registrations
            .map((r) => r.id)
            .filter((id) => !reloadedRegistrations.has(id));
        if (missingIds.length) {
            for (const registration of await Registration.getByIDs(...missingIds)) {
                reloadedRegistrations.set(registration.id, registration);
            }
        }

        // Use groups loaded after the occupancy update: the ones reloaded with the members' registrations,
        // and the groups of the other registrations (e.g. waiting for a payment) loaded separately
        const reloadedGroups = new Map(memberRegistrations.map((r) => [r.groupId, r.group]));
        const missingGroupIds = Formatter.uniqueArray(
            registrations.map((r) => r.groupId).filter((id) => !reloadedGroups.has(id)),
        );
        if (missingGroupIds.length) {
            for (const group of await Group.getByIDs(...missingGroupIds)) {
                reloadedGroups.set(group.id, group);
            }
        }
        const memberRelation = createRegistrationMemberRelation();
        const responseRegistrations = registrations.map((registration) =>
            (reloadedRegistrations.get(registration.id) ?? registration)
                .setRelation(memberRelation, registration.member)
                .setRelation(
                    Registration.group,
                    reloadedGroups.get(registration.groupId) ?? registration.group,
                ),
        );

        return new Response(
            RegisterResponse.create({
                payment: result.payment
                    ? await AuthenticatedStructures.paymentGeneral(result.payment, true)
                    : null,
                members: await AuthenticatedStructures.membersBlob(
                    members.filter((m) => accessibleMemberIds.has(m.id)),
                ),
                registrations: responseRegistrations.map((r) =>
                    Member.getRegistrationWithTinyMemberStructure(r),
                ),
                paymentUrl: result.paymentUrl,
                paymentQRCode: result.paymentQRCode,
            }),
        );
    }

    private async freeReservationsAfterError(registrations: Registration[]) {
        try {
            await this.freeReservations(registrations);
        } catch (e) {
            // The original error is more useful to the caller; the reservations expire on their own
            void reportException({
                error: e,
                boundary: 'backend.checkout.free_reservations',
                logger,
                body: 'Failed to free the reservations of a failed checkout',
            });
        }
    }

    /**
     * Frees the stock of reserved registrations that were not activated. A registration that is
     * waiting for a payment keeps its reservation: the payment was created before the checkout
     * failed and can still succeed.
     */
    private async freeReservations(registrations: Registration[]) {
        if (registrations.length === 0) {
            return;
        }

        const ids = registrations.map((r) => r.id);
        const pendingBalanceItems = await BalanceItem.select()
            .where('registrationId', ids)
            .whereNot('pricePending', 0)
            .fetch();

        for (const id of ids) {
            if (pendingBalanceItems.some((b) => b.registrationId === id)) {
                continue;
            }
            try {
                await RegistrationService.freeReservation(id);
            } catch (e) {
                // It keeps its reservation, which is freed when it expires
                void reportException({
                    error: e,
                    boundary: 'backend.checkout.free_reservation',
                    logger,
                    body: 'Failed to free the reservation of a failed checkout',
                });
            }
        }
    }

    /**
     * The occupancy is only informative (the stock reservations are used to validate checkouts), so it
     * is updated outside the checkout queue. The groups are reloaded to avoid overwriting newer changes.
     */
    private async updateOccupancy(groups: Group[], changedRegistrations: Registration[]) {
        for (const group of groups) {
            if (changedRegistrations.some((r) => r.groupId === group.id)) {
                await GroupService.updateOccupancy(group.id);
            }
        }
    }

    private async createBalanceItemsAndPayment(
        request: DecodedRequest<Params, Query, Body>,
        { organization, user, whoWillPayNow }: CheckoutContext,
        {
            checkout,
            members,
            groups,
            payRegistrations,
            deactivatedRegistrations,
            balanceItemsModels,
            payingOrganization,
            trustedMovedMemberIds,
        }: ReservedCheckout,
    ) {
        const createdBalanceItems: BalanceItem[] = [];

        // Cache the registration period relation per periodId, so we only load each period once.
        const periodRelationCache = new Map<string, BalanceItemRelation | null>();
        async function getPeriodRelation(periodId: string): Promise<BalanceItemRelation | null> {
            if (periodRelationCache.has(periodId)) {
                return periodRelationCache.get(periodId)!;
            }

            const period = await RegistrationPeriod.getByID(periodId);
            const relation = period
                ? BalanceItemRelation.create({
                      id: period.id,
                      name: new TranslatedString(period.getBaseStructure().name),
                  })
                : null;

            periodRelationCache.set(periodId, relation);
            return relation;
        }

        async function createBalanceItem({
            registration,
            periodId,
            skipZero,
            amount,
            unitPrice,
            name,
            type,
            relations,
        }: {
            amount?: number;
            skipZero?: boolean;
            registration: {
                id: string;
                payingOrganizationId: string | null;
                memberId: string;
                trialUntil: Date | null;
            };
            periodId: string;
            unitPrice: number;
            name: string;
            relations: Map<BalanceItemRelationType, BalanceItemRelation>;
            type: BalanceItemType;
        }) {
            // NOTE: We also need to save zero-price balance items because for online payments, we need to know which registrations to activate after payment
            if (skipZero === true) {
                if (unitPrice === 0 || amount === 0) {
                    return;
                }
            }

            // Add the registration period (working year) relation so it is visible in the item description.
            const periodRelation = await getPeriodRelation(periodId);
            if (periodRelation) {
                relations.set(BalanceItemRelationType.RegistrationPeriod, periodRelation);
            }

            // Create balance item
            const balanceItem = new BalanceItem();
            balanceItem.registrationId = registration.id;
            balanceItem.unitPrice = unitPrice;
            balanceItem.amount = amount ?? 1;
            balanceItem.name = name;
            balanceItem.relations = relations;
            balanceItem.type = type;

            // Who needs to receive this money?
            balanceItem.organizationId = organization.id;

            // Who is responsible for payment?
            if (registration.payingOrganizationId) {
                // We no longer also charge the member. This has been removed, ref STA-288
                balanceItem.payingOrganizationId = registration.payingOrganizationId;
            } else {
                balanceItem.memberId = registration.memberId;

                if (!checkout.asOrganizationId) {
                    balanceItem.userId = user.id;
                }
            }

            balanceItem.status = BalanceItemStatus.Hidden;
            balanceItem.pricePaid = 0;

            if (registration.trialUntil) {
                balanceItem.dueAt = registration.trialUntil;
            }

            await balanceItem.save();
            createdBalanceItems.push(balanceItem);
        }

        for (const { item, registration } of payRegistrations) {
            // Note: we should always create the balance items: even when the price is zero
            // Otherwise we don't know which registrations to activate after payment

            // Create balance items
            const sharedRelations: [BalanceItemRelationType, BalanceItemRelation][] = [
                [
                    BalanceItemRelationType.Member,
                    BalanceItemRelation.create({
                        id: item.member.id,
                        name: new TranslatedString(item.member.patchedMember.name),
                    }),
                ],
                [
                    BalanceItemRelationType.Group,
                    BalanceItemRelation.create({
                        id: item.group.id,
                        name: item.group.settings.name,
                    }),
                ],
            ];

            if (item.group.settings.prices.length > 1) {
                sharedRelations.push([
                    BalanceItemRelationType.GroupPrice,
                    BalanceItemRelation.create({
                        id: item.groupPrice.id,
                        name: item.groupPrice.name,
                    }),
                ]);
            }

            // Base price
            await createBalanceItem({
                registration,
                periodId: item.group.periodId,
                unitPrice: item.groupPrice.price.forMember(item.member),
                type: BalanceItemType.Registration,
                skipZero: false, // Always create at least one balance item for each registration - even when the price is zero
                name: `${item.member.patchedMember.name} bij ${item.group.settings.name.toString()}`,
                relations: new Map([...sharedRelations]),
            });

            // Options
            for (const option of item.options) {
                await createBalanceItem({
                    registration,
                    periodId: item.group.periodId,
                    amount: option.amount,
                    unitPrice: option.option.price.forMember(item.member),
                    skipZero: true, // Do not create for zero option prices
                    type: BalanceItemType.Registration,
                    name: `${option.optionMenu.name}: ${option.option.name}`,
                    relations: new Map([
                        ...sharedRelations,
                        [
                            BalanceItemRelationType.GroupOptionMenu,
                            BalanceItemRelation.create({
                                id: option.optionMenu.id,
                                name: new TranslatedString(option.optionMenu.name),
                            }),
                        ],
                        [
                            BalanceItemRelationType.GroupOption,
                            BalanceItemRelation.create({
                                id: option.option.id,
                                name: new TranslatedString(option.option.name),
                            }),
                        ],
                    ]),
                });
            }

            // Discounts
            for (const discount of checkout.cart.bundleDiscounts) {
                const discountValue = discount.getTotalFor(item);

                if (discountValue !== 0) {
                    // Base price
                    await createBalanceItem({
                        registration,
                        periodId: item.group.periodId,
                        unitPrice: -discountValue,
                        type: BalanceItemType.RegistrationBundleDiscount,
                        name: discount.name,
                        relations: new Map([
                            ...sharedRelations,
                            [
                                BalanceItemRelationType.Discount,
                                BalanceItemRelation.create({
                                    id: discount.bundle.id,
                                    name: discount.bundle.name,
                                }),
                            ],
                        ]),
                    });
                }
            }
        }

        // Discounts for existing registrations that have changed
        for (const discount of checkout.cart.bundleDiscounts) {
            const loopMap = new Map(discount.registrations);

            // We'll just cancel discount balance items for deleted registrations instead of creating a counter balance item
            // for (const deleteRegistration of discount.deleteRegistrations) {
            //    loopMap.set(deleteRegistration, 0);
            // }

            for (const [registration, newDiscountValue] of loopMap) {
                const oldDiscountValue =
                    registration.registration.discounts.get(discount.bundle.id)?.amount ?? 0;

                // Saving the discount change directly on the registration now is not safe , because it can only be applied after the payment has succeededs)
                // Solution: let the balance item handle it in its 'paid' handlers
                const difference = newDiscountValue - oldDiscountValue;

                if (difference === 0) {
                    continue;
                }

                // Create balance items
                const sharedRelations: [BalanceItemRelationType, BalanceItemRelation][] = [
                    [
                        BalanceItemRelationType.Member,
                        BalanceItemRelation.create({
                            id: registration.member.id,
                            name: new TranslatedString(registration.member.patchedMember.name),
                        }),
                    ],
                    [
                        BalanceItemRelationType.Group,
                        BalanceItemRelation.create({
                            id: registration.group.id,
                            name: registration.group.settings.name,
                        }),
                    ],
                ];

                if (registration.group.settings.prices.length > 1) {
                    sharedRelations.push([
                        BalanceItemRelationType.GroupPrice,
                        BalanceItemRelation.create({
                            id: registration.registration.groupPrice.id,
                            name: registration.registration.groupPrice.name,
                        }),
                    ]);
                }

                await createBalanceItem({
                    registration: registration.registration,
                    periodId: registration.group.periodId,
                    unitPrice: -difference,
                    type: BalanceItemType.RegistrationBundleDiscount,
                    name: discount.name,
                    relations: new Map([
                        ...sharedRelations,
                        [
                            BalanceItemRelationType.Discount,
                            BalanceItemRelation.create({
                                id: discount.bundle.id,
                                name: discount.bundle.name,
                            }),
                        ],
                    ]),
                });
            }
        }

        const oldestMember = members
            .slice()
            .sort((a, b) => b.details.defaultAge - a.details.defaultAge)[0];
        if (checkout.freeContribution && !request.body.asOrganizationId) {
            // Create balance item
            const balanceItem = new BalanceItem();
            balanceItem.type = BalanceItemType.FreeContribution;
            balanceItem.unitPrice = checkout.freeContribution;
            balanceItem.name = 'Vrije bijdrage';
            balanceItem.pricePaid = 0;
            balanceItem.userId = user.id;
            balanceItem.organizationId = organization.id;

            // Connect this to the oldest member

            if (oldestMember) {
                balanceItem.memberId = oldestMember.id;
            }
            balanceItem.status = BalanceItemStatus.Hidden;
            await balanceItem.save();
            createdBalanceItems.push(balanceItem);
        }

        if (checkout.administrationFee && whoWillPayNow !== 'nobody') {
            // Create balance item
            const balanceItem = new BalanceItem();
            balanceItem.type = BalanceItemType.AdministrationFee;
            balanceItem.unitPrice = checkout.administrationFee;
            balanceItem.name = 'Administratiekosten';
            balanceItem.pricePaid = 0;
            balanceItem.organizationId = organization.id;

            if (request.body.asOrganizationId) {
                balanceItem.payingOrganizationId = request.body.asOrganizationId;
            } else {
                balanceItem.userId = user.id;

                // Connect this to the oldest member
                if (oldestMember) {
                    balanceItem.memberId = oldestMember.id;
                }
            }

            balanceItem.status = BalanceItemStatus.Hidden;
            await balanceItem.save();

            createdBalanceItems.push(balanceItem);
        }

        let paymentUrl: string | null = null;
        let paymentQRCode: string | null = null;
        let payment: Payment | null = null;

        // Delay marking as valid as late as possible so any errors will prevent creating valid balance items
        // Keep a copy because createdBalanceItems will be altered - and we don't want to mark added items as valid
        const markValidList = [...createdBalanceItems];

        if (whoWillPayNow !== 'nobody') {
            const mappedBalanceItems = new Map<BalanceItem, number>();

            for (const item of createdBalanceItems) {
                // Items that aren't due yet (the trial period) are not paid now, so they are passed
                // along with an amount of 0: createPayment keeps them out of the payment itself, but
                // does mark them due + valid (which activates the registration).
                mappedBalanceItems.set(item, item.dueAt !== null ? 0 : item.price);
            }

            for (const item of checkout.cart.balanceItems) {
                const balanceItem = balanceItemsModels.find((i) => i.id === item.item.id);
                if (!balanceItem) {
                    throw new Error('Balance item not found');
                }
                mappedBalanceItems.set(balanceItem, item.price);
                createdBalanceItems.push(balanceItem);
            }

            // Apply discounts
            // Automatically add discounts
            /* const { price: totalPriceBefore, roundingAmount: roundingAmountBefore } = PaymentService.calculateTotalPrice({
                balanceItems: mappedBalanceItems,
                organization
            })

            await BalanceItemService.applyDiscountsToCheckout({
                totalPrice: totalPriceBefore - roundingAmountBefore,
                balanceItems: mappedBalanceItems,
                sellingOrganizationId: organization.id,
                payingOrganizationId: payingOrganization?.id,
                payingUserId: user?.id
            }); */

            try {
                const response = await PaymentService.createPayment({
                    balanceItems: mappedBalanceItems,
                    organization,
                    user,
                    checkout: request.body,
                    members,
                    serviceFeeType: 'members',
                    payingOrganization,
                    createMandate: null,
                    useMandate: null,
                    paymentConfiguration: organization.meta.registrationPaymentConfiguration,
                    privatePaymentConfiguration:
                        organization.privateMeta.registrationPaymentConfiguration,
                });

                if (response) {
                    paymentUrl = response.paymentUrl;
                    paymentQRCode = response.paymentQRCode;
                    payment = response.payment;
                }
            } finally {
                // Update cached balance items pending amount (only created balance items, because those are involved in the payment)
                await BalanceItemService.updatePaidAndPending(createdBalanceItems);
            }
        } else {
            if (checkout.isAdminFromSameOrganization) {
                await MemberTrustService.onRegisteredByAdmin(
                    payRegistrations
                        .filter(
                            ({ item }) =>
                                item.group.type === GroupType.Membership &&
                                // Moving or editing says nothing about knowing the member
                                !item.replaceRegistrations.some(
                                    (r) => r.group.type === GroupType.Membership,
                                ),
                        )
                        .map(({ registration }) => registration.memberId),
                    organization.id,
                    user.id,
                );
                await MemberTrustService.onMovedByAdmin(
                    trustedMovedMemberIds,
                    organization.id,
                    user.id,
                );
            }

            // Mark as paid/valid without creating a payment
            for (const balanceItem of markValidList) {
                await BalanceItemService.markPaid(balanceItem, null, organization);
            }

            if (checkout.isAdminFromSameOrganization) {
                await MemberTrustService.onUnsubscribedByAdmin(
                    deactivatedRegistrations
                        .filter(
                            (r) =>
                                // Not who doesn't come to an event after all
                                groups.find((g) => g.id === r.groupId)?.type ===
                                GroupType.Membership,
                        )
                        .map((r) => r.memberId),
                    organization.id,
                    user.id,
                );
            }
        }

        return { payment, paymentUrl, paymentQRCode };
    }
}
