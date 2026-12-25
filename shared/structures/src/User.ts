import {
    AutoEncoder,
    BooleanDecoder,
    DateDecoder,
    EmailDecoder,
    EnumDecoder,
    field,
    MapDecoder,
    StringDecoder,
} from '@stamhoofd/common-encoding';
import { Language } from '@stamhoofd/types/Language';
import { v4 as uuidv4 } from 'uuid';

import { Image } from './files/Image.js';
import { Permissions } from './Permissions.js';
import { UserPermissions } from './UserPermissions.js';

// Note: also update LoginMethod
export enum LoginProviderType {
    SSO = 'SSO',
    Google = 'Google',
}

/**
 * Defines the applicable rate limits of the user (only used for API's).
 * Can only get changed by a platform admin
 */
export enum ApiUserRateLimits {
    Normal = 'Normal',
    Medium = 'Medium',
    High = 'High',
}

export class UserMeta extends AutoEncoder {
    /**
     * When signed in with SSO, this is the id of that user in the SSO system
     */
    @field({ decoder: new MapDecoder(new EnumDecoder(LoginProviderType), StringDecoder) })
    loginProviderIds: Map<LoginProviderType, string> = new Map();

    @field({ decoder: new EnumDecoder(ApiUserRateLimits), nullable: true, version: 369 })
    rateLimits: ApiUserRateLimits | null = null;
}

export class User extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    @field({ decoder: StringDecoder, nullable: true, version: 245 })
    organizationId: string | null = null;

    @field({ decoder: StringDecoder, nullable: true, version: 281 })
    memberId: string | null = null;

    @field({ decoder: StringDecoder, nullable: true, version: 14 })
    firstName: string | null = null;

    @field({ decoder: StringDecoder, nullable: true, version: 14 })
    lastName: string | null = null;

    /**
     * Not validated here: stored users can have an invalid email address (e.g. copied from the details of a member),
     * and one of them should not make a whole list unreadable. Decode input of clients with NewUser.
     */
    @field({ decoder: StringDecoder })
    email: string;

    @field({ decoder: Permissions, nullable: true, version: 2, upgrade: () => null })
    @field({
        decoder: UserPermissions,
        nullable: true,
        version: 248,
        upgrade: function (this: User, oldValue: Permissions | null): UserPermissions | null {
            if (!oldValue || !this.organizationId) {
                return null;
            }
            const m = new Map<string, Permissions>();
            m.set(this.organizationId, oldValue);

            return UserPermissions.create({
                globalPermissions: null,
                organizationPermissions: m,
            });
        },
    })
    permissions: UserPermissions | null = null;

    /**
     * Readonly
     */
    @field({ decoder: UserMeta, nullable: true, version: 191 })
    meta: UserMeta | null = null;

    @field({ decoder: BooleanDecoder, version: 81 })
    verified = false;

    /**
     * Readonly
     */
    @field({ decoder: BooleanDecoder, version: 162 })
    hasAccount = false;

    /**
     * Readonly
     */
    @field({ decoder: BooleanDecoder, version: 360 })
    hasPassword = false;

    /**
     * Readonly. The last time this user signed in or refreshed their session.
     */
    @field({ decoder: DateDecoder, nullable: true, version: 408 })
    lastActiveAt: Date | null = null;

    /**
     * Readonly. Whether this user has at least one second factor (an authenticator app or
     * a passkey) enrolled. The factors themselves are only visible to the user itself.
     */
    @field({ decoder: BooleanDecoder, version: 408 })
    hasTwoFactor = false;

    /**
     * Preferred language of this user. Null falls back to the default language of the platform or tenant.
     */
    @field({ decoder: new EnumDecoder(Language), nullable: true, version: 414 })
    language: Language | null = null;

    /**
     * Always a private image. Only filled in for the account of the current session: other users see the profile
     * picture of a member instead (MemberDetails.profilePicture).
     */
    @field({ decoder: Image, nullable: true, ...NextVersion })
    profilePicture: Image | null = null;

    get name() {
        if (!this.lastName) {
            if (!this.firstName) {
                return '';
            }
            return this.firstName;
        }
        return this.firstName + ' ' + this.lastName;
    }
}

/**
 * A user as sent by a client. Use this instead of User to decode request bodies: it rejects invalid email addresses.
 */
export class NewUser extends User {
    @field({ decoder: EmailDecoder })
    declare email: string;

    /**
     * Will be empty in responses for now
     */
    @field({ decoder: StringDecoder, version: 162 })
    password = '';
}

export class ApiUser extends AutoEncoder {
    @field({ decoder: StringDecoder, defaultValue: () => uuidv4() })
    id: string;

    @field({ decoder: StringDecoder, nullable: true, version: 245 })
    organizationId: string | null = null;

    @field({ decoder: StringDecoder, nullable: true, version: 14 })
    name: string | null = null;

    @field({ decoder: Permissions, nullable: true, version: 2, upgrade: () => null })
    @field({
        decoder: UserPermissions,
        nullable: true,
        version: 248,
        upgrade: function (this: User, oldValue: Permissions | null): UserPermissions | null {
            if (!oldValue || !this.organizationId) {
                return null;
            }
            const m = new Map<string, Permissions>();
            m.set(this.organizationId, oldValue);

            return UserPermissions.create({
                globalPermissions: null,
                organizationPermissions: m,
            });
        },
    })
    permissions: UserPermissions | null = null;

    /**
     * Readonly
     */
    @field({ decoder: UserMeta, nullable: true, version: 369 })
    meta: UserMeta | null = null;

    @field({ decoder: DateDecoder })
    createdAt = new Date();

    @field({ decoder: DateDecoder, nullable: true })
    expiresAt: Date | null = null;
}

export class ApiUserWithToken extends ApiUser {
    @field({ decoder: StringDecoder })
    token: string;
}
