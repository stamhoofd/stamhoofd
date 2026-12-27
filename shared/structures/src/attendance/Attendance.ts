import {
    ArrayDecoder,
    AutoEncoder,
    BooleanDecoder,
    DateDecoder,
    EnumDecoder,
    field,
    StringDecoder,
} from '@stamhoofd/common-encoding';
import { Image } from '../files/Image.js';

/** What a member, or an administrator in their name, said before the event. */
export enum AttendanceAnswer {
    Present = 'Present',
    Maybe = 'Maybe',
    Absent = 'Absent',
}

/** What an administrator recorded: who was really there. */
export enum AttendanceResult {
    Present = 'Present',
    Absent = 'Absent',
    Excused = 'Excused',
}

/**
 * As soon as one member is recorded as present, everyone who was not marked is absent. The answer of before the event
 * then only tells who was excused.
 */
export function getAttendanceResult({
    answer,
    result,
}: {
    answer: AttendanceAnswer | null;
    result: AttendanceResult | null;
}): AttendanceResult {
    if (result) {
        return result;
    }
    return answer === AttendanceAnswer.Absent ? AttendanceResult.Excused : AttendanceResult.Absent;
}

/** One member in the attendance list of an event, for administrators. */
export class EventAttendance extends AutoEncoder {
    /** Id of the member */
    @field({ decoder: StringDecoder })
    id: string;

    @field({ decoder: StringDecoder })
    firstName = '';

    @field({ decoder: StringDecoder })
    lastName = '';

    @field({ decoder: Image, nullable: true })
    picture: Image | null = null;

    /** Names of the groups that make this event meant for the member */
    @field({ decoder: new ArrayDecoder(StringDecoder) })
    groups: string[] = [];

    @field({ decoder: new EnumDecoder(AttendanceAnswer), nullable: true })
    answer: AttendanceAnswer | null = null;

    @field({ decoder: new EnumDecoder(AttendanceResult), nullable: true })
    result: AttendanceResult | null = null;

    @field({ decoder: StringDecoder, nullable: true })
    reason: string | null = null;

    get name() {
        return (this.firstName + ' ' + this.lastName).trim();
    }
}

/** What administrators see of the attendance of an event. */
export class EventAttendanceList extends AutoEncoder {
    @field({ decoder: new ArrayDecoder(EventAttendance) })
    attendances: EventAttendance[] = [];

    /**
     * At least one member is recorded as present. That can be a member of a group the administrator has no access to, who
     * is not in the list.
     */
    @field({ decoder: BooleanDecoder })
    isTaken = false;
}

/** Changes the attendance of one member. Undefined fields keep their value. */
export class AttendanceChange extends AutoEncoder {
    @field({ decoder: StringDecoder })
    memberId: string;

    @field({ decoder: new EnumDecoder(AttendanceAnswer), nullable: true, optional: true })
    answer?: AttendanceAnswer | null;

    @field({ decoder: new EnumDecoder(AttendanceResult), nullable: true, optional: true })
    result?: AttendanceResult | null;

    @field({ decoder: StringDecoder, nullable: true, optional: true })
    reason?: string | null;
}

/** An answer of a member in the member portal. */
export class AttendanceAnswerRequest extends AutoEncoder {
    @field({ decoder: StringDecoder })
    memberId: string;

    @field({ decoder: new EnumDecoder(AttendanceAnswer) })
    answer: AttendanceAnswer;

    @field({ decoder: StringDecoder, nullable: true })
    reason: string | null = null;
}

/** Someone else who answered, as other members see them. Never contains a reason or a member id. */
export class EventAttendee extends AutoEncoder {
    @field({ decoder: StringDecoder })
    name: string;

    @field({ decoder: Image, nullable: true })
    picture: Image | null = null;

    @field({ decoder: new ArrayDecoder(StringDecoder) })
    groups: string[] = [];

    @field({ decoder: new EnumDecoder(AttendanceAnswer) })
    answer: AttendanceAnswer;
}

/** A member of the current user who can answer. */
export class OwnAttendance extends AutoEncoder {
    @field({ decoder: StringDecoder })
    eventId: string;

    @field({ decoder: StringDecoder })
    memberId: string;

    @field({ decoder: StringDecoder })
    firstName = '';

    @field({ decoder: StringDecoder })
    lastName = '';

    @field({ decoder: Image, nullable: true })
    picture: Image | null = null;

    @field({ decoder: new EnumDecoder(AttendanceAnswer), nullable: true })
    answer: AttendanceAnswer | null = null;

    @field({ decoder: StringDecoder, nullable: true })
    reason: string | null = null;

    /** The only member of the account, and an adult: then we can say “you” instead of their name */
    @field({ decoder: BooleanDecoder })
    isSelf = false;

    /** The event has registrations, and this member is not registered yet */
    @field({ decoder: BooleanDecoder })
    needsRegistration = false;
}

export enum AttendeesVisibility {
    Visible = 'Visible',
    /** The organization does not show members who is coming */
    Hidden = 'Hidden',
    /** The organization still has to confirm the members of this user */
    NotTrusted = 'NotTrusted',
}

/** What members see of the attendance of an event. */
export class MemberEventAttendance extends AutoEncoder {
    @field({ decoder: new ArrayDecoder(OwnAttendance) })
    own: OwnAttendance[] = [];

    /** False once the event started */
    @field({ decoder: BooleanDecoder })
    canAnswer = false;

    @field({ decoder: BooleanDecoder })
    allowMaybe = true;

    @field({ decoder: new EnumDecoder(AttendeesVisibility) })
    visibility: AttendeesVisibility = AttendeesVisibility.Hidden;

    /** Empty unless visibility is Visible */
    @field({ decoder: new ArrayDecoder(EventAttendee) })
    attendees: EventAttendee[] = [];
}

/** The recorded attendance of one member at one event, for the member view of administrators. */
export class MemberAttendance extends AutoEncoder {
    /** Id of the event */
    @field({ decoder: StringDecoder })
    id: string;

    @field({ decoder: StringDecoder })
    name = '';

    @field({ decoder: StringDecoder })
    typeId = '';

    /** The period that contains the start date */
    @field({ decoder: StringDecoder, nullable: true })
    periodId: string | null = null;

    @field({ decoder: DateDecoder })
    startDate: Date;

    @field({ decoder: DateDecoder })
    endDate: Date;

    @field({ decoder: new EnumDecoder(AttendanceAnswer), nullable: true })
    answer: AttendanceAnswer | null = null;

    @field({ decoder: new EnumDecoder(AttendanceResult) })
    result: AttendanceResult;

    @field({ decoder: StringDecoder, nullable: true })
    reason: string | null = null;
}
