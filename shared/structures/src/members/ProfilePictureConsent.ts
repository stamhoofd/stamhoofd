import {
    AutoEncoder,
    BooleanDecoder,
    DateDecoder,
    field,
    StringDecoder,
} from '@stamhoofd/common-encoding';
import { AuditLogReplacement } from '../AuditLogReplacement.js';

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
