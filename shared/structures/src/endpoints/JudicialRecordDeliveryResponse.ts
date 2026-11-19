import type { Decoder } from '@stamhoofd/common-encoding';
import { AutoEncoder, EnumDecoder, field } from '@stamhoofd/common-encoding';

import { JudicialRecordStatus } from '../helpers/JudicialRecordHelper.js';
import { MembersBlob } from '../members/MemberWithRegistrationsBlob.js';

export class JudicialRecordDeliveryResponse extends AutoEncoder {
    @field({ decoder: new EnumDecoder(JudicialRecordStatus) })
    status: JudicialRecordStatus;

    /**
     * The member the extract was delivered for, so every view of them follows the delivery.
     *
     * A delivery changes the member's judicial record status, and the screens that show it - the member detail,
     * the quick actions in the portal - read it off the member they already hold. Without the member they go on
     * showing the status from before the upload, with the button that asks for one.
     */
    @field({ decoder: MembersBlob as Decoder<MembersBlob> })
    members: MembersBlob;
}
