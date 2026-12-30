import {
    AutoEncoder,
    BooleanDecoder,
    field,
    IntegerDecoder,
    StringDecoder,
} from '@stamhoofd/common-encoding';
import { EventLocation } from '../EventLocation.js';
import { CustomIcon } from '../files/CustomIcon.js';

/** What we fill in for a new event of a type. */
export class EventTypeDefaults extends AutoEncoder {
    @field({ decoder: BooleanDecoder })
    attendanceEnabled = false;

    @field({ decoder: BooleanDecoder })
    attendanceByMembers = true;

    /** 0 is until the start, null until the end */
    @field({ decoder: IntegerDecoder, nullable: true })
    attendanceDaysBefore: number | null = 0;

    @field({ decoder: BooleanDecoder })
    visible = true;

    @field({ decoder: EventLocation, nullable: true })
    location: EventLocation | null = null;
}

/** What an organization changed for an event type of the platform. */
export class PlatformEventTypeSettings extends AutoEncoder {
    /** Id of the platform event type */
    @field({ decoder: StringDecoder })
    id: string;

    /** Null follows the platform */
    @field({ decoder: CustomIcon, nullable: true })
    icon: CustomIcon | null = null;

    /** Hex color. Null follows the platform. */
    @field({ decoder: StringDecoder, nullable: true })
    color: string | null = null;

    @field({ decoder: EventTypeDefaults })
    defaults = EventTypeDefaults.create({});
}
