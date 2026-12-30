import {
    ArrayDecoder,
    AutoEncoder,
    DateDecoder,
    EnumDecoder,
    field,
    StringDecoder,
} from '@stamhoofd/common-encoding';
import { v4 as uuidv4 } from 'uuid';
import { Event } from './Event.js';
import { EventNotificationStatus } from './EventNotificationStatus.js';
import { compileToInMemoryFilter, reportFilterError } from './filters/InMemoryFilter.js';
import { eventNotificationsInMemoryFilterCompilers } from './filters/inMemoryFilterDefinitions.js';
import type { StamhoofdFilter } from '@stamhoofd/common-filters/StamhoofdFilter';
import type { ObjectWithRecords, PatchAnswers } from './members/ObjectWithRecords.js';
import type { RecordAnswer } from './members/records/RecordAnswer.js';
import { RecordAnswerMapDecoder } from './members/records/RecordAnswer.js';
import type { RecordSettings } from './members/records/RecordSettings.js';
import { BaseOrganization } from './Organization.js';
import { NamedObject } from './NamedObject.js';

export class EventNotification extends AutoEncoder implements ObjectWithRecords {
    @field({ decoder: StringDecoder, optional: true, defaultValue: () => uuidv4() })
    id: string;

    @field({ decoder: StringDecoder })
    typeId: string;

    @field({ decoder: StringDecoder, version: 365 })
    periodId: string = '';

    @field({ decoder: BaseOrganization })
    organization: BaseOrganization;

    @field({ decoder: new ArrayDecoder(Event) })
    events: Event[] = [];

    @field({ decoder: DateDecoder })
    startDate: Date = new Date();

    @field({ decoder: DateDecoder })
    endDate: Date = new Date();

    @field({ decoder: new EnumDecoder(EventNotificationStatus) })
    status = EventNotificationStatus.Draft;

    @field({ decoder: StringDecoder, nullable: true })
    feedbackText: string | null = null;

    @field({ decoder: RecordAnswerMapDecoder })
    recordAnswers: Map<string, RecordAnswer> = new Map();

    @field({ decoder: RecordAnswerMapDecoder, version: 368 })
    acceptedRecordAnswers: Map<string, RecordAnswer> = new Map();

    /**
     * User who submitted the notification
     */
    @field({ decoder: NamedObject, nullable: true })
    submittedBy: NamedObject | null = null;

    @field({ decoder: DateDecoder, nullable: true, version: 365 })
    submittedAt: Date | null = null;

    /**
     * User who created the notification
     */
    @field({ decoder: NamedObject, nullable: true })
    createdBy: NamedObject | null = null;

    @field({ decoder: DateDecoder })
    createdAt = new Date();

    @field({ decoder: DateDecoder })
    updatedAt = new Date();

    isRecordEnabled(record: RecordSettings): boolean {
        return true;
    }

    getRecordAnswers(): Map<string, RecordAnswer> {
        return this.recordAnswers;
    }

    patchRecordAnswers(patch: PatchAnswers): this {
        return (this as EventNotification).patch({
            recordAnswers: patch,
        }) as this;
    }

    doesMatchFilter(filter: StamhoofdFilter): boolean {
        try {
            const compiledFilter = compileToInMemoryFilter(
                filter,
                eventNotificationsInMemoryFilterCompilers,
            );
            return compiledFilter(this);
        } catch (e) {
            reportFilterError('shared.event_notification.filter', e);
        }
        return false;
    }
}
