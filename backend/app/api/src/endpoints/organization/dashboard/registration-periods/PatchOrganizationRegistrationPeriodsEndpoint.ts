import { logs, SeverityNumber } from '@opentelemetry/api';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import {
    GroupPrivateSettings,
    Group as GroupStruct,
    GroupType,
    OrganizationRegistrationPeriod as OrganizationRegistrationPeriodStruct,
    ResourcePermissions,
    Version,
} from '@stamhoofd/structures';

import type {
    AutoEncoderPatchType,
    Decoder,
    PatchableArrayAutoEncoder,
} from '@stamhoofd/common-encoding';
import { PatchableArrayDecoder, StringDecoder } from '@stamhoofd/common-encoding';
import { reportException, shouldReportError, SimpleError } from '@stamhoofd/common-errors';
import {
    Event,
    Group,
    Organization,
    OrganizationRegistrationPeriod,
    Platform,
    Registration,
    RegistrationInvitation,
    RegistrationPeriod,
} from '@stamhoofd/models';
import { Database } from '@stamhoofd/node-database';
import { SQL } from '@stamhoofd/node-sql';
import { AuthenticatedStructures } from '../../../../helpers/AuthenticatedStructures.js';
import { Context } from '../../../../helpers/Context.js';
import { RecordAnswerHelper } from '../../../../helpers/RecordAnswerHelper.js';
import { SetupStepUpdater } from '../../../../helpers/SetupStepUpdater.js';
import { GroupService } from '../../../../services/GroupService.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = Record<string, never>;
type Query = undefined;
type Body = PatchableArrayAutoEncoder<OrganizationRegistrationPeriodStruct>;
type ResponseBody = OrganizationRegistrationPeriodStruct[];

/**
 * One endpoint to create, patch and delete members and their registrations and payments
 */

export class PatchOrganizationRegistrationPeriodsEndpoint extends Endpoint<
    Params,
    Query,
    Body,
    ResponseBody
