import { logs, SeverityNumber } from '@opentelemetry/api';
import { column } from '@stamhoofd/node-database';
import type { GroupCategory, OrganizationRegistrationPeriodSettings } from '@stamhoofd/structures';
import {
    GroupPrivateSettings,
    GroupSettings,
    GroupStatus,
    Group as GroupStruct,
    GroupType,
    StockReservation,
} from '@stamhoofd/structures';
import { v4 as uuidv4 } from 'uuid';

import { ArrayDecoder } from '@stamhoofd/common-encoding';
import { QueueHandler } from '@stamhoofd/queues';
import { QueryableModel } from '@stamhoofd/node-sql';

const logger = logs.getLogger('@stamhoofd/models');

export interface GroupRegistrationPeriod {
    id: string;
    periodId: string;
    settings: OrganizationRegistrationPeriodSettings;
}

export class Group extends QueryableModel {
    static table = 'groups';
    // static cache = new ModelCache<Group>();

    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    @column({ type: 'string' })
    type = GroupType.Membership;

    /**
     * For registrations, waiting lists and future other group types connected to an event.
     */
    @column({ type: 'string', nullable: true })
    eventId: string | null = null;

    @column({ type: 'json', decoder: GroupSettings })
    settings: GroupSettings;

    @column({
        type: 'json',
        decoder: GroupPrivateSettings,
    })
    privateSettings = GroupPrivateSettings.create({});

    @column({ type: 'string' })
    organizationId: string;

    @column({ type: 'string', nullable: true })
    waitingListId: string | null = null;

    @column({ type: 'string' })
    periodId: string;

    @column({ type: 'string', nullable: true })
    defaultAgeGroupId: string | null = null;

    /**
     * Every time a new registration period starts, this number increases. This is used to mark all older registrations as 'out of date' automatically
     */
    @column({ type: 'integer' })
    cycle = 0;

    @column({
        type: 'datetime',
        beforeSave(old?: any) {
            if (old !== undefined) {
                return old;
            }
            const date = new Date();
            date.setMilliseconds(0);
            return date;
        },
    })
    createdAt: Date;

    @column({
        type: 'datetime',
        beforeSave() {
            const date = new Date();
            date.setMilliseconds(0);
            return date;
        },
        skipUpdate: true,
    })
    updatedAt: Date;

    @column({
        type: 'datetime',
        nullable: true,
    })
    deletedAt: Date | null = null;

    @column({ type: 'string' })
    status = GroupStatus.Open;

    /**
     * Editing this field is only allowed when running inside the QueueHandler
     */
    @column({ type: 'json', decoder: new ArrayDecoder(StockReservation) })
    stockReservations: StockReservation[] = [];

    /**
     * No registrations and waiting list registrations are possible if closed
     */
    get closed() {
        if (this.status !== GroupStatus.Open) {
            return true;
        }

        if (this.settings.notYetOpen) {
            // Start date or pre registration date are in the future
            return true;
        }

        const now = new Date();
        if (this.settings.registrationEndDate && this.settings.registrationEndDate < now) {
            return true;
        }

        return false;
    }

    static async getAll(
        organizationId: string,
        periodId: string | null,
        active = true,
        types: GroupType[] = [GroupType.Membership],
    ): Promise<Group[]> {
        const query = Group.select().where('organizationId', organizationId);

        if (active) {
            query.andWhere('deletedAt', null);
        }

        if (periodId) {
            query.andWhere('periodId', periodId);
        }

        query.andWhere('type', types);

        return await query.fetch();
    }

    /**
     * Returns all parent and grandparents of this group
     */
    getParentCategories(all: GroupCategory[], recursive = true): GroupCategory[] {
        const map = new Map<string, GroupCategory>();

        const parents = all.filter((g) => g.groupIds.includes(this.id));
        for (const parent of parents) {
            map.set(parent.id, parent);

            if (recursive) {
                const hisParents = parent.getParentCategories(all);
                for (const pp of hisParents) {
                    map.set(pp.id, pp);
                }
            }
        }

        return [...map.values()];
    }

    /**
     * @deprecated
     */
    getStructure() {
        return GroupStruct.create({ ...this, privateSettings: null });
    }

    /**
     * @deprecated
     */
    getPrivateStructure() {
        return GroupStruct.create(this);
    }

    static async deleteUnreachable(
        _organizationId: string,
        period: GroupRegistrationPeriod,
        allGroups: Group[],
    ) {
        const reachable = new Map<string, boolean>();

        const visited = new Map<string, boolean>();
        const queue = [period.settings.rootCategoryId];
        visited.set(period.settings.rootCategoryId, true);

        while (queue.length > 0) {
            const id = queue.shift();
            if (!id) {
                break;
            }

            const category = period.settings.categories.find((c) => c.id === id);
            if (!category) {
                continue;
            }

            for (const i of category.categoryIds) {
                if (!visited.get(i)) {
                    queue.push(i);
                    visited.set(i, true);
                }
            }

            for (const g of category.groupIds) {
                reachable.set(g, true);
            }
        }

        for (const group of allGroups) {
            if (group.periodId !== period.periodId) {
                continue;
            }

            if (group.type !== GroupType.Membership) {
                continue;
            }

            if (!reachable.get(group.id) && group.deletedAt === null) {
                logger.emit({
                    severityNumber: SeverityNumber.INFO,
                    body: 'Deleting unreachable group from organization org period',
                });
                group.deletedAt = new Date();
                await group.save();
            }
        }
    }

    /**
     * Frees and adds stock reservations in a single update, so a checkout that reads the group in
     * between never sees too much remaining stock.
     */
    static async updateStockReservations(
        groupId: string,
        { free, add }: { free: StockReservation[]; add: StockReservation[] },
    ) {
        await QueueHandler.schedule({
            queue: 'group-stock-update',
            id: groupId,
            handler: async () => {
                const updatedGroup = await Group.getByID(groupId);
                if (!updatedGroup) {
                    throw new Error('Expected group');
                }

                updatedGroup.stockReservations = StockReservation.added(
                    StockReservation.removed(updatedGroup.stockReservations, free),
                    add,
                );
                await updatedGroup.save();
            },
        });
    }

    static async freeStockReservations(groupId: string, reservations: StockReservation[]) {
        return await this.updateStockReservations(groupId, { free: reservations, add: [] });
    }
}
