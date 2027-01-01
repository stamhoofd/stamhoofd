import { logs, SeverityNumber } from '@opentelemetry/api';
import type {
    AutoEncoderPatchType,
    Decoder,
    PatchableArrayAutoEncoder,
} from '@stamhoofd/common-encoding';
import { PatchableArrayDecoder, patchObject, StringDecoder } from '@stamhoofd/common-encoding';
import type { DecodedRequest, Request } from '@stamhoofd/node-endpoints';
import { Endpoint, Response } from '@stamhoofd/node-endpoints';
import { Database } from '@stamhoofd/node-database';
import type { User } from '@stamhoofd/models';
import { Attendance } from '@stamhoofd/models/models/Attendance.js';
import { Event, Group, Platform, RegistrationPeriod, Webshop } from '@stamhoofd/models';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import {
    AuditLogSource,
    Event as EventStruct,
    Group as GroupStruct,
    GroupType,
    NamedObject,
    OrganizationEventType,
    PlatformEventType,
    ResourcePermissions,
} from '@stamhoofd/structures';
import { validateAttendanceDaysBefore } from '../../../helpers/validateAttendanceDaysBefore.js';

import { isSimpleError, SimpleError } from '@stamhoofd/common-errors';
import { SQL, SQLWhereSign } from '@stamhoofd/node-sql';
import { Formatter } from '@stamhoofd/utility';
import { AuthenticatedStructures } from '../../../helpers/AuthenticatedStructures.js';
import { Context } from '../../../helpers/Context.js';
import { sanitizeTranslatedRichText } from '../../../helpers/RichTextSanitizer.js';
import { AuditLogService } from '../../../services/AuditLogService.js';
import { GroupService } from '../../../services/GroupService.js';
import { PatchOrganizationRegistrationPeriodsEndpoint } from '../../organization/dashboard/registration-periods/PatchOrganizationRegistrationPeriodsEndpoint.js';

const logger = logs.getLogger('@stamhoofd/backend');

type Params = Record<string, never>;
type Query = undefined;
type Body = PatchableArrayAutoEncoder<EventStruct>;
type ResponseBody = EventStruct[];

export class PatchEventsEndpoint extends Endpoint<Params, Query, Body, ResponseBody> {
    bodyDecoder = new PatchableArrayDecoder(
        EventStruct as Decoder<EventStruct>,
        EventStruct.patchType() as Decoder<AutoEncoderPatchType<EventStruct>>,
        StringDecoder,
    );

    protected doesMatch(request: Request): [true, Params] | [false] {
        if (request.method !== 'PATCH') {
            return [false];
        }

        const params = Endpoint.parseParameters(request.url, '/events', {});

        if (params) {
            return [true, params as Params];
        }
        return [false];
    }

    /**
     * The group of an event lives in the period of the start date of the event, so it can only exist
     * when such a period exists.
     */
    static async getEventGroupPeriodOrThrow(event: Event): Promise<RegistrationPeriod> {
        const period = await RegistrationPeriod.getByDate(event.startDate, event.organizationId);

        if (!period) {
            throw new SimpleError({
                code: 'invalid_period',
                message:
                    'No period found for this start date: ' + Formatter.dateIso(event.startDate),
                human: $t('%ZrY'),
                field: 'startDate',
            });
        }

        return period;
    }

    /**
     * Everyone who can edit an event gets full access to its group and the waiting list of that group,
     * so linking an existing group requires full access to both.
     */
    private async checkCanLinkExistingGroup(event: Event, group: Group) {
        if (!(await Context.auth.canAccessGroup(group, PermissionLevel.Full))) {
            throw Context.auth.error($t('%1N9'));
        }

        if (group.deletedAt) {
            throw new SimpleError({
                code: 'invalid_group',
                message: 'Group is deleted',
                human: $t('%1ag'),
            });
        }

        if (event.organizationId !== group.organizationId) {
            throw new SimpleError({
                code: 'invalid_group',
                message: 'Group has different organization id',
                human: $t('%aT0'),
            });
        }

        if (group.eventId !== null && group.eventId !== event.id) {
            throw new SimpleError({
                code: 'invalid_group',
                message: 'Group is already linked to another event',
                human: $t('%aSt'),
            });
        }

        // Older groups can be linked without having an eventId
        const otherEvent = await Event.select()
            .where('groupId', group.id)
            .whereNot('id', event.id)
            .first(false);

        if (otherEvent) {
            throw new SimpleError({
                code: 'invalid_group',
                message: 'Group is already linked to another event',
                human: $t('%aSt'),
            });
        }

        if (group.waitingListId) {
            const waitingList = await Group.getByID(group.waitingListId);
            if (
                waitingList &&
                !(await Context.auth.canAccessGroup(waitingList, PermissionLevel.Full))
            ) {
                throw Context.auth.error($t('%aKp'));
            }

            // The waiting list gets the restrictions of the event, which would also affect the other groups
            const otherGroup = await Group.select()
                .where('waitingListId', group.waitingListId)
                .whereNot('id', group.id)
                .where('deletedAt', null)
                .first(false);

            if (otherGroup) {
                throw new SimpleError({
                    code: 'shared_waiting_list',
                    message: 'The waiting list of this group is shared with other groups',
                    human: $t('%aJx'),
                });
            }
        }
    }

