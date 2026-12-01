import {
    ArrayDecoder,
    AutoEncoder,
    DateDecoder,
    EnumDecoder,
    field,
    IntegerDecoder,
    StringDecoder,
} from '@stamhoofd/common-encoding';

import { BaseOrganization } from '../Organization.js';
import { LoginProviderType, User } from '../User.js';

export class UserAccountMember extends AutoEncoder {
    @field({ decoder: StringDecoder })
    id = '';

    @field({ decoder: StringDecoder })
    firstName = '';

    @field({ decoder: StringDecoder })
    name = '';

    @field({ decoder: DateDecoder, nullable: true })
    birthDay: Date | null = null;
}

/**
 * An account as shown in the accounts overview of the administration portal.
 */
export class UserAccount extends AutoEncoder {
    @field({ decoder: User })
    user: User;

    /**
     * The organization this account belongs to. Only set in organization mode: in platform mode an
     * account is not bound to an organization.
     */
    @field({ decoder: BaseOrganization, nullable: true })
    organization: BaseOrganization | null = null;

    @field({ decoder: DateDecoder })
    createdAt: Date = new Date();

    @field({ decoder: new ArrayDecoder(new EnumDecoder(LoginProviderType)) })
    loginProviders: LoginProviderType[] = [];

    /**
     * The members this account can manage
     */
    @field({ decoder: new ArrayDecoder(UserAccountMember) })
    members: UserAccountMember[] = [];

    /**
     * The organizations this account has permissions for
     */
    @field({ decoder: new ArrayDecoder(BaseOrganization) })
    permissionOrganizations: BaseOrganization[] = [];

    /**
     * The open amount of the account and its members, across all organizations
     */
    @field({ decoder: IntegerDecoder })
    outstandingBalance = 0;

    /**
     * Proxy the user id so this object can be used in tables and routing
     */
    get id(): string {
        return this.user.id;
    }
}
