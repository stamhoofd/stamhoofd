import {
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
    /** An administrator unsubscribed the member. No decision: someone who registers again starts as a new member. */
    Unsubscribed = 'Unsubscribed',
}

/** Members who registered long enough ago or paid online are trusted without storing it, see MemberTrustService. */
export enum MemberTrustReason {
    /** Was already a trusted member before trust existed, or before moving to another group */
    Existing = 'Existing',
    RegisteredByAdmin = 'RegisteredByAdmin',
    /** An administrator confirmed or declined the member */
    Admin = 'Admin',
}

/** An online payment has to be higher than this to trust a member (4 decimals, so 5 euro) */
export const memberTrustMinimumPayment = 5_0000;

/** Trust of one member in one organization, for administrators. */
export class MemberTrustDetails extends AutoEncoder {
    /** Null when the member is not trusted yet and nobody decided about it */
    @field({ decoder: new EnumDecoder(MemberTrustStatus), nullable: true })
    status: MemberTrustStatus | null = null;

    /** When the member first registered at this organization. Null when the member is not registered now. */
    @field({ decoder: DateDecoder, nullable: true })
    registeredAt: Date | null = null;

    /** Email address of the account that registered the member */
    @field({ decoder: StringDecoder, nullable: true })
    email: string | null = null;
}

export class MemberTrustRequest extends AutoEncoder {
    @field({ decoder: BooleanDecoder })
    trusted: boolean;
}