    private async isGroupOfEvent(group: Group, event: Event) {
        const owner = await GroupService.getEvent(group);
        return owner?.id === event.id;
    }

    /**
     * Loads the event and locks it until the end of the current transaction, so it can't be changed or deleted by
     * other requests in the meantime. Has to be the first query of the transaction: that way the next queries see
     * everything that was saved before we got the lock.
     */
    private async getLockedEvent(id: string): Promise<Event> {
        const [rows] = await Database.instance.select(
            `SELECT * FROM \`${Event.table}\` WHERE \`id\` = ? FOR UPDATE`,
            [id],
        );
        const event = Event.fromRow(rows[0]?.[Event.table]);

        if (!event) {
            throw new SimpleError({
                code: 'not_found',
                message: 'Event not found',
                human: $t('%DY'),
                statusCode: 404,
            });
        }
        return event;
    }

    /**
     * Only deletes the group if it belongs to this event. Otherwise the event only loses its link to the group.
     * Returns the group if it was deleted.
     */
    private async deleteEventGroup(event: Event): Promise<Group | null> {
        if (!event.groupId) {
            return null;
        }

        const group = await Group.getByID(event.groupId);

        if (group && !(await this.isGroupOfEvent(group, event))) {
            event.groupId = null;
            return null;
        }

        await PatchOrganizationRegistrationPeriodsEndpoint.deleteGroup(event.groupId);
        event.groupId = null;
        return group ?? null;
    }

    /**
     * Deleting an event also deletes all groups with its eventId from the database, including their registrations.
     * Unlink the groups that should be kept: all except the group of the event and the waiting list only that group uses.
     */
    private async unlinkOtherGroups(event: Event, eventGroup: Group | null) {
        const groups = await Group.select().where('eventId', event.id).fetch();

        for (const group of groups) {
            if (group.id === eventGroup?.id) {
                continue;
            }

            if (group.id === eventGroup?.waitingListId) {
                const otherGroup = await Group.select()
                    .where('waitingListId', group.id)
                    .whereNot('id', eventGroup.id)
                    .first(false);

                if (!otherGroup) {
                    continue;
                }
            }

            group.eventId = null;
            await group.save();
        }
    }

    async putEventGroup(event: Event, putGroup: GroupStruct) {
        const period = await PatchEventsEndpoint.getEventGroupPeriodOrThrow(event);

        let group = await Group.getByID(putGroup.id);

        if (group) {
            await this.checkCanLinkExistingGroup(event, group);
        }

        if (event.organizationId) {
            // Silently ignore organizationId if it is invalid
            putGroup.organizationId = event.organizationId;
        }

        // Access to the event itself or its type is checked before, but only gives access to registrations in a current period
        const isOwnEventInUse =
            event.organizationId !== null &&
            Context.auth.isPeriodInUse(
                period.id,
                await Context.auth.getOrganization(event.organizationId),
            );
        if (
            !isOwnEventInUse &&
            !(await Context.auth.hasSomeAccessInPeriod(period.id, putGroup.organizationId))
        ) {
            throw Context.auth.error($t('%1HQ'));
        }

        if (!group) {
            putGroup.type = GroupType.EventRegistration;

            group = await PatchOrganizationRegistrationPeriodsEndpoint.createGroup(
                putGroup,
                putGroup.organizationId,
                period,
                { allowedIds: [putGroup.id] },
            );
        } else {
            if (group.type !== GroupType.EventRegistration) {
                throw new SimpleError({
                    code: 'invalid_group',
                    message: 'Group is not of type EventRegistration',
                });
            }
        }

        return group;
    }

