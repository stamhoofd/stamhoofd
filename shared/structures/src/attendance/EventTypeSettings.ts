import { AutoEncoder, BooleanDecoder, field, StringDecoder } from '@stamhoofd/common-encoding';
import { EventLocation } from '../EventLocation.js';

/** What we fill in for a new event of a type. */
export class EventTypeDefaults extends AutoEncoder {
    @field({ decoder: BooleanDecoder })
    attendanceEnabled = false;

    @field({ decoder: BooleanDecoder })
    attendanceByMembers = true;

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

    /** Name of an icon in our icon set. Null follows the platform. */
    @field({ decoder: StringDecoder, nullable: true })
    icon: string | null = null;

    /** Hex color. Null follows the platform. */
    @field({ decoder: StringDecoder, nullable: true })
    color: string | null = null;

    @field({ decoder: EventTypeDefaults })
    defaults = EventTypeDefaults.create({});
}
