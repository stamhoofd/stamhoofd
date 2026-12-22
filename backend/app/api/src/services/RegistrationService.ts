import { logs, SeverityNumber } from '@opentelemetry/api';
import { reportException } from '@stamhoofd/common-errors';
import { ManyToOneRelation } from '@stamhoofd/node-database';
import { encodeObject } from '@stamhoofd/common-encoding';
import type { MemberWithUsers } from '@stamhoofd/models';
import {
    BalanceItem,
    DocumentTemplate,
    Group,
    Member,
    Organization,
    Platform,
    Registration,
    RegistrationInvitation,
} from '@stamhoofd/models';
import { DocumentService } from './DocumentService.js';
import { runAfterUnlock } from '../helpers/AfterUnlock.js';
import { sendEmailTemplate } from '../helpers/EmailBuilder.js';
import { isCanceledError, QueueHandler } from '@stamhoofd/queues';
import {
    AppliedRegistrationDiscount,
    AuditLogSource,
    BalanceItemRelationType,
    BalanceItemStatus,
    BalanceItemType,
    EmailTemplateType,
    getAppHost,
    GroupType,
    Recipient,
    Replacement,
    StockReservation,
    Version,
} from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { AuditLogService } from './AuditLogService.js';
import { GroupService } from './GroupService.js';
import { PlatformMembershipService } from './PlatformMembershipService.js';
import { RegistrationNotificationService } from './RegistrationNotificationService.js';

const logger = logs.getLogger('@stamhoofd/backend');

