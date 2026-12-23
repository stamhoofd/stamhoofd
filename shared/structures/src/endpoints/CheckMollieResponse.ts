import { ArrayDecoder, AutoEncoder, field } from '@stamhoofd/common-encoding';

import { MollieAccount } from '../MollieAccount.js';
import { Organization } from '../Organization.js';
import { MollieProfile } from '../OrganizationPrivateMetaData.js';

export class CheckMollieResponse extends AutoEncoder {
    @field({ decoder: new ArrayDecoder(MollieProfile) })
    profiles: MollieProfile[] = [];

    @field({ decoder: Organization })
    organization: Organization;

    /**
     * Null when Mollie didn't return the details.
     */
    @field({ decoder: MollieAccount, nullable: true, ...NextVersion })
    account: MollieAccount | null = null;
}
