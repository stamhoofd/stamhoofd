import { logs, SeverityNumber } from '@opentelemetry/api';
import { Event, Group, Registration } from '@stamhoofd/models';
import { Migration } from '@stamhoofd/node-database';
import { SQL, SQLCount, SQLScalar } from '@stamhoofd/node-sql';
import { AuditLogSource, GroupType, TranslatedString } from '@stamhoofd/structures';
import { AuditLogService } from '../services/AuditLogService.js';

const logger = logs.getLogger('@stamhoofd/backend');

/**
 * Duplicated events used to share the waiting list of the original event. Every time an event is saved,
 * its restrictions (age, required groups...) are copied to its waiting list, so a shared waiting list got the
 * restrictions of whichever event was saved last. This gives every event its own copy of the waiting list.
 *
 * Waiting lists with registrations are skipped: we cannot know for which event those members registered.
 * Deactivated registrations do not block the split; they stay on the waiting list of the event that keeps it.
 */
export async function splitSharedEventWaitingLists() {
    const rows = await SQL.select(SQL.column(Group.table, 'waitingListId'))
        .from(Group.table)
        .where('type', GroupType.EventRegistration)
        .where('deletedAt', null)
        .whereNot('waitingListId', null)
        .whereNot('eventId', null)
        .groupBy(SQL.column(Group.table, 'waitingListId'))
        .having(SQL.where(new SQLCount(), '>', new SQLScalar(1)))
        .fetch();

    const sharedWaitingListIds = rows.map((row) => row[Group.table]['waitingListId'] as string);
    if (sharedWaitingListIds.length === 0) {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'No shared event waiting lists found',
        });
        return;
    }

    const eventGroups = await Group.select()
        .where('type', GroupType.EventRegistration)
        .where('deletedAt', null)
        .where('waitingListId', sharedWaitingListIds)
        .whereNot('eventId', null)
        .fetch();

    const groupsByWaitingListId = new Map<string, Group[]>();
    for (const group of eventGroups) {
        const groups = groupsByWaitingListId.get(group.waitingListId!) ?? [];
        groups.push(group);
        groupsByWaitingListId.set(group.waitingListId!, groups);
    }

    for (const [waitingListId, groups] of groupsByWaitingListId) {
        const waitingList = await Group.getByID(waitingListId);
        if (!waitingList || waitingList.deletedAt) {
            continue;
        }

        const registrationCount = await Registration.select()
            .where('groupId', waitingList.id)
            .whereNot('registeredAt', null)
            .where('deactivatedAt', null)
            .count();

        if (registrationCount > 0) {
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: `Skipped waiting list with ${registrationCount} registrations and ${groups.length} events`,
            });
            continue;
        }

        const keeper = groups.find((g) => g.eventId === waitingList.eventId) ?? groups[0];
        let copies = 0;

        await AuditLogService.setContext({ source: AuditLogSource.System }, async () => {
            for (const group of groups) {
                const event = await Event.getByID(group.eventId!);
                if (!event) {
                    logger.emit({
                        severityNumber: SeverityNumber.INFO,
                        body: 'Skipped waiting list group: event not found',
                    });
                    continue;
                }

                if (group.id !== keeper.id) {
                    const copy = await copyWaitingList(waitingList, group, event);
                    group.waitingListId = copy.id;
                    await group.save();
                    copies++;
                }

                // Also restores the restrictions of the event that keeps the original waiting list
                await event.syncGroupRequirements(group);
            }
        });

        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: `Split waiting list: created ${copies} copies for ${groups.length} events`,
        });
    }
}

/**
 * Email templates linked to the waiting list are not copied: none of the shared waiting lists
 * had their own templates when this migration was written.
 */
async function copyWaitingList(waitingList: Group, group: Group, event: Event) {
    const copy = new Group();
    copy.type = GroupType.WaitingList;
    copy.organizationId = waitingList.organizationId;
    // A waiting list has to be in the same period as the group that uses it
    copy.periodId = group.periodId;
    copy.eventId = event.id;
    copy.status = waitingList.status;
    copy.privateSettings = waitingList.privateSettings.clone();
    copy.settings = waitingList.settings.clone();
    copy.settings.period = group.settings.period;
    copy.settings.name = new TranslatedString($t('%yh') + ' ' + event.name.toString());
    copy.settings.registeredMembers = 0;
    copy.settings.reservedMembers = 0;
    await copy.save();
    return copy;
}

export default new Migration(async () => {
    logger.emit({
        severityNumber: SeverityNumber.INFO,
        body: 'Start splitting shared event waiting lists.',
    });
    await splitSharedEventWaitingLists();
});
