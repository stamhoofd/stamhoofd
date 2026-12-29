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

/**
 * What is recorded: who was really there. The first time someone is marked as present, everyone the event is meant for
 * gets a result: excused after the answer 'absent', and otherwise absent.
 */
export enum AttendanceResult {
    Present = 'Present',
    Absent = 'Absent',
    Excused = 'Excused',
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

    @field({ decoder: StringDecoder, nullable: true })
    nickname: string | null = null;

    @field({ decoder: Image, nullable: true })
    picture: Image | null = null;

    /** Names of the groups that make this event meant for the member */
    @field({ decoder: new ArrayDecoder(StringDecoder) })
    groups: string[] = [];

    @field({ decoder: new EnumDecoder(AttendanceAnswer), nullable: true })
    answer: AttendanceAnswer | null = null;

    /** Null when nothing is recorded, such as for someone who registered after the attendance was recorded */
    @field({ decoder: new EnumDecoder(AttendanceResult), nullable: true })
    result: AttendanceResult | null = null;

    @field({ decoder: StringDecoder, nullable: true })
    reason: string | null = null;

    get name() {
        return (this.firstName + ' ' + this.lastName).trim();
    }

    get nameWithNickname() {
        return this.nickname ? `${this.name} (${this.nickname})` : this.name;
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

    /** Null is not present: the answer of before the event decides whether the member is excused or absent */
    @field({ decoder: new EnumDecoder(AttendanceResult), nullable: true, optional: true })
    result?: AttendanceResult | null;

    @field({ decoder: StringDecoder, nullable: true, optional: true })
    reason?: string | null;
}

/** What an administrator changes in the attendance of an event. */
export class AttendanceChanges extends AutoEncoder {
    @field({ decoder: new ArrayDecoder(AttendanceChange) })
    changes: AttendanceChange[] = [];

    /**
     * Also record who has no result yet as excused or absent. Always happens for the first member who is present. Then the
     * response has everyone instead of only the changed members.
     */
    @field({ decoder: BooleanDecoder })
    recordEveryone = false;
}

/** An answer of a member in the member portal. */
export class AttendanceAnswerRequest extends AutoEncoder {
    @field({ decoder: StringDecoder })
    memberId: string;

    @field({ decoder: new EnumDecoder(AttendanceAnswer) })
    answer: AttendanceAnswer;

    @field({ decoder: StringDecoder, nullable: true })
    reason: string | null = null;

    /** Whether other members can see this member in attendances from now on. Undefined keeps the current choice. */
    @field({ decoder: BooleanDecoder, optional: true })
    showInAttendances?: boolean;
}

/** Someone who answered and agreed to be visible, as other members see them. Never contains a last name, reason or member id. */
export class EventAttendee extends AutoEncoder {
    /** The nickname, or otherwise the first name */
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

    /** The name other members see, if they can see this member */
    @field({ decoder: StringDecoder })
    publicName = '';

    /** Whether other members can see this member. Null when nobody was asked yet, which is the same as no. */
    @field({ decoder: BooleanDecoder, nullable: true })
    showInAttendances: boolean | null = null;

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
    /** Members do not see who is coming to this event, or the event is over */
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

    /** The answers of the members who are anonymous. Empty unless visibility is Visible. */
    @field({ decoder: new ArrayDecoder(new EnumDecoder(AttendanceAnswer)) })
    anonymousAnswers: AttendanceAnswer[] = [];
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