    async handle(request: DecodedRequest<Params, Query, Body>) {
        const organization = await Context.setOptionalOrganizationScope();
        const { user } = await Context.authenticate();

        if (organization) {
            if (!(await Context.auth.hasSomeAccess(organization.id))) {
                throw Context.auth.error();
            }
        } else {
            if (!Context.auth.hasSomePlatformAccess()) {
                throw Context.auth.error();
            }
        }

        const events: Event[] = [];

        for (const { put } of request.body.getPuts()) {
            const event = new Event();
            event.organizationId = put.organizationId;
            event.meta = put.meta;

            if (event.organizationId === null && event.meta.groups !== null) {
                event.meta.groups = null;
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Removed groups because organizationId is null for new event',
                });
            }

            if (event.meta.groups && event.meta.groups.length === 0) {
                throw new SimpleError({
                    code: 'invalid_field',
                    message: 'Empty groups',
                    human: $t('%DV'),
                });
            }

            if (event.meta.defaultAgeGroupIds && event.meta.defaultAgeGroupIds.length === 0) {
                throw new SimpleError({
                    code: 'invalid_field',
                    message: 'Empty default age groups',
                    human: $t('%DW'),
                });
            }

            if (event.meta.organizationTagIds && event.meta.organizationTagIds.length === 0) {
                throw new SimpleError({
                    code: 'invalid_field',
                    message: 'Empty organization tag ids',
                    human: $t('%DX'),
                });
            }

            // The access check needs the start date to determine the period of the event.
            // The id is set after the check, so a grant for a deleted event with the same id can't match.
            event.startDate = put.startDate;
            event.typeId = put.typeId;
            const eventOrganization = await Context.auth.checkEventAccess(event, { create: true });
            sanitizeTranslatedRichText(event.meta.description);
            event.id = put.id;
            event.name = put.name;
            event.endDate = put.endDate;

            event.meta.organizationCache = eventOrganization
                ? NamedObject.create({ id: eventOrganization.id, name: eventOrganization.name })
                : null;

            PatchEventsEndpoint.validateOrCorrectEventMeta(event);

            await PatchEventsEndpoint.checkEventLimits(event);

            if (put.group) {
                const putGroup = put.group;
                await Database.instance.beginTransaction(async () => {
                    await this.saveEventAndLinkExistingGroup(event, putGroup);
                });
            } else {
                await event.save();
            }
            await this.grantAccessToAuthor(event, user);

            // Creating an event can only add a future event, so it can only flip
            // hasFutureEvents from false to true. Only recompute when it is still false.
            // Best effort only
            if (eventOrganization && !eventOrganization.hasFutureEvents) {
                await eventOrganization.updateFutureEvents();
                await eventOrganization.save();
            }

