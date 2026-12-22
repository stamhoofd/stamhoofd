import { Database } from '@stamhoofd/node-database';
import { Event, Group, Registration } from '@stamhoofd/models';
import { QueueHandler } from '@stamhoofd/queues';

async function getRegistrationCount(where: string, params: (string | Date)[]) {
    const query = `select count(*) as c from \`${Registration.table}\` where ${where}`;

    const [results] = await Database.select(query, params);
    const count = results[0]['']['c'];
    if (Number.isInteger(count)) {
        return count as number;
    }
    return null;
}

/**
 * Occupancy updates per group that are scheduled but did not start yet
 */
const waitingOccupancyUpdates = new Map<string, Promise<Group | undefined>>();

export const GroupService = {
    /**
     * The event that a group belongs to, even if multiple events point to the group. Only this event
     * gives access to the group, and can change or delete it.
     */
    async getEvent(group: Group): Promise<Event | null> {
        const query = Event.select().where('groupId', group.id);

        if (group.eventId) {
            query.where('id', group.eventId);
        }

        // Older groups can have no eventId: they belong to the event that was created first
        return await query.orderBy('createdAt', 'ASC').orderBy('id', 'ASC').first(false);
    },

    /**
     * Refreshes cached occupancy on the supplied instance without reloading or saving it.
     */
    async refreshOccupancy(group: Group) {
        group.settings.registeredMembers = await getRegistrationCount(
            'groupId = ? and registeredAt is not null AND deactivatedAt is null',
            [group.id],
        );

        group.settings.reservedMembers = await getRegistrationCount(
            'groupId = ? and registeredAt is null AND (canRegister = 1 OR reservedUntil >= ?)',
            [group.id, new Date()],
        );
    },

    /**
     * Loads a group and persists its refreshed occupancy, if it exists.
     * Calls for the same group run one at a time, so they never save an older count over a newer one.
     * A call while an update is already waiting shares that update: it starts later, so it counts
     * this change too. This keeps the number of updates low when many registrations change at once.
     */
    async updateOccupancy(groupId: string) {
        const waiting = waitingOccupancyUpdates.get(groupId);
        if (waiting) {
            return await waiting;
        }

        let resolve!: (group: Group | undefined) => void;
        let reject!: (error: unknown) => void;
        const update = new Promise<Group | undefined>((res, rej) => {
            resolve = res;
            reject = rej;
        });
        // Set before scheduling: the queue can run the job right away, and the job removes it again
        waitingOccupancyUpdates.set(groupId, update);

        QueueHandler.schedule({
            queue: 'group-occupancy',
            id: groupId,
            handler: async () => {
                // Changes from now on are not counted anymore, so they need a new update
                waitingOccupancyUpdates.delete(groupId);

                const group = await Group.getByID(groupId);
                if (group) {
                    await GroupService.refreshOccupancy(group);
                    await group.save();
                }
                return group;
            },
        }).then(resolve, (error: unknown) => {
            // A job that was canceled before it started would otherwise stay in the map
            if (waitingOccupancyUpdates.get(groupId) === update) {
                waitingOccupancyUpdates.delete(groupId);
            }
            reject(error);
        });

        return await update;
    },
};