export const RegistrationService = {
    /**
     * If the registration was marked valid, and later paid, we'll still shorten the trail until period
     */
    async markRepeatedPaid(registrationId: string) {
        const registration = await Registration.getByID(registrationId);
        if (!registration) {
            throw new Error('Registration not found');
        }

        if (registration.registeredAt !== null && registration.deactivatedAt === null) {
            // Already valid
            if (registration.trialUntil && registration.trialUntil > new Date()) {
                registration.trialUntil = new Date();
                await registration.save();
                await this.updateMembershipsAfterUnlock(registration.memberId);
            }
        }
        // do nothing: possible that we canceled the registration and don't want to reactivate it when we mark something paid
    },

    async markValid(registrationId: string, options?: { paid?: boolean }) {
        const registration = await Registration.getByID(registrationId);
        if (!registration) {
            throw new Error('Registration not found');
        }

        if (registration.registeredAt !== null && registration.deactivatedAt === null) {
            // Already valid
            if (options?.paid && registration.trialUntil && registration.trialUntil > new Date()) {
                registration.trialUntil = new Date();
                await registration.save();
                await this.updateMembershipsAfterUnlock(registration.memberId);
            }
            return false;
        }

        if (options?.paid && registration.trialUntil && registration.trialUntil > new Date()) {
            registration.trialUntil = new Date();
        }
        registration.reservedUntil = null;
        registration.registeredAt = registration.registeredAt ?? new Date();
        registration.deactivatedAt = null;
        registration.canRegister = false;
        await registration.save();
        RegistrationService.scheduleStockUpdate(registration.id);

        await this.updateMembershipsAfterUnlock(registration.memberId);
        await runAfterUnlock(() => this.runActivationEffects(registration));

        return true;
    },

    async updateMembershipsAfterUnlock(memberId: string) {
        await runAfterUnlock(async () => {
            await PlatformMembershipService.updateMembershipsForId(memberId);
        });
    },

    /**
     * What has to happen after a registration became valid, except for the memberships. A failure
     * in a step itself is reported and doesn't stop the next ones, but a failure to load the group,
     * the member or the invitation skips everything that follows.
     */
    async runActivationEffects(registration: Registration) {
        const group = await Group.getByID(registration.groupId);
        if (group) {
            await this.handleWaitingListRegistrationAndInvitation(registration, group);
        }

        const member = await Member.getByIdWithUsers(registration.memberId);

        if (registration.sendConfirmationEmail && group && member) {
            try {
                await RegistrationService.sendEmailTemplate(group, member, {
                    type: EmailTemplateType.RegistrationConfirmation,
                });
            } catch (e) {
                void reportException({
                    error: e,
                    boundary: 'backend.registration.send_confirmation_email',
                    logger,
                    body: 'Failed to send the confirmation email of a registration',
                });
            }
        }

        if (member) {
            const registrationMemberRelation = new ManyToOneRelation(Member, 'member');
            registrationMemberRelation.foreignKey = Member.registrations.foreignKey;
            await DocumentService.updateForRegistration(
                registration.setRelation(registrationMemberRelation, member),
            );

            // update lastRegisteredAt (should not be awaited)
            member
                .tryUpdateLastRegisteredAt(registration)
                // errors should never stop other logic, lastRegisteredAt is only used for sorting
                .catch((error) => {
                    void reportException({
                        error,
                        boundary: 'backend.registration.update_last_registered_at',
                        logger,
                        body: 'Failed to update registration dependencies after validation',
                    });
                });
        }

        // The occupancy is only informative (stock is validated with the stock reservations). Waiting
        // calls share one update, so a failure must not stop activating all of their registrations.
        try {
            await GroupService.updateOccupancy(registration.groupId);
        } catch (e) {
            void reportException({
                error: e,
                boundary: 'backend.registration.update_occupancy',
                logger,
                body: 'Failed to update the occupancy after activating a registration',
            });
        }

        try {
            if (group) {
                await RegistrationNotificationService.notifyRegistrationCreated(
                    registration,
                    group,
                );
            }
        } catch (e) {
            void reportException({
                error: e,
                boundary: 'backend.registration.send_notification',
                logger,
                body: 'Failed to send registration notification',
            });
        }
    },

    /**
     * Delete all the invitations for the group and member linked to the registration.
     * Will not throw if it fails.
     * @param registration
     */
    async handleWaitingListRegistrationAndInvitation(
        registration: Registration,
        group: Group,
    ): Promise<void> {
        if (group.type === GroupType.WaitingList) {
            // skip if waiting list (waiting lists cannot have invitations)
            return;
        }

        // get invitation for this group and member (can only be 1)
        const invitation = await RegistrationInvitation.select()
            .where('groupId', registration.groupId)
            .andWhere('memberId', registration.memberId)
            .first(false);

        const waitingListIds = new Set<string>();

        if (group.waitingListId) {
            // we should check if the member is on the waiting list of this group
            waitingListIds.add(group.waitingListId);
        }

        if (invitation) {
            // delete the invitation
            try {
                await invitation.delete();
            } catch (e) {
                // an error should not stop other logic (impact of an error is low)
                void reportException({
                    error: e,
                    boundary: 'backend.registration.delete_used_invitation',
                    logger,
                    body: 'Failed to delete used registration invitation',
                });
            }
        }

        // unsubscribe from waiting list
        if (group.waitingListId) {
            try {
                // get the registration for the waiting list (should only be 1)
                const waitingListRegistration = await Registration.select()
                    .where('groupId', group.waitingListId)
                    .where('memberId', registration.memberId)
                    .where('deactivatedAt', null)
                    .whereNot('registeredAt', null)
                    .first(false);

                if (waitingListRegistration) {
                    // unsubscribe for waiting list (waiting lists cannot have a price -> balance items should not be updated)
                    await RegistrationService.deactivate(waitingListRegistration);
                    await GroupService.updateOccupancy(group.waitingListId);
                }
            } catch (e) {
                // an error should not stop other logic (impact of an error is low)
                void reportException({
                    error: e,
                    boundary: 'backend.registration.remove_from_waiting_list',
                    logger,
                    body: 'Failed to remove registration from waiting list',
                });
            }
        }
    },

    async getRecipients(member: MemberWithUsers, organization: Organization, group: Group) {
        const allowedEmails = member.details.getNotificationEmails();
        const platform = await Platform.getSharedStruct();

        return member.users
            .map((user) =>
                Recipient.create({
                    firstName: user.firstName,
                    lastName: user.lastName,
                    email: user.email,
                    userId: user.id,
                    language: user.language ?? member.details.language,
                    replacements: [
                        Replacement.create({
                            token: 'firstNameMember',
                            value: member.details.firstName,
                        }),
                        Replacement.create({
                            token: 'lastNameMember',
                            value: member.details.lastName,
                        }),
                        Replacement.create({
                            token: 'registerUrl',
                            value:
                                'https://' +
                                getAppHost(
                                    'registration',
                                    organization,
                                    user.permissions?.forOrganization(
                                        organization,
                                        platform,
                                        user.email,
                                        { inheritFromPlatform: false },
                                    )?.isEmpty === false,
                                ),
                        }),
                        Replacement.create({
                            token: 'groupName',
                            value: group.settings.name.toString(),
                        }),
                    ],
                }),
            )
            .filter((r) => allowedEmails.includes(r.email.toLocaleLowerCase()));
    },

    async sendEmailTemplate(
        group: Group,
        member: MemberWithUsers,
        data: {
            type: EmailTemplateType;
        },
    ) {
        const organization = await Organization.getByID(group.organizationId);
        if (!organization) {
            return;
        }

        const recipients = await RegistrationService.getRecipients(member, organization, group);

        // Create e-mail builder
        await sendEmailTemplate(organization, {
            template: {
                type: data.type,
                group,
            },
            recipients,
            type: 'transactional',
        });
    },

    async updateDiscounts(registrationId: string) {
        await AuditLogService.setContext({ source: AuditLogSource.System }, async () => {
            await QueueHandler.schedule({
                queue: 'registration-discounts-update',
                id: registrationId,
                handler: async function (this: undefined) {
                    const registration = await Registration.getByID(registrationId);
                    if (!registration) {
                        throw new Error('Registration not found');
                    }

                    // Fetch all discounts that have been granted to this registration
                    const discountBalanceItems = await BalanceItem.select()
                        .where('registrationId', registrationId)
                        .where('organizationId', registration.organizationId)
                        .where('type', BalanceItemType.RegistrationBundleDiscount)
                        .where('status', BalanceItemStatus.Due)
                        .fetch();

                    let before: string | undefined;
                    if (STAMHOOFD.environment !== 'production') {
                        // This is an expensive operation, so keep track of whether it was actually necessary so we can detect performance issues
                        before = JSON.stringify(
                            encodeObject(registration.discounts, { version: Version }),
                        );
                    }

                    // Reset registration discounts
                    registration.discounts = new Map();

                    for (const balanceItem of discountBalanceItems) {
                        const discount = balanceItem.relations.get(
                            BalanceItemRelationType.Discount,
                        );
                        if (!discount) {
                            continue;
                        }

                        let existing = registration.discounts.get(discount.id);

                        if (!existing) {
                            existing = AppliedRegistrationDiscount.create({
                                name: discount.name,
                                amount: 0,
                            });
                            registration.discounts.set(discount.id, existing);
                        }
                        existing.amount += -balanceItem.price; // price is negative means it has been discounted, and we store a positive amount with the discount

                        if (existing.amount === 0) {
                            // Delete the discount
                            registration.discounts.delete(discount.id);
                        }
                    }

                    logger.emit({
                        severityNumber: SeverityNumber.INFO,
                        body: 'Saving updated registration discounts',
                    });

                    if (STAMHOOFD.environment !== 'production') {
                        const after = JSON.stringify(
                            encodeObject(registration.discounts, { version: Version }),
                        );
                        if (before === after) {
                            logger.emit({
                                severityNumber: SeverityNumber.WARN,
                                body: 'Unnecessary update of registration discounts',
                            });
                        }
                    }

                    await registration.save();
                    return true;
                },
            });
        });
    },

    async deactivate(registration: Registration, _group?: Group, _member?: Member) {
        if (registration.deactivatedAt !== null) {
            return;
        }

        // Clear the registration
        registration.deactivatedAt = new Date();
        await registration.save();
        RegistrationService.scheduleStockUpdate(registration.id);

        await PlatformMembershipService.updateMembershipsForId(registration.memberId);

        await DocumentTemplate.deleteForRegistrations([registration]);
    },

    /**
     * Adds or removes the order to the stock of the webshop (if it wasn't already included). If amounts were changed, only those
     * changes will get added
     * Should always happen in the webshop-stock queue to prevent multiple webshop writes at the same time
     * + in combination with validation and reading the webshop
     */
    scheduleStockUpdate(id: string) {
        this.scheduleStockUpdateAsync(id);
    },

    /**
     * The stock a registration uses in its group, when it uses stock
     */
    getGroupStockReservations(registration: Registration): StockReservation[] {
        return [
            StockReservation.create({
                objectId: registration.groupPrice.id,
                objectType: 'GroupPrice',
                amount: 1,
            }),
            ...registration.options.map((o) => {
                return StockReservation.create({
                    objectId: o.option.id,
                    objectType: 'GroupOption',
                    amount: o.amount,
                });
            }),
        ];
    },

    /**
     * The stock reservations stored in a registration that uses stock: its group, with the stock it uses there
     */
    getStockReservations(registration: Registration): StockReservation[] {
        return [
            StockReservation.create({
                objectId: registration.groupId,
                objectType: 'Group',
                amount: 1,
                children: RegistrationService.getGroupStockReservations(registration),
            }),
        ];
    },

    /**
     * Avoid calling this method directly. This can cause race conditions.
     */
    async unsafeStockUpdate(updated: Registration) {
        const includeStock = updated.shouldIncludeStock();

        // Group level stock reservations (stored in the group)
        const groupStockReservations = includeStock
            ? RegistrationService.getGroupStockReservations(updated)
            : [];

        // Replace the reservations we've already made. Each group is updated at once: freeing first
        // and adding again in a second update would briefly show too much stock to other checkouts.
        const groupIds = Formatter.uniqueArray([
            ...updated.stockReservations.flatMap((r) =>
                r.objectType === 'Group' ? [r.objectId] : [],
            ),
            ...(includeStock ? [updated.groupId] : []),
        ]);
        for (const groupId of groupIds) {
            await Group.updateStockReservations(groupId, {
                free: StockReservation.filter('Group', groupId, updated.stockReservations),
                add: groupId === updated.groupId ? groupStockReservations : [],
            });
        }

        if (includeStock) {
            updated.stockReservations = RegistrationService.getStockReservations(updated);
            await updated.save();
        } else {
            if (updated.stockReservations.length) {
                updated.stockReservations = [];
                await updated.save();
            }
        }
    },

    /**
     * Avoid calling this method directly. This can cause race conditions.
     * Does not clear registration.stockReservations.
     */
    async unsafeFreeGroupStockReservations(registration: Registration) {
        if (registration.stockReservations) {
            const groupIds = Formatter.uniqueArray(
                registration.stockReservations.flatMap((r) =>
                    r.objectType === 'Group' ? [r.objectId] : [],
                ),
            );
            for (const groupId of groupIds) {
                const stocks = StockReservation.filter(
                    'Group',
                    groupId,
                    registration.stockReservations,
                );

                // Technically we don't need to await this, but okay...
                await Group.freeStockReservations(groupId, stocks);
            }
        }
    },

    /**
     * Deletes a registration of a member that is being deleted, and frees the stock it reserved.
     *
     * This runs in the stock queue of the registration. A stock update that runs before it is included in the freed stock,
     * and a stock update that runs after it no longer finds the registration.
     *
     * Deletes with a query, just like the cascade of deleting the member: no model events or audit logs.
     */
    async deleteForDeletedMember(id: string): Promise<void> {
        try {
            await AuditLogService.setContext({ source: AuditLogSource.System }, async () => {
                await QueueHandler.schedule({
                    queue: 'registration-stock-update',
                    id,
                    handler: async function (this: undefined) {
                        const registration = await Registration.getByID(id);
                        if (!registration) {
                            return;
                        }

                        // Delete first: if this fails, the registration keeps its stock
                        await Registration.delete().where('id', id);

                        try {
                            await RegistrationService.unsafeFreeGroupStockReservations(
                                registration,
                            );
                        } catch (e) {
                            // The registration is gone, so this should not block deleting the member
                            void reportException({
                                error: e,
                                boundary: 'backend.registration.free_deleted_stock',
                                logger,
                                body: 'Failed to free the stock of deleted registration',
                            });
                        }
                    },
                });
            });
        } catch (e) {
            if (!isCanceledError(e)) {
                throw e;
            }

            // A stock update for the same registration canceled this job before it started. Try again after that update.
            await RegistrationService.deleteForDeletedMember(id);
        }
    },

    /**
     * Clears the reservation of a registration, and frees its stock when it is not active. The stock is
     * freed first: if that fails, the registration keeps its reservation, so freeing it is tried again
     * when the reservation expires (see freeExpiredReservations).
     */
    async freeReservation(
        id: string,
        { expiredBefore }: { expiredBefore?: Date } = {},
    ): Promise<void> {
        try {
            await AuditLogService.setContext({ source: AuditLogSource.System }, async () => {
                await QueueHandler.schedule({
                    queue: 'registration-stock-update',
                    id,
                    handler: async function (this: undefined) {
                        const registration = await Registration.getByID(id);
                        if (!registration || registration.reservedUntil === null) {
                            return;
                        }
                        if (expiredBefore && registration.reservedUntil >= expiredBefore) {
                            // Reserved again in the meantime
                            return;
                        }

                        registration.reservedUntil = null;

                        // Frees the stock in the groups (an active registration keeps it), and saves
                        // the registration when its stock changed
                        await RegistrationService.unsafeStockUpdate(registration);
                        await registration.save();
                    },
                });
            });
        } catch (e) {
            if (!isCanceledError(e)) {
                throw e;
            }

            // A stock update for the same registration canceled this job before it started. Try again after that update.
            await RegistrationService.freeReservation(id, { expiredBefore });
        }
    },

    /**
     * Frees the stock of reservations that expired, e.g. because the payment was never completed. A
     * reservation that can't be freed stays expired, so it is tried again the next time.
     */
    async freeExpiredReservations() {
        const now = new Date();
        const registrations = await Registration.select()
            .where('reservedUntil', '<', now)
            .limit(200)
            .fetch();

        const groupIds = new Set<string>();
        for (const registration of registrations) {
            try {
                await RegistrationService.freeReservation(registration.id, { expiredBefore: now });
                groupIds.add(registration.groupId);
            } catch (e) {
                void reportException({
                    error: e,
                    boundary: 'backend.registration.free_expired_reservation',
                    logger,
                    body: 'Failed to free an expired reservation',
                });
            }
        }

        for (const groupId of groupIds) {
            try {
                await GroupService.updateOccupancy(groupId);
            } catch (e) {
                // The reservations are freed already: keep updating the other groups
                void reportException({
                    error: e,
                    boundary: 'backend.registration.update_occupancy',
                    logger,
                    body: 'Failed to update the occupancy after freeing reservations',
                });
            }
        }
    },

    async scheduleStockUpdateAsync(id: string) {
        QueueHandler.cancel({ queue: 'registration-stock-update', id });

        await RegistrationService.scheduleStockUpdateJob(id).catch((e) => {
            // A newer update for the same registration replaced this one
            if (!isCanceledError(e)) {
                void reportException({
                    error: e,
                    boundary: 'backend.registration.update_stock',
                    logger,
                    body: 'Failed to update registration stock',
                });
            }
        });
    },

    /**
     * Applies the stock of a registration to its groups, and only returns once that is done. Unlike
     * scheduleStockUpdateAsync, this throws when it fails.
     */
    async updateStock(id: string): Promise<void> {
        try {
            await RegistrationService.scheduleStockUpdateJob(id);
        } catch (e) {
            if (!isCanceledError(e)) {
                throw e;
            }

            // A newer update for the same registration replaced this one before it started, and might
            // still be waiting. Wait for an update that runs after it.
            await RegistrationService.updateStock(id);
        }
    },

    async scheduleStockUpdateJob(id: string) {
        await AuditLogService.setContext({ source: AuditLogSource.System }, async () => {
            await QueueHandler.schedule({
                queue: 'registration-stock-update',
                id,
                handler: async function (this: undefined) {
                    const updated = await Registration.getByID(id);

                    if (!updated) {
                        return;
                    }

                    await RegistrationService.unsafeStockUpdate(updated);
                },
            });
        });
    },
};
