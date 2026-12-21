import {
    ArrayDecoder,
    AutoEncoder,
    IntegerDecoder,
    StringDecoder,
    field,
} from '@stamhoofd/common-encoding';
import { Formatter } from '@stamhoofd/utility';
import { v4 as uuidv4 } from 'uuid';
import { Image } from './files/Image.js';
import { OrganizationRecordsConfiguration } from './members/OrganizationRecordsConfiguration.js';

export class DefaultAgeGroup extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    @field({ decoder: new ArrayDecoder(StringDecoder) })
    names: string[] = [''];

    @field({ decoder: StringDecoder, optional: true })
    description = '';

    @field({ decoder: IntegerDecoder, nullable: true })
    minAge: number | null = null;

    @field({ decoder: IntegerDecoder, nullable: true })
    maxAge: number | null = null;

    /**
     * Members registered in this age group, will be assigned to this membership type by default
     */
    @field({ decoder: StringDecoder, nullable: true, version: 269 })
    defaultMembershipTypeId: string | null = null;

    @field({ decoder: IntegerDecoder, version: 337 })
    minimumRequiredMembers = 0;

    /**
     * Limit this default age group to specific organizations
     */
    @field({ decoder: new ArrayDecoder(StringDecoder), nullable: true, version: 358 })
    organizationTagIds: string[] | null = null;

    /**
     * Shown next to the name, such as in filters, and by groups of this default age group without a square photo of
     * their own. Without one, no thumbnail is shown at all.
     */
    @field({ decoder: Image, nullable: true, ...NextVersion })
    squarePhoto: Image | null = null;

    get name() {
        return Formatter.joinLast(this.names, ', ', ' ' + $t('%GT') + ' ');
    }

    @field({
        decoder: OrganizationRecordsConfiguration,
        version: 293,
        defaultValue: () => OrganizationRecordsConfiguration.create({}),
    })
    recordsConfiguration: OrganizationRecordsConfiguration;

    isEnabledForTags(tags: string[] | null): boolean {
        const organizationTags = this.organizationTagIds;

        if (organizationTags === null) {
            return true;
        }

        return tags?.find((tagId) => organizationTags.includes(tagId)) !== undefined;
    }
}