            events.push(event);
        }

        for (const patch of request.body.getPatches()) {
            const event = await Database.instance.beginTransaction(
                async () => await this.patchEvent(patch),
            );
            // An event of an earlier period would give access to who registered back then
            if (
                (patch.typeId || patch.organizationId) &&
                (event.startDate > new Date() || (await Context.auth.isEventPeriodInUse(event)))
            ) {
                await this.grantAccessToAuthor(event, user);
            }
            events.push(event);
        }

        for (const id of request.body.getDeletes()) {
            await Database.instance.beginTransaction(async () => {
                await this.deleteEvent(id);
            });
        }

        if (request.body.getDeletes().length && organization && organization.hasFutureEvents) {
            // Best effort only
            await organization.updateFutureEvents();
            await organization.save();
        }

        const structures = await AuthenticatedStructures.events(events);
        return new Response(structures);
    }

    /**
     * Run this in a transaction: the event and its group are changed together, or not at all.
     */
    private async patchEvent(patch: AutoEncoderPatchType<EventStruct>): Promise<Event> {
        const event = await this.getLockedEvent(patch.id);

        await Context.auth.checkEventAccess(event);

        if (patch.meta?.organizationCache) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Cannot patch organizationCache',
                human: $t('%DZ'),
                field: 'meta.organizationCache',
            });
        }

        event.meta = patchObject(event.meta, patch.meta);
        if (patch.meta?.description !== undefined) {
            sanitizeTranslatedRichText(event.meta.description);
        }

        const changesOrganization =
            patch.organizationId !== undefined && patch.organizationId !== event.organizationId;
        if (patch.organizationId !== undefined) {
            event.organizationId = patch.organizationId;
        }
        if (
            changesOrganization &&
            (await Attendance.select().where('eventId', event.id).first(false))
        ) {
            // The other organization would see the names, answers and reasons of members it has no access to
            throw new SimpleError({
                code: 'has_attendance',
                message: 'Can not change the organization of an event with attendance',
                human: $t(
                    'Je kan de organisator niet meer aanpassen, want er zijn al antwoorden of aanwezigheden van leden bewaard.',
                ),
                field: 'organizationId',
            });
        }

        PatchEventsEndpoint.validateOrCorrectEventMeta(event);

        // The type decides which rules apply, so another type needs the same access as adding an event of that type. The
        // same for another organization.
        const changesType = !!patch.typeId && patch.typeId !== event.typeId;
        if (patch.typeId) {
            event.typeId = patch.typeId;
        }
        const eventOrganization = await Context.auth.checkEventAccess(event, {
            create: changesType || changesOrganization,
        });
        if (eventOrganization) {
            event.meta.organizationCache = NamedObject.create({
                id: eventOrganization.id,
                name: eventOrganization.name,
            });
        } else {
            event.meta.organizationCache = null;
        }

        event.name = patchObject(event.name, patch.name);
        event.startDate = patch.startDate ?? event.startDate;
        event.endDate = patch.endDate ?? event.endDate;

        await PatchEventsEndpoint.checkEventLimits(event);

        if (patch.webshopId !== undefined) {
            if (patch.webshopId === null) {
                event.webshopId = null;
            } else {
                const webshop = await Webshop.getByID(patch.webshopId);
                if (
                    !webshop ||
                    (event.organizationId && webshop.organizationId !== event.organizationId)
                ) {
                    throw new SimpleError({
                        code: 'not_found',
                        message: 'Webshop not found',
                        human: $t('%DY'),
                        field: 'webshopId',
                    });
                }
                if (!(await Context.auth.canAccessWebshop(webshop, PermissionLevel.Read))) {
                    throw Context.auth.error($t('%185'));
                }
                event.webshopId = webshop.id;
            }
        }

        let group: Group | null = null;

        if (patch.group !== undefined) {
            if (patch.group === null) {
                // delete
                await this.deleteEventGroup(event);
            } else if (patch.group.isPatch()) {
                if (!event.groupId) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        field: 'group',
                        message: 'Cannot patch group before it is created',
                    });
                }
                patch.group.id = event.groupId;
                patch.group.type = GroupType.EventRegistration;

                const period = await PatchEventsEndpoint.getEventGroupPeriodOrThrow(event);
                group = await PatchOrganizationRegistrationPeriodsEndpoint.patchGroup(
                    patch.group,
                    period,
                    { isPatchingEvent: true },
                );
            } else {
                const existingGroup = await Group.getByID(patch.group.id);

                // Don't compare with the id in the request: the database also finds it in another letter case
                if (existingGroup && existingGroup.id === event.groupId) {
                    // ignore: bad practice: puts are not allowed like this
                    // risk of deleting data
                } else {
                    group = await this.putEventGroup(event, patch.group);
                    await this.deleteEventGroup(event);
                    event.groupId = group.id;
                }
            }
        } else {
            const currentGroup = event.groupId ? await Group.getByID(event.groupId) : null;

            if (
                (patch.startDate || patch.endDate) &&
                currentGroup &&
                (await this.isGroupOfEvent(currentGroup, event))
            ) {
                // Correct period id if needed
                const period = await PatchEventsEndpoint.getEventGroupPeriodOrThrow(event);

                await AuditLogService.setContext({ source: AuditLogSource.System }, async () => {
                    group = await PatchOrganizationRegistrationPeriodsEndpoint.patchGroup(
                        GroupStruct.patch({
                            id: currentGroup.id,
                            periodId: period.id,
                        }),
                        period,
                        { isPatchingEvent: true },
                    );
                });
            }
        }

        if (group || patch.organizationId !== undefined) {
            if (event.organizationId === null) {
                // No validation required
            } else {
                // Validate organizationId of group
                if (event.groupId) {
                    group = group ?? (await Group.getByID(event.groupId)) ?? null;

                    if (group && group.organizationId !== event.organizationId) {
                        throw new SimpleError({
                            code: 'invalid_group',
                            message: 'Group is not of the same organization',
                            human: $t('%15c'),
                        });
                    }
                }
            }
        }

        await event.save();

        if (event.groupId) {
            const group = await Group.getByID(event.groupId);
            if (group && !(await this.isGroupOfEvent(group, event))) {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Skipped updating the group of an event because it belongs to another event',
                });
            } else if (group) {
                await AuditLogService.setContext({ source: AuditLogSource.System }, async () => {
                    await event.syncGroupRequirements(group);
                });
            }
        }

        return event;
    }

    /**
     * Run this in a transaction: groups that are linked to the event in the meantime would be deleted with it.
     */
    private async deleteEvent(id: string) {
        const event = await this.getLockedEvent(id);

        await Context.auth.checkEventAccess(event);

        const deletedGroup = await this.deleteEventGroup(event);
        await AuditLogService.setContext({ source: AuditLogSource.System }, async () => {
            await this.unlinkOtherGroups(event, deletedGroup);
        });

        await event.delete();
    }

    static validateOrCorrectEventMeta(event: Event) {
        if (event.organizationId === null && event.meta.groups !== null) {
            event.meta.groups = null;
            logger.emit({
                severityNumber: SeverityNumber.WARN,
                body: 'Removed groups because organizationId is null for event',
            });
        }

        if (event.meta.groups && event.meta.groups.length === 0) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Empty groups',
                human: $t('%DV'),
            });
        }

        if (event.meta.defaultAgeGroupIds && event.meta.defaultAgeGroupIds.length === 0) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Empty default age groups',
                human: $t('%DW'),
            });
        }

        if (event.meta.organizationTagIds && event.meta.organizationTagIds.length === 0) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Empty organization tag ids',
                human: $t('%DX'),
            });
        }

        validateAttendanceDaysBefore(event.meta.attendanceDaysBefore, 'meta.attendanceDaysBefore');
    }

    /**
     * The right to create events of a type doesn't include editing them. Without this, the author could not edit the
     * event they just added, or gave another type.
     */
    private async grantAccessToAuthor(event: Event, user: User) {
        // Signed in as someone else: the user is not who lacks the access
        if (
            !event.organizationId ||
            Context.isImpersonating ||
            (await Context.auth.canAccessEvent(event))
        ) {
            return;
        }
        const permissions = user.permissions?.organizationPermissions.get(event.organizationId);
        if (!permissions) {
            // Access via the platform
            return;
        }
        const patch = ResourcePermissions.create({
            resourceName: event.name.toString(),
            level: PermissionLevel.Full,
        }).createInsertPatch(PermissionsResourceType.Events, event.id, permissions);
        user.permissions!.organizationPermissions.set(
            event.organizationId,
            permissions.patch(patch),
        );
        await user.save();
    }

    static async getEventType(
        typeId: string,
        organizationId: string | null,
    ): Promise<OrganizationEventType | PlatformEventType> {
        let type: OrganizationEventType | PlatformEventType | undefined = undefined;

        if (STAMHOOFD.userMode === 'platform') {
            const platform = await Platform.getSharedStruct();
            type = platform.config.eventTypes.find((t) => t.id === typeId);
        } else if (!organizationId && typeId === OrganizationEventType.DEFAULT_ID) {
            type = OrganizationEventType.createDefault();
        }

        if (!type && organizationId) {
            const organization = await Context.auth.getOrganization(organizationId);
            type = organization.meta.eventTypes.find((t) => t.id === typeId);
        }

        if (!type) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Invalid typeId',
                human: $t('%Da'),
                field: 'typeId',
            });
        }
        return type;
    }

    static async checkEventLimits(event: Event) {
        const changedFields = event.existsInDatabase
            ? event.getChangedDatabaseProperties().fields
            : null;
        const keepsType =
            changedFields !== null &&
            !('typeId' in changedFields) &&
            !('organizationId' in changedFields);
        // An event keeps its type when that type is deleted afterwards
        const type = await this.getEventType(event.typeId, event.organizationId).catch(
            (error: unknown) => {
                if (keepsType && isSimpleError(error)) {
                    return null;
                }
                throw error;
            },
        );

        if (!event.name.hasMinimumLength(2)) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Name is too short',
                human:
                    event.name.languages.length > 1
                        ? $t('Vul de naam van je activiteit in elke taal in, met minstens 2 tekens')
                        : $t('%Db'),
                field: 'name',
            });
        }

        if (event.endDate < event.startDate) {
            throw new SimpleError({
                code: 'invalid_dates',
                message: 'End date is before start date',
                human: $t('%Dc'),
                field: 'endDate',
            });
        }

        if (type instanceof PlatformEventType) {
            if (type.isLocationRequired) {
                const address = event.meta.location?.address;

                if (!address) {
                    throw new SimpleError({
                        code: 'invalid_field',
                        message: 'Empty number',
                        human: $t('%vQ'),
                        field: 'event_required',
                    });
                }

                address.throwIfIncomplete();
            }

            if (type.maximumDays !== null || type.minimumDays !== null) {
                const start = Formatter.luxon(event.startDate).startOf('day');
                const end = Formatter.luxon(event.endDate).startOf('day');

                const days = end.diff(start, 'days').days + 1;

                logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Detected days' });

                if (type.minimumDays !== null && days < type.minimumDays) {
                    throw new SimpleError({
                        code: 'minimum_days',
                        message:
                            'An event with this type has a minimum of ' +
                            type.minimumDays +
                            ' days',
                        human: $t('%14D', {
                            name: type.name,
                            days: Formatter.pluralText(type.minimumDays, $t('%1N7'), $t('%1N6')),
                        }),
                        field: 'startDate',
                    });
                }

                if (type.maximumDays !== null && days > type.maximumDays) {
                    throw new SimpleError({
                        code: 'maximum_days',
                        message:
                            'An event with this type has a maximum of ' +
                            type.maximumDays +
                            ' days',
                        human: $t('%14E', {
                            name: type.name,
                            days: Formatter.pluralText(type.maximumDays, $t('%1N7'), $t('%1N6')),
                        }),
                        field: 'startDate',
                    });
                }
            }

            if (
                type.maximum &&
                (!event.existsInDatabase || 'typeId' in event.getChangedDatabaseProperties().fields)
            ) {
                const currentPeriod = await RegistrationPeriod.getByDate(
                    event.startDate,
                    event.organizationId,
                );

                if (currentPeriod) {
                    const count = await SQL.select()
                        .from(SQL.table(Event.table))
                        .where(SQL.column('organizationId'), event.organizationId)
                        .where(SQL.column('typeId'), event.typeId)
                        .where(SQL.column('id'), SQLWhereSign.NotEqual, event.id)
                        .where(
                            SQL.column('startDate'),
                            SQLWhereSign.GreaterEqual,
                            currentPeriod.startDate,
                        )
                        .where(SQL.column('endDate'), SQLWhereSign.LessEqual, currentPeriod.endDate)
                        .count();

                    if (count >= type.maximum) {
                        throw new SimpleError({
                            code: 'type_maximum_reached',
                            message: 'Maximum number of events with this type reached',
                            human:
                                $t('%Dd') + ' ' + type.name + ' ' + $t('%De') + type.maximum + ')',
                            field: 'typeId',
                        });
                    }
                } else {
                    throw new SimpleError({
                        code: 'invalid_period',
                        message: 'No period found for this start date',
                        human: $t('%Df'),
                        field: 'startDate',
                    });
                }
            }
        }
    }

    /**
     * Run this in a transaction: when linking the group fails, the event and the group should not be changed.
     */
    private async saveEventAndLinkExistingGroup(
        event: Event,
        putGroup: GroupStruct,
    ): Promise<void> {
        const existingGroup = await Group.getByID(putGroup.id);

        if (!existingGroup) {
            throw new SimpleError({
                code: 'group_not_found',
                message: `Group with id ${putGroup.id} does not exist`,
            });
        }

        await this.checkCanLinkExistingGroup(event, existingGroup);

        if (existingGroup.type !== GroupType.EventRegistration) {
            if (existingGroup.type !== GroupType.Membership) {
                throw new SimpleError({
                    code: 'invalid_group',
                    message: 'Can only link a group of type EventRegistration or Membership',
                });
            }
            existingGroup.type = GroupType.EventRegistration;
        }

        existingGroup.eventId = event.id;

        // update group categories
        const period = await RegistrationPeriod.getByID(existingGroup.periodId);
        if (!period) {
            throw new SimpleError({
                code: 'not_found',
                message: 'No period found for group',
            });
        }

        const organizationPeriod =
            await PatchOrganizationRegistrationPeriodsEndpoint.getOrganizationPeriodOrThrow(
                existingGroup.organizationId,
                period,
            );

        event.groupId = existingGroup.id;
        await event.save();

        await AuditLogService.setContext({ source: AuditLogSource.System }, async () => {
            await event.syncGroupRequirements(existingGroup);
        });

        const allGroups = await Group.getAll(
            organizationPeriod.organizationId,
            organizationPeriod.periodId,
        );
        await organizationPeriod.cleanCategories(allGroups);
    }
}
