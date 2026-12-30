import {
    AutoEncoder,
    BooleanDecoder,
    DateDecoder,
    field,
    StringDecoder,
} from '@stamhoofd/common-encoding';
import { AuditLogReplacement } from '../AuditLogReplacement.js';
import type { Image } from '../files/Image.js';
import type { MemberDetails } from './MemberDetails.js';

/**
 * Whether the member or a parent agreed to show a profile picture to other members. Only counts for that one picture:
 * they have to agree again after an administrator chose another one.
 */
export class ProfilePictureConsent extends AutoEncoder {
    /** Id of the image */
    @field({ decoder: StringDecoder })
    pictureId: string;

    @field({ decoder: BooleanDecoder })
    value = false;

    @field({ decoder: DateDecoder })
    date = new Date();

    getDiffValue() {
        return AuditLogReplacement.key(this.value ? 'checked' : 'unchecked');
    }
}

/**
 * Whether other members can see the profile picture after the member or a parent changed the details. Null means they
 * still have to choose. For a picture they chose themselves, their previous choice stays, and otherwise they agree.
 */
export function getFamilyPictureConsent(
    details: Pick<MemberDetails, 'profilePicture' | 'profilePictureConsent' | 'pictureConsent'>,
    previousPicture: Image | null,
): boolean | null {
    if (
        !details.profilePicture ||
        details.pictureConsent !== null ||
        details.profilePicture.id === previousPicture?.id
    ) {
        return details.pictureConsent;
    }
    return details.profilePictureConsent?.value ?? true;
}
