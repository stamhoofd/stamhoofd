import { ManyToOneRelation } from '@stamhoofd/node-database';
import type { Decoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { SimpleError } from '@stamhoofd/common-errors';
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
    IDRegisterCheckout,
    Payment as PaymentStruct,
    PlatformFamily,
    ReceivableBalanceType,
    RegisterResponse,
    TranslatedString,
} from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

import { AuthenticatedStructures } from '../../../helpers/AuthenticatedStructures.js';
import { Context } from '../../../helpers/Context.js';
import { updateMemberDetailsUitpasNumber } from '../../../helpers/updateMemberDetailsUitpasNumber.js';
import { BalanceItemService } from '../../../services/BalanceItemService.js';
import { GroupService } from '../../../services/GroupService.js';
import { PaymentService } from '../../../services/PaymentService.js';
import { RegistrationService } from '../../../services/RegistrationService.js';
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

/**
 * What the second phase of a checkout continues with after the first phase reserved the stock.
 */
type ReservedCheckout = {
    checkout: RegisterCheckout;
    members: MemberWithUsersRegistrationsAndGroups[];
    accessibleMemberIds: Set<string>;
    groups: Group[];
    payRegistrations: { registration: RegistrationWithMemberAndGroup; item: RegisterItem }[];
    deactivatedRegistrations: Registration[];
    balanceItemsModels: BalanceItem[];
    payingOrganization: Organization | null;
    /**
     * Released when the checkout is finished
     */
    lockedKeys: string[];
};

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
     * Members and balance items of checkouts that left the queue and are still being finished. Like the
     * queue itself, this only protects checkouts handled by the same process.
     */
    static readonly lockedKeys = new Set<string>();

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

    async handle(request: DecodedRequest<Params, Query, Body>) {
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

        // Update balances before we start. Checkouts that are still running for the same members are
        // refused below, so this doesn't need to wait in the queue.
        await BalanceItemService.flushCaches(organization.id);

        const queuedAt = Date.now();

        // Checkouts of the same organization reserve their stock one at a time, so the stock a cart is
        // validated against already includes the registrations and reservations made just before it
        const reserved = await QueueHandler.schedule(
            'register-members-' + organization.id,
            async () => {
                this.throwIfQueuedCheckoutIsStale(request, queuedAt);
                return await this.reserve(request, { organization, user, whoWillPayNow });
            },
        );

        // The reservations hold the stock, so the slow part (balance items and the payment provider)
        // can run outside the queue
        try {
            return await this.finish(request, { organization, user, whoWillPayNow }, reserved);
        } finally {
            for (const key of reserved.lockedKeys) {
                RegisterMembersEndpoint.lockedKeys.delete(key);
            }
        }
    }

    /**
     * Keys are scoped to the organization, because only checkouts of the same organization share the
     * queue that checks and adds them.
     */
    private getLockKeys(
        organization: Organization,
        members: MemberWithUsersRegistrationsAndGroups[],
        balanceItems: BalanceItem[],
    ) {
        return [
            ...members.map((m) => organization.id + '/member-' + m.id),
            ...balanceItems.map((b) => organization.id + '/balance-item-' + b.id),
        ];
    }

    /**
     * Throws when another checkout that is still creating its payment involves the same members or
     * balance items: it would be validated before the other one is activated or its payment is pending,
     * so the same member could be registered twice or the same balance item paid twice.
     */
    private assertNotLocked(keys: string[]) {
        if (keys.some((key) => RegisterMembersEndpoint.lockedKeys.has(key))) {
            throw new SimpleError({
                code: 'checkout_in_progress',
                message: 'Another checkout for the same members or balance items is in progress',
                human: $t(
                    'Er wordt al een andere inschrijving of betaling verwerkt. Probeer het over enkele ogenblikken opnieuw.',
                ),
                statusCode: 409,
            });
        }
    }

    /**
     * When the connection is gone, nobody receives the response: the checkout would still reserve
     * stock and create a payment. A checkout that waited too long might not finish before the
     * connection times out either.
     */
    private throwIfQueuedCheckoutIsStale(
        request: DecodedRequest<Params, Query, Body>,
        queuedAt: number,
    ) {
        let message: string | null = null;
        if (request.request.request?.socket.destroyed) {
            message = 'Connection closed while waiting in the queue';
        } else if (Date.now() - queuedAt > maxQueueWaitTime) {
            message = 'Checkout waited too long in the queue';
        }

        if (message) {
            throw new SimpleError({
                code: 'too_busy',
                message,
                human: $t('%a9j'),
                statusCode: 503,
            });
        }
    }

    /**
     * Validates the checkout against the current stock and saves the registrations with a reservation
     * (and deactivates deleted registrations), so the next checkout is validated against it.
     * Runs in the checkout queue of the organization: keep this as short as possible.
     */
    private async reserve(
        request: DecodedRequest<Params, Query, Body>,
        { organization, user, whoWillPayNow }: CheckoutContext,
    ): Promise<ReservedCheckout> {
        const deleteRegistrationIds = request.body.cart.deleteRegistrations.map(
            (i) => i.registrationId,
        );
        const deleteRegistrationModels = (
            deleteRegistrationIds.length
                ? await Registration.getByIDs(...deleteRegistrationIds)
                : []
        ).filter((r) => r.organizationId === organization.id);

        // Validate balance items (can only happen serverside)
        const balanceItemIds = request.body.cart.balanceItems.map((i) => i.item.id);
        console.log('cart ids', balanceItemIds);
        let memberBalanceItemsStructs: BalanceItemStruct[] = [];
        let balanceItemsModels: BalanceItem[] = [];
        if (balanceItemIds.length > 0) {
            balanceItemsModels = await BalanceItem.where({
                id: { sign: 'IN', value: balanceItemIds },
                organizationId: organization.id,
            });
            if (balanceItemsModels.length !== balanceItemIds.length) {
                throw new SimpleError({
                    code: 'invalid_data',
                    message: $t('%vg'),
                });
            }
            memberBalanceItemsStructs = balanceItemsModels.map((i) => i.getStructure());
        }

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

        // Only allow balance items of the user, the user's members or the paying organization
        // (members of balance items are access checked below when registering as an organization)
        const userMemberIds = new Set(members.map((m) => m.id));
        for (const balanceItem of balanceItemsModels) {
            const allowed = request.body.asOrganizationId
                ? balanceItem.memberId !== null ||
                  balanceItem.payingOrganizationId === request.body.asOrganizationId
                : (balanceItem.memberId !== null && userMemberIds.has(balanceItem.memberId)) ||
                  balanceItem.userId === user.id;

            if (!allowed) {
                throw new SimpleError({
                    code: 'invalid_data',
                    message: $t('%vg'),
                });
            }
        }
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

        const lockedKeys = this.getLockKeys(organization, members, balanceItemsModels);
        this.assertNotLocked(lockedKeys);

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
        const deactivatedRegistrations: Registration[] = [];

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
                    message: $t('%vk', { total: Formatter.price(totalPrice) }),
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

        const registrationMemberRelation = new ManyToOneRelation(Member, 'member');
        registrationMemberRelation.foreignKey = 'memberId';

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

        console.log(
            'Registering members using whoWillPayNow',
            whoWillPayNow,
            checkout.paymentMethod,
            totalPrice,
        );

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

            // We can alter right away since whoWillPayNow is nobody, and shouldMarkValid will always be true
            // Find all balance items of this registration and set them to Canceled
            if (cancellationFeePercentage !== 100_00) {
                // Only cancel balances if we don't charge 100% cancellation fee
                // Also - this avoid creating a new cancellation fee balance item together with canceling the registration balance item, which is more complicated
                await BalanceItem.deleteForDeletedRegistration(existingRegistration.id, {
                    cancellationFeePercentage,
                });
            }

            // Clear the registration
            let group = groups.find((g) => g.id === existingRegistration.groupId);
            if (!group) {
                group = await Group.getByID(existingRegistration.groupId);
                if (group) {
                    groups.push(group);
                }
            }
            const member = members.find((m) => m.id === existingRegistration.memberId);

            await RegistrationService.deactivate(existingRegistration, group, member);
            deactivatedRegistrations.push(existingRegistration);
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
                await registration.save();
            }

            // Apply the stock changes before the next queued checkout is validated: the updates
            // scheduled while deactivating are asynchronous and would land too late.
            // Note: a failing stock update is only logged, it does not end up in the catch below.
            for (const registration of [...registrations, ...deactivatedRegistrations]) {
                await RegistrationService.scheduleStockUpdateAsync(registration.id);
            }
        } catch (e) {
            await this.freeReservationsAfterError(registrations);
            throw e;
        }

        for (const key of lockedKeys) {
            RegisterMembersEndpoint.lockedKeys.add(key);
        }

        return {
            checkout,
            members,
            accessibleMemberIds,
            groups,
            payRegistrations,
            deactivatedRegistrations,
            balanceItemsModels,
            payingOrganization,
            lockedKeys,
        };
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
                console.error('Failed to clean up after a failed checkout', cleanupError);
            }
            throw e;
        }

        await this.updateOccupancy(groups, changedRegistrations);

        // Flush caches so data is up to date in response
        await BalanceItemService.flushCaches(context.organization.id);

        // We'll need to update the returned registrations as their values will have changed by marking the registration as valid
        await Registration.refreshAll(registrations);

        // Force reload registrations and group data
        Member.unloadRegistrations(members);
        await Member.loadRegistrations(members, true);

        return new Response(
            RegisterResponse.create({
                payment: result.payment
                    ? await AuthenticatedStructures.paymentGeneral(result.payment, true)
                    : null,
                members: await AuthenticatedStructures.membersBlob(
                    members.filter((m) => accessibleMemberIds.has(m.id)),
                ),
                registrations: registrations.map((r) =>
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
            console.error('Failed to free the reservations of a failed checkout', e);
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

        for (const registration of await Registration.getByIDs(...ids)) {
            const isActive =
                registration.registeredAt !== null && registration.deactivatedAt === null;
            const isPending = pendingBalanceItems.some((b) => b.registrationId === registration.id);
            if (registration.reservedUntil === null || isActive || isPending) {
                continue;
            }
            registration.reservedUntil = null;
            await registration.save();
            await RegistrationService.scheduleStockUpdateAsync(registration.id);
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
            payRegistrations,
            balanceItemsModels,
            payingOrganization,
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
            // Mark as paid/valid without creating a payment
            for (const balanceItem of markValidList) {
                await BalanceItemService.markPaid(balanceItem, null, organization);
            }
        }

        return { payment, paymentUrl, paymentQRCode };
    }
}
