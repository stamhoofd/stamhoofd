import {
    ArrayDecoder,
    AutoEncoder,
    BooleanDecoder,
    DateDecoder,
    EnumDecoder,
    field,
    StringDecoder,
} from '@stamhoofd/common-encoding';

/** The decision an organization, or the system, stored about a member. */
export enum MemberTrustStatus {
    Trusted = 'Trusted',
    /** An administrator does not trust the member yet. The automatic rules then no longer apply. */
    Declined = 'Declined',
    /**
     * An administrator unsubscribed the member. No decision: someone who registers again starts as a new member. Not
     * stored for a member an administrator confirmed, declined or registered before: that decision stays.
     */
    Unsubscribed = 'Unsubscribed',
}

/** Members who are registered long enough are trusted without storing it, see MemberTrustService. */
export enum MemberTrustReason {
    /** Was already a member before trust existed */
    Existing = 'Existing',
    RegisteredByAdmin = 'RegisteredByAdmin',
    /** An administrator confirmed or declined the member */
    Admin = 'Admin',
}

/** Trust of one member in one organization, for administrators. */
export class MemberTrustDetails extends AutoEncoder {
    /** Null when the member is not trusted yet and nobody decided about it */
    @field({ decoder: new EnumDecoder(MemberTrustStatus), nullable: true })
    status: MemberTrustStatus | null = null;

    /** When the member first registered at this organization. Null when the member is not registered now. */
    @field({ decoder: DateDecoder, nullable: true })
    registeredAt: Date | null = null;

    /** Email addresses of the accounts of the member. We don't know which one of them registered the member. */
    @field({ decoder: new ArrayDecoder(StringDecoder) })
    emails: string[] = [];
}

export class MemberTrustRequest extends AutoEncoder {
    @field({ decoder: BooleanDecoder })
    trusted: boolean;
}