> {
    bodyDecoder = new PatchableArrayDecoder(
        OrganizationRegistrationPeriodStruct as Decoder<OrganizationRegistrationPeriodStruct>,
        OrganizationRegistrationPeriodStruct.patchType() as Decoder<
            AutoEncoderPatchType<OrganizationRegistrationPeriodStruct>
        >,
        StringDecoder,
    );

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'PATCH') {
            return [false];
        }

        const params = Endpoint.parseParameters(
            request.url,
            '/organization/registration-periods',
            {},
        );

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOrganizationScope();
        await Context.authenticate();

        if (!(await Context.auth.hasSomeAccess(organization.id))) {
            throw Context.auth.error();
        }

        const periods: OrganizationRegistrationPeriod[] = [];

        for (const { put } of request.body.getPuts()) {
            if (!(await Context.auth.hasFullAccess(organization.id))) {
                throw Context.auth.error();
            }
            periods.push(
                await PatchOrganizationRegistrationPeriodsEndpoint.createOrganizationPeriod(
                    organization,
                    put,
                ),
            );
        }

        const forceGroupIds: string[] = [];

        for (const patch of request.body.getPatches()) {
            const organizationPeriod = await OrganizationRegistrationPeriod.getByID(patch.id);

            if (!organizationPeriod || organizationPeriod.organizationId !== organization.id) {
                throw new SimpleError({
                    code: 'not_found',
                    message: 'Period not found',
                    human: $t('%15j'),
                    statusCode: 404,
                });
            }

            const period = await RegistrationPeriod.getByID(organizationPeriod.periodId);

            if (
                !period ||
                (STAMHOOFD.userMode === 'organization' && period.organizationId !== organization.id)
            ) {
                throw new SimpleError({
                    code: 'not_found',
                    message: 'Period not found',
                    human: $t('%15j'),
                    statusCode: 404,
                });
            }

            if (
                (!period.organizationId && period.locked) ||
                (period.locked &&
                    period.organizationId &&
                    !(await Context.auth.hasFullAccess(period.organizationId)))
            ) {
                throw new SimpleError({
                    code: 'locked_period',
                    message: 'This period is locked',
                    human: $t('%15m', { '2000-2001': period.getStructure().nameShort }),
                });
            }

            // Check this before anything is saved
            const newGroupIds = patch.groups.getPuts().map(({ put }) => put.id);
            for (const id of newGroupIds) {
                await PatchOrganizationRegistrationPeriodsEndpoint.throwIfGroupExists(id);
            }

            let deleteUnreachable = false;
            const allowedIds: string[] = [];
            let wasInvalid = false;

            // Check if have an initial invalid state
            if (patch.settings) {
                // Already clean up the categories (not yet delete the groups)
                const groups = await Group.getAll(organization.id, organizationPeriod.periodId);
                await organizationPeriod.cleanCategories(groups);

                for (const category of organizationPeriod.settings.categories) {
                    if (category.groupIds.length && category.categoryIds.length) {
                        wasInvalid = true;
                    }
                }
            }

            // #region prevent patch category lock if no full platform access
            const originalCategories = organizationPeriod.settings.categories;

            if (await Context.auth.hasFullAccess(organization.id)) {
                if (patch.settings) {
                    if (patch.settings.categories) {
                        deleteUnreachable = true;
                    }
                    organizationPeriod.settings = organizationPeriod.settings.patch(patch.settings);
                }
            } else {
                /// Only allow editing category group ids
                if (patch.settings) {
                    // Only allow adding groups if we have create permissions in a given category group
                    if (patch.settings.categories && !Array.isArray(patch.settings.categories)) {
                        for (const pp of patch.settings.categories.getPatches()) {
                            const category = organizationPeriod.settings.categories.find(
                                (c) => c.id === pp.id,
                            );
                            if (!category) {
                                // Fail silently
                                continue;
                            }

                            if (
                                !(await Context.auth.canCreateGroupInCategory(
                                    organization.id,
                                    category,
                                ))
                            ) {
                                throw Context.auth.error($t('%Ez'));
                            }

                            // Only process puts
                            const ids = pp.groupIds.getPuts().map((p) => p.put);
                            for (const id of ids) {
                                if (newGroupIds.includes(id)) {
                                    allowedIds.push(id);
                                } else {
                                    await PatchOrganizationRegistrationPeriodsEndpoint.checkCanMoveGroup(
                                        id,
                                        organization.id,
                                    );
                                }
                                category.groupIds.push(id);
                                deleteUnreachable = true;
                            }
                        }
                    }
                }
            }

            // Check if we have a category with groups and categories combined
            if (patch.settings && !wasInvalid) {
                for (const category of organizationPeriod.settings.categories) {
                    if (category.groupIds.length && category.categoryIds.length) {
                        throw new SimpleError({
                            code: 'invalid_field',
                            field: 'categories',
                            message: 'Cannot have groups and categories combined',
                            human: $t('%F0'),
                        });
                    }
                }
            }

            // #region handle locked categories
            if (!Context.auth.hasPlatformFullAccess()) {
                const categoriesAfterPatch = organizationPeriod.settings.categories;

                for (const categoryBefore of originalCategories) {
                    const locked = categoryBefore.settings.locked;

                    if (locked) {
                        // todo: use existing function, now a category could still be deleted if the category is moved to another category and that catetory is deleted
                        const categoryId = categoryBefore.id;
                        const refCountBefore = originalCategories.filter((c) =>
                            c.categoryIds.includes(categoryId),
                        ).length;
                        const refCountAfter = categoriesAfterPatch.filter((c) =>
                            c.categoryIds.includes(categoryId),
                        ).length;
                        const isDeleted = refCountAfter < refCountBefore;

                        if (isDeleted) {
                            throw Context.auth.error($t('%F1'));
                        }
                    }

                    const categoryAfter = categoriesAfterPatch.find(
                        (c) => c.id === categoryBefore.id,
                    );

                    if (!categoryAfter) {
                        if (locked) {
                            throw Context.auth.error($t('%F1'));
                        }
                    } else if (locked !== categoryAfter.settings.locked) {
                        throw Context.auth.error($t('%F2'));
                    }

                    if (!locked || !categoryAfter) {
                        continue;
                    }

                    const settingsBefore = categoryBefore.settings;
                    const settingsAfter = categoryAfter.settings;

                    if (settingsBefore.name !== settingsAfter.name) {
                        throw Context.auth.error($t('%F3'));
                    }
                }
            }
            // #endregion

            let shouldUpdateSetupSteps = false;

            // A group, its place in the categories and the permissions of its author are saved together
            await Database.instance.beginTransaction(async () => {
                await organizationPeriod.save();

                // Check changes to groups
                const deleteGroups = patch.groups.getDeletes();
                if (deleteGroups.length > 0) {
                    shouldUpdateSetupSteps = true;
                    for (const id of deleteGroups) {
                        await PatchOrganizationRegistrationPeriodsEndpoint.deleteGroup(id);
                        deleteUnreachable = true;
                    }
                }

                for (const groupPut of patch.groups.getPuts()) {
                    shouldUpdateSetupSteps = true;
                    groupPut.put.settings.throwIfInvalidPrices();
                    if (groupPut.put.type === GroupType.EventRegistration) {
                        throw new SimpleError({
                            code: 'invalid_group_type',
                            message: 'Cannot create groups for events via this endpoint',
                            human: $t('%1HF'),
                        });
                    }

                    const group = await PatchOrganizationRegistrationPeriodsEndpoint.createGroup(
                        groupPut.put,
                        organization.id,
                        period,
                        { allowedIds },
                    );
                    deleteUnreachable = true;
                    forceGroupIds.push(group.id);
                }
            });

            for (const struct of patch.groups.getPatches()) {
                const group = await PatchOrganizationRegistrationPeriodsEndpoint.patchGroup(
                    struct,
                    period,
                );
                forceGroupIds.push(group.id);
            }

            if (deleteUnreachable) {
                const groups = await Group.getAll(organization.id, organizationPeriod.periodId);

                // Delete unreachable categories first
                await organizationPeriod.cleanCategories(groups);
                await Group.deleteUnreachable(organization.id, organizationPeriod, groups);
            }

            if (shouldUpdateSetupSteps) {
                SetupStepUpdater.updateForOrganization(organization).catch((error) => {
                    void reportException({
                        error,
                        boundary: 'backend.setup_step.update_registration_period',
                        logger,
                        body: 'Failed to update organization setup steps for registration period',
                    });
                });
            }

            periods.push(organizationPeriod);
        }

        return new Response(
            await AuthenticatedStructures.organizationRegistrationPeriods(periods, undefined, {
                forceGroupIds,
            }),
        );
    }

    static async validateDefaultGroupId(id: string | null): Promise<string | null> {
        if (id === null) {
            return id;
        }
        const platform = await Platform.getSharedStruct();

        const defaultAgeGroup = platform.config.defaultAgeGroups.find((g) => g.id === id);

        if (defaultAgeGroup) {
            const organization = Context.organization;
            const tags = organization?.meta.tags ?? [];

            if (defaultAgeGroup.isEnabledForTags(tags)) {
                return id;
            }

            throw new SimpleError({
                code: 'invalid_default_age_group',
                message: 'Invalid default age group',
                human: $t('%F4'),
                statusCode: 400,
            });
        }

        throw new SimpleError({
            code: 'invalid_default_age_group',
            message: 'Invalid default age group',
            human: $t('%F5'),
            statusCode: 400,
        });
    }

    static async createOrganizationPeriod(
        organization: Organization,
        struct: OrganizationRegistrationPeriodStruct,
    ) {
        const period = await RegistrationPeriod.getByID(struct.period.id);

        if (!period) {
            throw new SimpleError({
                code: 'not_found',
                message: 'Period not found',
                human: $t('%15j'),
                statusCode: 404,
            });
        }

        if (STAMHOOFD.userMode === 'organization' && period.organizationId !== organization.id) {
            throw new SimpleError({
                code: 'invalid_period',
                message: 'Period has different organization id',
                statusCode: 400,
            });
        }

        if (period?.locked) {
            throw new SimpleError({
                code: 'locked_period',
                message: 'Period is locked',
                human: $t('%15m', { '2000-2001': period.getStructure().nameShort }),
            });
        }

        const maximumStart = 1000 * 60 * 60 * 24 * 31 * 8; // 8 months in advance
        if (
            period.startDate > new Date(Date.now() + maximumStart) &&
            STAMHOOFD.userMode === 'platform'
        ) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Period start date is too far in the future',
                human: $t('%15k'),
                field: 'period',
            });
        }

        // Period has ended
        if (
            STAMHOOFD.environment !== 'development' &&
            period.endDate < new Date() &&
            STAMHOOFD.userMode === 'platform'
        ) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Period has ended',
                human: $t('%15l'),
                field: 'period',
            });
        }

        const organizationPeriod = new OrganizationRegistrationPeriod();
        organizationPeriod.id = struct.id;
        organizationPeriod.organizationId = organization.id;
        organizationPeriod.periodId = struct.period.id;
        organizationPeriod.settings = struct.settings;
        await organizationPeriod.save();

        // Create waiting list groups first: a regular group referencing a waiting list requires
        // that waiting list group to already exist in the same period (see createGroup), otherwise
        // it fails with 'Waiting list not found' and gets silently skipped below.
        const sortedGroups = [...struct.groups].sort((a, b) => {
            if (a.type === GroupType.WaitingList && b.type !== GroupType.WaitingList) {
                return -1;
            }
            if (b.type === GroupType.WaitingList && a.type !== GroupType.WaitingList) {
                return 1;
            }
            return 0;
        });

        for (const s of sortedGroups) {
            s.settings.registeredMembers = 0;
            s.settings.reservedMembers = 0;
            try {
                await PatchOrganizationRegistrationPeriodsEndpoint.createGroup(
                    s,
                    organization.id,
                    period,
                );
            } catch (e) {
                const body = 'Error creating group';
                if (shouldReportError(e)) {
                    void reportException({
                        error: e,
                        boundary: 'backend.registration_period.duplicate_group',
                        logger,
                        body,
                    });
                } else {
                    // A group can be invalid in the duplicated period.
                    logger.emit({ severityNumber: SeverityNumber.WARN, body });
                }
            }
        }
        const groups = await Group.getAll(organization.id, organizationPeriod.periodId);

        // Delete unreachable categories first
        await organizationPeriod.cleanCategories(groups);
        await Group.deleteUnreachable(organization.id, organizationPeriod, groups);

        return organizationPeriod;
    }

    static async deleteGroup(id: string) {
        const model = await Group.getByID(id);
        if (!model || !(await Context.auth.canAccessGroup(model, PermissionLevel.Full))) {
            throw Context.auth.error($t('%F6'));
        }

        model.deletedAt = new Date();
        await model.save();

        const events = await Event.select().where('groupId', id).fetch();
        for (const event of events) {
            event.groupId = null;
            await event.save();
        }

        const groups = await Group.select().where('waitingListId', id).fetch();
        for (const group of groups) {
            group.waitingListId = null;
            await group.save();
        }

        // delete invitations
        await RegistrationInvitation.delete().where('groupId', id);
    }

    static async patchGroup(
        struct: AutoEncoderPatchType<GroupStruct>,
        period?: RegistrationPeriod | null,
        options: { allowPatchWaitingListPeriod?: boolean; isPatchingEvent?: boolean } = {},
    ) {
        const { allowPatchWaitingListPeriod = false, isPatchingEvent = false } = options;

        const model = await Group.getByID(struct.id);

        if (!model || !(await Context.auth.canAccessGroup(model, PermissionLevel.Full))) {
            throw Context.auth.error($t('%F7'));
        }

        if (struct.settings) {
            struct.settings.period = undefined; // Not allowed to patch manually

            if (struct.settings.recordCategories) {
                RecordAnswerHelper.throwIfPatchOrPutIsInvalid(
                    model.settings.recordCategories,
                    struct.settings.recordCategories,
                );
            }

            model.settings.patchOrPut(struct.settings);
        }

        if (struct.status) {
            model.status = struct.status;
        }

        if (struct.privateSettings) {
            model.privateSettings.patchOrPut(struct.privateSettings);

            if (!(await Context.auth.canAccessGroup(model, PermissionLevel.Full))) {
                throw new SimpleError({
                    code: 'missing_permissions',
                    message: 'You cannot restrict your own permissions',
                    human: $t('%F8'),
                });
            }
        }

        if (struct.cycle !== undefined) {
            model.cycle = struct.cycle;
        }

        if (struct.deletedAt !== undefined) {
            model.deletedAt = struct.deletedAt;
        }

        if (struct.defaultAgeGroupId !== undefined) {
            model.defaultAgeGroupId = await this.validateDefaultGroupId(struct.defaultAgeGroupId);
        }

        if (!period && !model.settings.period) {
            period = await RegistrationPeriod.getByID(model.periodId);

            if (!period) {
                throw new SimpleError({
                    code: 'missing_required_relation',
                    message: 'Relation periodId is missing on group ' + model.id,
                    statusCode: 500,
                });
            }
        }

        let shouldUpdatePeriodIds = false;

        if (period) {
            shouldUpdatePeriodIds = period.id !== model.periodId;

            if (shouldUpdatePeriodIds && period.locked) {
                if (
                    period.organizationId === null ||
                    !(await Context.auth.hasFullAccess(period.organizationId))
                ) {
                    throw new SimpleError({
                        code: 'locked_period',
                        message: 'This period is locked',
                        human: Context.i18n.$t('%AW'),
                    });
                }
            }

            if (shouldUpdatePeriodIds) {
                const oldOrganizationPeriod = await OrganizationRegistrationPeriod.select()
                    .where('periodId', model.periodId)
                    .where('organizationId', model.organizationId)
                    .first(false);
                if (
                    oldOrganizationPeriod &&
                    model.settings.hasBundleDiscounts(oldOrganizationPeriod)
                ) {
                    throw new SimpleError({
                        code: 'change_period_not_allowed',
                        message:
                            'This group cannot be moved to another period because it has bundle discounts.',
                        human: Context.i18n.$t('%1dG'),
                    });
                }

                if (!isPatchingEvent && struct.periodId === undefined) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        field: 'periodId',
                        message: 'Setting periodId is required when moving a group to a new period',
                    });
                }

                if (
                    STAMHOOFD.userMode === 'organization' &&
                    period.organizationId !== model.organizationId
                ) {
                    throw new SimpleError({
                        code: 'invalid_period',
                        message: 'Period has different organization id',
                        statusCode: 400,
                    });
                }

                // Check current period is locked
                const currentPeriod = await RegistrationPeriod.getByID(model.periodId);

                if (!currentPeriod) {
                    throw new SimpleError({
                        code: 'missing_required_relation',
                        message: 'Relation periodId is missing on group ' + model.id,
                        statusCode: 500,
                    });
                }

                if (currentPeriod.locked) {
                    if (
                        currentPeriod.organizationId === null ||
                        !(await Context.auth.hasFullAccess(currentPeriod.organizationId))
                    ) {
                        throw new SimpleError({
                            code: 'locked_period',
                            message: 'This period is locked',
                            human: $t('%1HS'),
                        });
                    }
                }

                if (
                    (!isPatchingEvent && model.type === GroupType.EventRegistration) ||
                    (model.type === GroupType.WaitingList && !allowPatchWaitingListPeriod)
                ) {
                    throw new SimpleError({
                        code: 'not_supported',
                        message: `Moving group with type ${model.type} to a different period is not supported`,
                        statusCode: 400,
                    });
                }

                if (model.type === GroupType.EventRegistration) {
                    await this.getOrganizationPeriodOrThrow(model.organizationId, period, {
                        isPatchingEvent,
                    });
                }
            }

            if (!isPatchingEvent) {
                if (struct.periodId !== undefined && struct.periodId !== period.id) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        field: 'periodId',
                        message:
                            'Cannot patch periodId to a different period then the one being patched',
                    });
                }
            }

            model.periodId = period.id;
            model.settings.period = period.getBaseStructure();

            if (model.type !== GroupType.EventRegistration) {
                if (!model.settings.hasCustomDates) {
                    model.settings.endDate = period.endDate;

                    // Note: start date is customizable, as long as it stays between period start and end
                    if (
                        model.settings.startDate < period.startDate ||
                        model.settings.startDate > period.endDate
                    ) {
                        model.settings.startDate = period.startDate;
                    }
                }

                if (model.settings.startDate > model.settings.endDate) {
                    model.settings.startDate = model.settings.endDate;
                }
            }
        }

        /**
         * A group should only be able to be moved to another period if the waiting list is not shared with other groups in the current period.
         */
        const throwIfUpdateWaitingListPeriodWithMultipleGroups = async (waitingListId: string) => {
            if (shouldUpdatePeriodIds) {
                const groupCount = await Group.select()
                    .where('waitingListId', waitingListId)
                    .whereNot('id', model.id)
                    .whereNot('periodId', model.periodId)
                    .limit(1)
                    .count();

                if (groupCount > 0) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        field: 'periodId',
                        message: 'Group has waiting list with other groups in the current period',
                        human: $t('%1HT'),
                    });
                }
            }
        };

        const patch = struct;
        const previousWaitingListId = model.waitingListId;
        let syncGroupWithEvent = false;
        if (patch.waitingList !== undefined) {
            if (patch.waitingList === null) {
                // delete
                if (model.waitingListId) {
                    model.waitingListId = null;
                }
            } else if (patch.waitingList.isPatch()) {
                throw new SimpleError({
                    code: 'invalid_field',
                    field: 'waitingList',
                    message: 'Cannot patch waitingList',
                });
            } else if (model.waitingListId !== patch.waitingList.id) {
                if (model.waitingListId) {
                    model.waitingListId = null;
                }
                patch.waitingList.type = GroupType.WaitingList;

                const existing = await this.getWaitingListToLink(patch.waitingList.id, model);
                model.waitingListId = existing.id;
                syncGroupWithEvent = true;
            }
        } else if (shouldUpdatePeriodIds && model.waitingListId && period) {
            // update waiting list period
            await throwIfUpdateWaitingListPeriodWithMultipleGroups(model.waitingListId);
            await PatchOrganizationRegistrationPeriodsEndpoint.patchGroup(
                GroupStruct.patch({
                    id: model.waitingListId,
                    periodId: period.id,
                }),
                period,
                {
                    allowPatchWaitingListPeriod: shouldUpdatePeriodIds,
                    isPatchingEvent,
                },
            );
        }

        if (shouldUpdatePeriodIds) {
            // change the period ids of the registrations in the group
            const { changedRows } = await SQL.update(Registration.table)
                .set('periodId', model.periodId)
                .where('groupId', model.id)
                .update();
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'Moved registrations to period',
                attributes: { changedRows: changedRows },
            });
        }

        model.settings.throwIfInvalidPrices();

        // Overwrite the occupancy values sent in the patch with the counted ones
        await GroupService.refreshOccupancy(model);
        await model.save();

        if (
            model.eventId &&
            previousWaitingListId &&
            previousWaitingListId !== model.waitingListId
        ) {
            await this.clearEventOfUnlinkedWaitingList(previousWaitingListId, model.eventId);
        }

        if (model.eventId && syncGroupWithEvent) {
            const event = await Event.getByID(model.eventId);
            if (event) {
                await event.syncGroupRequirements(model);
            }
        }

        // The saves above write the occupancy counted before saving: registrations that changed in the
        // meantime would not be counted
        // Outside a transaction this runs right away. The update runs in a queue that other requests share, so
        // inside a transaction it could wait for the changes of that same transaction.
        await Database.instance.afterCommit(async () => {
            await GroupService.updateOccupancy(model.id);
        });

        return model;
    }

    /**
     * A group is only reachable through the OrganizationRegistrationPeriod of its own period: without
     * one, its settings can no longer be opened (see useFetchOrganizationPeriodForGroup). Only event
     * groups need this: every other type is created and moved through an organization period that
     * exists by construction, since that period is what the request addresses.
     */
    static async getOrganizationPeriodOrThrow(
        organizationId: string,
        period: RegistrationPeriod,
        options?: { isPatchingEvent?: boolean },
    ): Promise<OrganizationRegistrationPeriod> {
        const organizationPeriod = await OrganizationRegistrationPeriod.select()
            .where('organizationId', organizationId)
            .where('periodId', period.id)
            .first(false);

        if (!organizationPeriod) {
            const organization = await Organization.getByID(organizationId);

            throw new SimpleError({
                code: 'missing_organization_period',
                message: `Organization ${organizationId} has not started period ${period.id}`,
                human: $t('%Zrr', {
                    organization: organization?.name ?? $t('%Zru'),
                    period: period.getStructure().nameShort,
                }),
                // Only set when patching an event: the period of an event group follows from the
                // start date of the event, which EditEventView renders this error under
                field: options?.isPatchingEvent ? 'startDate' : undefined,
                statusCode: 400,
            });
        }

        return organizationPeriod;
    }

    /**
     * Returns the existing waiting list with this id, if the user is allowed to use it as the waiting list of the group.
     */
    private static async getWaitingListToLink(waitingListId: string, group: Group): Promise<Group> {
        const waitingList = await Group.getByID(waitingListId);

        if (!waitingList) {
            throw new SimpleError({
                code: 'invalid_waiting_list',
                field: 'waitingList',
                message: 'Waiting list not found',
                human: $t('%ZZb'),
                statusCode: 404,
            });
        }

        if (waitingList.deletedAt) {
            throw new SimpleError({
                code: 'invalid_waiting_list',
                field: 'waitingList',
                message: 'Waiting list is deleted',
                human: $t('%ZZb'),
            });
        }

        if (waitingList.organizationId !== group.organizationId) {
            throw new SimpleError({
                code: 'invalid_field',
                field: 'waitingList',
                message: 'Waiting list group is already used in another organization',
            });
        }

        if (waitingList.type !== GroupType.WaitingList) {
            throw new SimpleError({
                code: 'invalid_field',
                field: 'waitingList',
                message: 'Group is not of type WaitingList',
            });
        }

        if (waitingList.periodId !== group.periodId) {
            throw new SimpleError({
                code: 'invalid_field',
                field: 'waitingList',
                message: 'Waiting list group is already used in another period',
                human: $t('%F9'),
            });
        }

        // Everyone who can edit an event gets access to the waiting list of its group. The groups of other
        // types don't give access to their waiting list, so there it can be shared without access to it.
        if (group.type === GroupType.EventRegistration || group.eventId) {
            if (!(await Context.auth.canAccessGroup(waitingList, PermissionLevel.Full))) {
                throw Context.auth.error($t('Je hebt geen toegangsrechten voor deze wachtlijst'));
            }
        }

        return waitingList;
    }

    /**
     * The author of a new group gets full access to it, so the id of an existing group can never be used.
     */
    private static async throwIfGroupExists(id: string) {
        const existing = await Group.getByID(id);
        if (existing) {
            throw new SimpleError({
                code: 'group_already_exists',
                field: 'id',
                message: 'A group with this id already exists',
                human: $t('Deze groep bestaat al'),
            });
        }
    }

    /**
     * A category gives access to its groups, so moving an existing group to it requires full access to that group.
     */
    private static async checkCanMoveGroup(id: string, organizationId: string) {
        const group = await Group.getByID(id);
        if (!group || group.organizationId !== organizationId) {
            throw new SimpleError({
                code: 'not_found',
                message: 'Group not found',
                human: $t('%ZtX'),
                statusCode: 404,
            });
        }

        if (!(await Context.auth.canAccessGroup(group, PermissionLevel.Full))) {
            throw Context.auth.error($t('%F7'));
        }
    }

    /**
     * Without this, an unlinked waiting list would still be deleted together with the event.
     */
    private static async clearEventOfUnlinkedWaitingList(waitingListId: string, eventId: string) {
        const waitingList = await Group.getByID(waitingListId);
        if (!waitingList || waitingList.eventId !== eventId) {
            return;
        }

        const otherGroup = await Group.select()
            .where('waitingListId', waitingListId)
            .where('eventId', eventId)
            .where('deletedAt', null)
            .first(false);

        if (otherGroup) {
            return;
        }

        waitingList.eventId = null;
        await waitingList.save();
    }

    static async createGroup(
        struct: GroupStruct,
        organizationId: string,
        period: RegistrationPeriod,
        options?: { allowedIds?: string[] },
    ): Promise<Group> {
        const allowedIds = options?.allowedIds ?? [];

        if (struct.type !== GroupType.EventRegistration && !allowedIds.includes(struct.id)) {
            if (!(await Context.auth.hasFullAccess(organizationId))) {
                throw Context.auth.error($t('%FA'));
            }
        } else {
            // For events, permission checking needs to happen outside this method (access to event = access to group)
        }

        if (period.locked) {
            throw new SimpleError({
                code: 'invalid_period',
                message: 'Period is locked',
                human: Context.i18n.$t('%AW'),
            });
        }

        struct.settings.validateName();

        if (STAMHOOFD.userMode === 'organization' && period.organizationId !== organizationId) {
            throw new SimpleError({
                code: 'invalid_period',
                message: 'Period has different organization id',
                statusCode: 400,
            });
        }

        if (struct.type === GroupType.EventRegistration) {
            await this.getOrganizationPeriodOrThrow(organizationId, period);
        }

        await this.throwIfGroupExists(struct.id);

        const user = Context.auth.user;

        const model = new Group();
        model.id = struct.id;
        model.organizationId = organizationId;
        model.defaultAgeGroupId = await this.validateDefaultGroupId(struct.defaultAgeGroupId);
        model.periodId = period.id;
        model.settings = struct.settings;
        model.privateSettings = struct.privateSettings ?? GroupPrivateSettings.create({});
        model.status = struct.status;
        model.type = struct.type;
        model.settings.period = period.getBaseStructure();

        if (!model.settings.hasCustomDates) {
            model.settings.endDate = period.endDate;

            // Note: start date is customizable, as long as it stays between period start and end
            if (
                model.settings.startDate < period.startDate ||
                model.settings.startDate > period.endDate
            ) {
                model.settings.startDate = period.startDate;
            }
        }

        if (model.settings.startDate > model.settings.endDate) {
            model.settings.startDate = model.settings.endDate;
        }

        model.settings.registeredMembers = 0;
        model.settings.reservedMembers = 0;

        if (struct.waitingList) {
            const existing = await this.getWaitingListToLink(struct.waitingList.id, model);
            model.waitingListId = existing.id;
        }

        await model.save();

        if (
            struct.type !== GroupType.EventRegistration &&
            !(await Context.auth.canAccessGroup(model, PermissionLevel.Full))
        ) {
            // Create a temporary permission role for this user
            const organizationPermissions =
                user.permissions?.organizationPermissions?.get(organizationId);
            if (!organizationPermissions) {
                throw new Error('Unexpected missing permissions');
            }
            const resourcePermissions = ResourcePermissions.create({
                resourceName: model.settings.getNameWithPeriod(),
                level: PermissionLevel.Full,
            });
            const patch = resourcePermissions.createInsertPatch(
                PermissionsResourceType.Groups,
                model.id,
                organizationPermissions,
            );
            user.permissions!.organizationPermissions.set(
                organizationId,
                organizationPermissions.patch(patch),
            );
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'Automatically granted author full permissions to resource',
            });
            await user.save();

            // Check if current user has permissions to this new group -> else fail with error
            if (!(await Context.auth.canAccessGroup(model, PermissionLevel.Full))) {
                throw new SimpleError({
                    code: 'missing_permissions',
                    message: 'You cannot restrict your own permissions',
                    human: $t('%FB'),
                });
            }
        }

        return model;
    }
}
