import { column } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';
import {
    EventMeta,
    Event as EventStruct,
    GroupType,
    TranslatedString,
    TranslatedStringDecoder,
} from '@stamhoofd/structures';
import { v4 as uuidv4 } from 'uuid';
import { Group } from './Group.js';

function getSearchIndex(name: TranslatedString): string {
    // Sorted, because MySQL returns the languages in another order than they were saved in
    return [...new Set(name.values)].sort().join('\n');
}

export class Event extends QueryableModel {
    static table = 'events';

    @column({
        primary: true,
        type: 'string',
        beforeSave(value) {
            return value ?? uuidv4();
        },
    })
    id!: string;

    @column({ type: 'json', decoder: TranslatedStringDecoder })
    name: TranslatedString = new TranslatedString();

    /**
     * Only for searching: the name in every language, each on its own line so a search never matches across two
     * languages. Filled in on every save.
     */
    @column({
        type: 'string',
        beforeSave(this: Event, value: string) {
            // Not loaded, so there is nothing to derive the text from
            return this.name ? getSearchIndex(this.name) : value;
        },
    })
    readonly searchIndex: string = '';

    @column({ type: 'string' })
    typeId: string;

    @column({ type: 'string', nullable: true })
    organizationId: string | null = null;

    @column({ type: 'string', nullable: true })
    groupId: string | null = null;

    @column({ type: 'string', nullable: true })
    webshopId: string | null = null;

    @column({ type: 'datetime' })
    startDate: Date;

    @column({ type: 'datetime' })
    endDate: Date;

    @column({ type: 'json', decoder: EventMeta })
    meta = EventMeta.create({});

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

    /**
     * @deprecated
     */
    getStructure(group?: Group | null) {
        return EventStruct.create({
            ...this,
            group: group ? group.getStructure() : null,
        });
    }

    get slug() {
        return this.getStructure().slug;
    }

    /**
     * @deprecated
     */
    getPrivateStructure(group?: Group | null) {
        return EventStruct.create({
            ...this,
            group: group ? group.getPrivateStructure() : null,
        });
    }

    async syncGroupRequirements(group: Group | null) {
        if (!group) {
            return;
        }

        group.settings.requireDefaultAgeGroupIds = this.meta.defaultAgeGroupIds ?? [];
        group.settings.requireGroupIds = this.meta.groups?.map((g) => g.id) ?? [];
        group.settings.startDate = this.startDate;
        group.settings.endDate = this.endDate;
        group.settings.minAge = this.meta.minAge ?? null;
        group.settings.maxAge = this.meta.maxAge ?? null;
        group.eventId = this.id;

        if (group.type === GroupType.EventRegistration) {
            // Don't change the name of the waiting list
            group.settings.name = this.name;
            group.settings.eventId = this.id;
        }

        if (this.organizationId) {
            // This is a not-national event, so require the organization (unless non-members are allowed)
            group.settings.requireOrganizationIds = this.meta.allowNonMembers
                ? []
                : [this.organizationId];
            group.settings.requireOrganizationTags = [];
            group.settings.requirePlatformMembershipOn = null;
        } else {
            // Everyone can register
            group.settings.requireOrganizationIds = [];

            if (this.meta.allowNonMembers) {
                group.settings.requireOrganizationTags = [];
                group.settings.requirePlatformMembershipOn = null;
            } else {
                group.settings.requireOrganizationTags = this.meta.organizationTagIds ?? [];
                // But they need a valid platform membership
                group.settings.requirePlatformMembershipOn = this.endDate;
            }
        }
        await group.save();

        if (group.waitingListId) {
            const waitingList = await Group.getByID(group.waitingListId);
            if (waitingList) {
                if (group.settings.allowRegistrationsByOrganization) {
                    waitingList.settings.allowRegistrationsByOrganization = true;
                } else {
                    waitingList.settings.allowRegistrationsByOrganization = false;
                }
                await this.syncGroupRequirements(waitingList);
            }
        }
    }
}
