import { logs, SeverityNumber } from '@opentelemetry/api';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { isEmptyPatch, PatchMap } from '@stamhoofd/common-encoding';
import {
    isSimpleError,
    isSimpleErrors,
    reportException,
    shouldReportError,
    SimpleError,
} from '@stamhoofd/common-errors';
import type {
    BalanceItem,
    Document,
    Email,
    EmailTemplate,
    MemberWithUsers,
    MemberWithUsersAndRegistrations,
    MemberWithUsersRegistrationsAndGroups,
    Order,
    User,
} from '@stamhoofd/models';
import {
    CachedBalance,
    DocumentTemplate,
    Event,
    EventNotification,
    Group,
    Member,
    MemberPlatformMembership,
    MemberResponsibilityRecord,
    Organization,
    OrganizationRegistrationPeriod,
    Payment,
    Registration,
    RegistrationPeriod,
    Webshop,
} from '@stamhoofd/models';
import { SQL } from '@stamhoofd/node-sql';
import type {
    GroupCategory,
    MemberDetails,
    MemberWithRegistrationsBlob,
    Platform as PlatformStruct,
    RecordAnswer,
    RecordSettings,
    RegistrationPeriodBase,
    ResourcePermissions,
} from '@stamhoofd/structures';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import {
    EmailTemplate as EmailTemplateStruct,
    EventPeriodHelper,
    EventPermissionChecker,
    FinancialSupportSettings,
    GroupStatus,
    GroupType,
    PermissionsResourceKey,
    ReceivableBalanceType,
    UitpasNumberDetails,
    UitpasSocialTariff,
    UitpasSocialTariffStatus,
} from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { GroupService } from '../services/GroupService.js';
import type { RecordCacheEntry } from '../services/MemberRecordStore.js';
import { MemberRecordStore } from '../services/MemberRecordStore.js';
import { ReceivableBalanceService } from '../services/ReceivableBalanceService.js';
import { getFinancialSupportSettingsAsync } from './FinancialSupportHelper.js';
import { RecordAnswerHelper } from './RecordAnswerHelper.js';
import { CREDITS_FEATURE_FLAG } from '@stamhoofd/structures/billing/CreditBalance.js';
import { attendanceFeatureFlag } from '@stamhoofd/structures/helpers/attendanceFeature.js';
import { eventTypesFeatureFlag } from '@stamhoofd/structures/helpers/eventTypesFeature.js';
import { profilePictureFeatureFlag } from '@stamhoofd/structures/helpers/profilePictureFeature.js';
import { ProfilePictureService } from '../services/ProfilePictureService.js';
import { SMSService } from '../services/SMSService.js';
import { addTemporaryMemberAccess, hasTemporaryMemberAccess } from './TemporaryMemberAccess.js';

const logger = logs.getLogger('@stamhoofd/backend');

/**
 * One class with all the responsabilities of checking permissions to each resource in the system by a given user, possibly in an organization context.
 * This helps when dependencies of permissions change, such as parent categories for groups
 */
export class AdminPermissionChecker {
    readonly organization: Organization | null;
    user: User;
    /**
     * The member that is linked to this user = is this user
     */
    member: MemberWithUsersRegistrationsAndGroups | null = null;
    platform: PlatformStruct;

    organizationCache: Map<string, Organization | Promise<Organization | undefined>> = new Map();
    groupsCache: Map<string, Group | null | Promise<Group | null>> = new Map();
    webshopsCache: Map<string, Webshop | null | Promise<Webshop | null>> = new Map();
    periodsCache: Map<string, Promise<RegistrationPeriod | undefined>> = new Map();
    organizationPeriodsCache: Map<
        string,
        OrganizationRegistrationPeriod | null | Promise<OrganizationRegistrationPeriod | null>
    > = new Map();

    constructor(user: User, platform: PlatformStruct, organization?: Organization) {
        this.user = user;
        this.platform = platform;

        if (user.organizationId && (!organization || organization.id !== user.organizationId)) {
            throw new SimpleError({
                code: 'invalid_scope',
                message:
                    'Tried accessing a resource without an organization context, but this user is limited to the organization context',
                statusCode: 403,
            });
        }

        this.organization = organization ?? null;
    }

    async getOrganization(id: string | Organization): Promise<Organization> {
        if (this.organization && id === this.organization.id) {
            return this.organization;
        }
        if (typeof id === 'string') {
            const c = this.organizationCache.get(id);
            if (c) {
                const result = await c;
                if (!result) {
                    throw new Error(
                        'Unexpected missing organization in AdminPermissionChecker.getOrganization',
                    );
                }
                return result;
            }
            const promise = Organization.getByID(id);
            this.organizationCache.set(id, promise);
            const result = await promise;
            if (!result) {
                logger.emit({
                    severityNumber: SeverityNumber.WARN,
                    body: 'Unexpected missing organization in AdminPermissionChecker.getOrganization',
                });
                this.organizationCache.delete(id);

                throw new SimpleError({
                    code: 'organization_not_found',
                    message: 'Organization not found',
                });
            }
            this.organizationCache.set(id, result);
            return result;
        }
        return id;
    }

    async getGroup(groupId: string): Promise<Group | null> {
        const cache = this.groupsCache.get(groupId);
        if (cache !== undefined) {
            return await cache;
        }

        const promise = Group.select().where('id', groupId).first(false);

        this.groupsCache.set(groupId, promise);
        const group = await promise;
        this.groupsCache.set(groupId, group);
        return group;
    }

    async getGroups(groupIds: string[]): Promise<Group[]> {
        const cached: Group[] = [];
        const remainingIds: string[] = [];

        for (const groupId of groupIds) {
            const cache = this.groupsCache.get(groupId);
            if (cache !== undefined) {
                const resolved = await cache;
                if (resolved) {
                    cached.push(resolved);
                } else {
                    // Not found, no need to readd
                }
            } else {
                remainingIds.push(groupId);
            }
        }

        if (remainingIds.length > 0) {
            const promise = Group.select().where('id', remainingIds).fetch();

            for (const groupId of remainingIds) {
                this.groupsCache.set(
                    groupId,
                    promise.then((list) => list.find((l) => l.id === groupId) ?? null),
                );
            }
            const groups = await promise;
            cached.push(...groups);

            for (const groupId of remainingIds) {
                this.groupsCache.set(groupId, groups.find((l) => l.id === groupId) ?? null);
            }
        }

        return cached;
    }

    async getWebshop(webshopId: string): Promise<Webshop | null> {
        const cache = this.webshopsCache.get(webshopId);
        if (cache !== undefined) {
            return await cache;
        }

        const promise = Webshop.select().where('id', webshopId).first(false);

        this.webshopsCache.set(webshopId, promise);
        const webshop = await promise;
        this.webshopsCache.set(webshopId, webshop);
        return webshop;
    }

    cacheGroup(group: Group) {
        this.groupsCache.set(group.id, group);
    }

    cacheGroups(groups: Group[]) {
        for (const group of groups) {
            this.cacheGroup(group);
        }
    }

    async getOrganizationPeriod(
        id: string | Organization,
        periodId: string,
    ): Promise<OrganizationRegistrationPeriod | null> {
        const organization = await this.getOrganization(id);

        if (periodId === organization.periodId) {
            return await organization.getPeriod();
        }

        const key = organization.id + '-' + periodId;
        const cache = this.organizationPeriodsCache.get(key);
        if (cache !== undefined) {
            return await cache;
        }

        const promise = OrganizationRegistrationPeriod.select()
            .where('organizationId', organization.id)
            .where('periodId', periodId)
            .first(false);

        this.organizationPeriodsCache.set(key, promise);
        const organizationPeriod = await promise;
        this.organizationPeriodsCache.set(key, organizationPeriod);
        return organizationPeriod;
    }

    error(humanOrData?: string | { message: string; human?: string }): SimpleError {
        const human =
            typeof humanOrData === 'string' ? humanOrData : (humanOrData?.human ?? $t('%Fg'));
        const message =
            typeof humanOrData === 'string'
                ? humanOrData
                : (humanOrData?.message ?? 'You do not have permissions for this action');

        return new SimpleError({
            code: 'permission_denied',
            message,
            human,
            statusCode: 403,
        });
    }

    memberNotFoundOrNoAccess(): SimpleError {
        return this.notFoundOrNoAccess($t('%CA'));
    }

    notFoundOrNoAccess(message?: string): SimpleError {
        return new SimpleError({
            code: 'not_found',
            message: 'Resource not found or no access',
            human: message ?? $t('%Fh'),
            statusCode: 404,
        });
    }

    get platformPermissions() {
        return this.user.permissions?.forPlatform(this.platform, this.user.email);
    }

    async getOrganizationPermissions(organizationOrId: string | Organization) {
        if (!this.user.permissions) {
            return null;
        }
        const organization = await this.getOrganization(organizationOrId);

        const p = this.user.permissions.forOrganization(
            organization,
            this.platform,
            this.user.email,
        );
        return p;
    }

    getUnloadedOrganizationPermissions(organizationOrId: string | Organization) {
        if (!this.user.permissions) {
            return null;
        }

        return (
            this.user.permissions.organizationPermissions.get(
                typeof organizationOrId === 'string' ? organizationOrId : organizationOrId.id,
            ) ?? null
        );
    }

    getUnloadedPlatformPermissions() {
        if (!this.user.permissions) {
            return null;
        }

        return this.user.permissions.globalPermissions;
    }

    async canAccessPrivateOrganizationData(organization: Organization) {
        if (!this.checkScope(organization.id)) {
            return false;
        }

        if (!(await this.hasSomeAccess(organization))) {
            return false;
        }
        return true;
    }

    /**
     * This is required to match the frontend, which expects privateMeta
     * as soon as the user has unloaded permissions (it cannot load the permissions yet without the private meta).
     *
     * If the user expected private meta, but should not be allowed to have private meta (canAccessPrivateOrganizationData) (= meaning permissions resolve to nothing)
     * then we return a stubbed private meta object
     */
    async doesFrontendExpectPrivateMeta(organization: Organization) {
        if (!this.checkScope(organization.id)) {
            return false;
        }

        if (
            !(await this.hasSomeUnloadedAccess(organization)) &&
            !this.hasSomeUnloadedPlatformAccess()
        ) {
            return false;
        }
        return true;
    }

    checkScope(organizationId: string | null) {
        if (organizationId) {
            // If request is scoped to a different organization
            if (this.organization && organizationId !== this.organization.id) {
                return false;
            }

            // If user is limited to scope
            if (this.user.organizationId && organizationId !== this.user.organizationId) {
                return false;
            }
        } else {
            if (STAMHOOFD.userMode === 'organization') {
                // User is limited to a scope: can't access platform resources
                if (this.user.organizationId) {
                    return false;
                }
            } else {
                // User can access platform resources (e.g. API keys)
            }
        }

        return true;
    }

    isPeriodInUse(periodId: string, organization: Organization): boolean {
        if (periodId === organization.periodId) {
            return true;
        }

        return STAMHOOFD.userMode !== 'organization' && periodId === this.platform.period.id;
    }

    async isEventPeriodInUse(event: Event): Promise<boolean> {
        return EventPeriodHelper.isInAnyPeriod(
            event,
            await this.getPeriodsInUse(event.organizationId),
        );
    }

    /**
     * The periods an organization is working in, and the platform period when it applies.
     */
    async getPeriodsInUse(organizationId: string | null): Promise<RegistrationPeriodBase[]> {
        const periods: RegistrationPeriodBase[] = [];

        if (organizationId) {
            const organization = await this.getOrganization(organizationId);
            // For every event in a list
            const cached =
                this.periodsCache.get(organization.periodId) ??
                RegistrationPeriod.getByID(organization.periodId);
            this.periodsCache.set(organization.periodId, cached);
            const period = await cached;

            if (period) {
                periods.push(period.getBaseStructure());
            }
        }

        if (
            STAMHOOFD.userMode !== 'organization' &&
            !periods.some((p) => p.id === this.platform.period.id)
        ) {
            periods.push(this.platform.period);
        }

        return periods;
    }

    async hasSomeAccessInPeriod(periodId: string, organizationId: string): Promise<boolean> {
        const organization = await this.getOrganization(organizationId);
        const permissions = await this.getOrganizationPermissions(organizationId);

        if (!permissions) {
            return false;
        }

        if (permissions.hasFullAccess()) {
            return true;
        }

        const scoped = permissions.forPeriod(this.isPeriodInUse(periodId, organization));

        // Grants that apply irrespective of a specific group: base grants and $all / $currentPeriod entries.
        if (scoped.level !== PermissionLevel.None || scoped.accessRights.length > 0) {
            return true;
        }
        for (const type of [
            PermissionsResourceType.Groups,
            PermissionsResourceType.GroupCategories,
        ]) {
            for (const key of [PermissionsResourceKey.All, PermissionsResourceKey.CurrentPeriod]) {
                const r = scoped.resources.get(type)?.get(key);
                if (r && !r.isEmpty) {
                    return true;
                }
            }
        }

        // Specific-id grants: check if any granted group/category exists in this period.
        const organizationPeriod = await this.getOrganizationPeriod(organization, periodId);
        if (!organizationPeriod) {
            return false;
        }

        const groups = await Group.getAll(organizationId, periodId, true, [
            GroupType.Membership,
            GroupType.WaitingList,
            GroupType.EventRegistration,
        ]);
        return groups.some((group) =>
            group.getStructure().hasSomeAccess(scoped, organizationPeriod.settings.categories),
        );
    }

    async canAccessGroup(
        group: Group,
        permissionLevel: PermissionLevel = PermissionLevel.Read,
    ): Promise<boolean> {
        // Check permissions aren't scoped to a specific organization, and they mismatch
        if (!this.checkScope(group.organizationId)) {
            // return false;
        }

        const organization = await this.getOrganization(group.organizationId);

        if (group.deletedAt || group.status === GroupStatus.Archived) {
            return await this.canAccessArchivedGroups(group.organizationId);
        }

        const event =
            group.type === GroupType.EventRegistration ? await GroupService.getEvent(group) : null;

        // National events are managed via platform roles, regardless of the organization that owns the group
        if (
            event &&
            event.organizationId === null &&
            (await this.canAccessNationalEvent(event, permissionLevel))
        ) {
            return true;
        }

        if (group.type === GroupType.WaitingList) {
            // Check if this is a waiting list for an event
            const parentGroups = await Group.select()
                .where('type', GroupType.EventRegistration)
                .where('organizationId', group.organizationId)
                .where('waitingListId', group.id)
                .where('deletedAt', null)
                .fetch();

            for (const parentGroup of parentGroups) {
                if (await this.canAccessGroup(parentGroup, permissionLevel)) {
                    return true;
                }
            }
        }

        let organizationPermissions = await this.getOrganizationPermissions(group.organizationId);

        if (!organizationPermissions) {
            return false;
        }

        const isPeriodInUse = this.isPeriodInUse(group.periodId, organization);
        organizationPermissions = organizationPermissions.forPeriod(isPeriodInUse);

        // Check global level permissions for this user
        if (
            organizationPermissions.hasResourceAccess(
                PermissionsResourceType.Groups,
                group.id,
                permissionLevel,
            )
        ) {
            return true;
        }

        if (event && event.organizationId === group.organizationId) {
            if (
                organizationPermissions.hasResourceAccess(
                    PermissionsResourceType.Events,
                    event.id,
                    permissionLevel,
                )
            ) {
                return true;
            }

            // A type has events in every period, but this gives access to the members who registered
            if (
                isPeriodInUse &&
                organizationPermissions.hasResourceAccess(
                    PermissionsResourceType.EventTypes,
                    event.typeId,
                    permissionLevel,
                )
            ) {
                return true;
            }

            // Skip canAccessEvent outside the current period: it evaluates $currentPeriod-scoped grants and would not succeed cross-period.
            if (isPeriodInUse && (await this.canAccessEvent(event))) {
                return true;
            }
        }

        // Check parent categories
        if (group.type === GroupType.Membership) {
            const organizationPeriod = await this.getOrganizationPeriod(
                organization,
                group.periodId,
            );
            const parentCategories = organizationPeriod
                ? group.getParentCategories(organizationPeriod.settings.categories)
                : [];
            for (const category of parentCategories) {
                if (
                    organizationPermissions.hasResourceAccess(
                        PermissionsResourceType.GroupCategories,
                        category.id,
                        permissionLevel,
                    )
                ) {
                    return true;
                }
            }
        }

        return false;
    }

    private async canAccessNationalEvent(
        event: Event,
        permissionLevel: PermissionLevel,
    ): Promise<boolean> {
        const platformPermissions = this.platformPermissions;
        if (!platformPermissions) {
            return false;
        }

        const isPeriodInUse = await this.isEventPeriodInUse(event);
        if (
            platformPermissions
                .forPeriod(isPeriodInUse)
                .hasResourceAccess(PermissionsResourceType.Events, event.id, permissionLevel)
        ) {
            return true;
        }

        return isPeriodInUse && (await this.canAccessEvent(event));
    }

    async canRegisterMembersInGroup(group: Group, asOrganizationId: string | null) {
        if (await this.canAccessGroup(group, PermissionLevel.Write)) {
            return true;
        }
        if (asOrganizationId) {
            if (group.settings.allowRegistrationsByOrganization && !group.getStructure().closed) {
                if (group.organizationId !== asOrganizationId) {
                    return await this.hasFullAccess(asOrganizationId);
                } else {
                    return await this.hasSomeAccess(asOrganizationId);
                }
            }
        }
        return false;
    }

    /**
     * Will throw error if not allowed to edit/add/delete this event
     * @param event
     * @param options.throughType whether access to the type of the event is enough
     * @param options.create also needs the right to create events when the access comes from the type of the event
     * @returns Organization if event for specific organization, else null
     * @throws error if not allowed to write this event
     */
    async checkEventAccess(
        event: Event,
        { create = false, throughType = true }: { create?: boolean; throughType?: boolean } = {},
    ): Promise<Organization | null> {
        return await EventPermissionChecker.checkEventAccessAsync(event, {
            create,
            throughType,
            userPermissions: this.user.permissions,
            userEmail: this.user.email,
            platform: this.platform,
            getOrganization: async (id: string) => await this.getOrganization(id),
            isPeriodInUse: await this.isEventPeriodInUse(event),
        });
    }

    async canAccessEvent(event: Event, options: { throughType?: boolean } = {}): Promise<boolean> {
        try {
            await this.checkEventAccess(event, options);
            return true;
        } catch (e) {
            if (isSimpleError(e) || isSimpleErrors(e)) {
                return false;
            }
            throw e;
        }
    }

    /**
     * Events that are hidden in the calendar are only readable by admins that can manage the event
     * itself, or the group that is linked to it.
     */
    async canReadEvent(event: Event): Promise<boolean> {
        if (event.meta.visible) {
            return true;
        }

        if (!this.canReadHiddenEvents()) {
            return false;
        }

        if (await this.canAccessEvent(event)) {
            return true;
        }

        if (event.organizationId) {
            const permissions = await this.getOrganizationPermissions(event.organizationId);
            if (
                permissions?.hasResourceAccess(
                    PermissionsResourceType.EventTypes,
                    event.typeId,
                    PermissionLevel.Read,
                )
            ) {
                return true;
            }
        }

        if (event.groupId) {
            const group = await Group.getByID(event.groupId);

            if (group && (await this.canAccessGroup(group))) {
                return true;
            }
        }

        return false;
    }

    /** Every member of the organization, in every period */
    async canAccessAllMembersOfOrganization(organizationId: string): Promise<boolean> {
        return (
            this.canAccessAllPlatformMembers(PermissionLevel.Read) ||
            (await this.hasFullAccess(organizationId))
        );
    }

    /**
     * Who can see the attendance list of an event. The list itself only contains members the user can access.
     */
    async canReadEventAttendance(event: Event): Promise<boolean> {
        return (
            event.organizationId !== null &&
            (await this.hasSomeAccess(event.organizationId)) &&
            (await this.canReadEvent(event))
        );
    }

    /**
     * Use this as a circuit breaker to filter out hidden events in SQL for users that can never read them
     */
    canReadHiddenEvents(): boolean {
        return !!this.user.permissions;
    }

    async canAccessEventNotification(
        notification: EventNotification,
        permissionLevel: PermissionLevel = PermissionLevel.Read,
    ) {
        // todo: check if user has access to this notification
        const events = EventNotification.events.isLoaded(notification)
            ? notification.events
            : await EventNotification.events.load(notification);
        for (const event of events) {
            if (!(await this.canAccessEvent(event))) {
                return false;
            }
        }

        if (events.length === 0 || permissionLevel === PermissionLevel.Full) {
            // Requires `OrganizationEventNotificationReviewer` access right for the organization
            if (!(await this.canReviewEventNotification(notification))) {
                return false;
            }
        }

        return true;
    }

    async canAccessArchivedGroups(organizationId: string) {
        return await this.hasFullAccess(organizationId);
    }

    async canAccessMember(
        member: MemberWithUsersAndRegistrations,
        permissionLevel: PermissionLevel = PermissionLevel.Read,
    ) {
        if (permissionLevel !== PermissionLevel.Full && this.isUserManager(member)) {
            return true;
        }

        // Check user has permissions
        if (!this.user.permissions) {
            return false;
        }

        if (this.hasPlatformFullAccess()) {
            return true;
        }

        if (this.getPlatformAccessibleOrganizationTags(permissionLevel) === 'all') {
            // Can access all members: even members without any registration
            return true;
        }

        if (!this.checkScope(member.organizationId)) {
            return false;
        }

        if (
            member.organizationId &&
            (await this.hasFullAccess(member.organizationId, permissionLevel))
        ) {
            return true;
        }

        // Temporary access
        if (hasTemporaryMemberAccess(this.user.id, member.id, permissionLevel)) {
            logger.emit({
                severityNumber: SeverityNumber.INFO,
                body: 'User has temporary access to member',
            });
            return true;
        }

        for (const registration of member.registrations) {
            if (await this.canAccessRegistration(registration, permissionLevel, false)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Access to a member as an administrator of the groups of this organization. Unlike canAccessMember, this does not
     * count access to an event the member registered for, or to another organization of the member.
     */
    async canAccessMemberOfOrganization(
        member: MemberWithUsersAndRegistrations,
        organizationId: string,
        permissionLevel: PermissionLevel = PermissionLevel.Read,
    ) {
        if (!(await this.hasSomeAccess(organizationId))) {
            return false;
        }
        if (
            this.canAccessAllPlatformMembers(permissionLevel) ||
            (await this.hasFullAccess(organizationId))
        ) {
            return await this.canAccessMember(member, permissionLevel);
        }
        for (const registration of member.registrations) {
            if (registration.organizationId !== organizationId) {
                continue;
            }
            const group = await this.getGroup(registration.groupId);
            if (
                group?.type === GroupType.Membership &&
                (await this.canAccessRegistration(registration, permissionLevel, false))
            ) {
                return true;
            }
        }
        return false;
    }

    /**
     * The server will temporarily grant the user access to this member, and store this in the server
     * memory. This is required for adding new members to an organization (first add member -> then patch with registrations, which requires write access).
     */
    async temporarilyGrantMemberAccess(
        member: MemberWithUsersRegistrationsAndGroups,
        permissionLevel: PermissionLevel = PermissionLevel.Write,
    ) {
        logger.emit({
            severityNumber: SeverityNumber.INFO,
            body: 'Temporarily granting access to member',
        });
        addTemporaryMemberAccess(this.user.id, member.id, permissionLevel);
    }

    /**
     * Only full admins can delete members permanently
     */
    async canDeleteMember(member: MemberWithUsersAndRegistrations) {
        if (member.registrations.length === 0 && this.isUserManager(member)) {
            const cachedBalance = await CachedBalance.getForObjects(
                [member.id],
                null,
                ReceivableBalanceType.member,
            );
            if (
                cachedBalance.length === 0 ||
                (cachedBalance[0].amountOpen === 0 && cachedBalance[0].amountPending === 0)
            ) {
                const platformMemberships = await MemberPlatformMembership.select()
                    .where('memberId', member.id)
                    .fetch();
                if (platformMemberships.length === 0) {
                    return true;
                }
            }
        }

        if (member.organizationId) {
            // Not a platform
            return await this.hasFullAccess(member.organizationId);
        }
        return this.hasPlatformFullAccess();
    }

    /**
     * Note: only checks admin permissions. Users that 'own' this member can also access it but that does not use the AdminPermissionChecker
     */
    async canAccessRegistration(
        registration: Registration,
        permissionLevel: PermissionLevel = PermissionLevel.Read,
        checkMember: boolean | MemberWithUsersRegistrationsAndGroups = true,
    ) {
        if (
            permissionLevel === PermissionLevel.Read &&
            typeof checkMember === 'object' &&
            this.isUserManager(checkMember)
        ) {
            // Required for impersonation feature where both admin and user should have access
            return true;
        }

        const organizationPermissions = await this.getOrganizationPermissions(
            registration.organizationId,
        );

        if (organizationPermissions?.hasAccess(PermissionLevel.Full)) {
            return true;
        }

        // Non full admin logic
        if (registration.deactivatedAt || !registration.registeredAt) {
            if (!checkMember) {
                // We can't grant access to a member because of a deactivated registration - unless full permission
                return false;
            }

            // No full access: cannot access deactivated registrations
            if (permissionLevel !== PermissionLevel.Read) {
                // Not allowed to edit registrations that are deleted
                return false;
            }
        }

        const group = Registration.group.isLoaded(registration)
            ? ((registration as any).group as Group)
            : await this.getGroup(registration.groupId);
        if (!group || group.deletedAt) {
            return false;
        }

        // Without organization permissions, access can still be granted to national events through platform permissions
        if (await this.canAccessGroup(group, permissionLevel)) {
            return true;
        }

        if (!organizationPermissions) {
            return false;
        }

        if (
            permissionLevel === PermissionLevel.Read &&
            checkMember &&
            group.settings.implicitlyAllowViewRegistrations
        ) {
            // We can also view this registration if we have access to the member
            const members =
                checkMember === true
                    ? await Member.getBlobByIds(registration.memberId)
                    : [checkMember];

            if (members.length === 1) {
                if (await this.canAccessMember(members[0], permissionLevel)) {
                    return true;
                }
            }
        }

        return false;
    }

    /**
        Returns true if the user has full access to all resource ids in the provided resources map. The resource permissions in the map are ignored for now.
    */
    async hasFullAccessForOrganizationResources(
        organizationId: string,
        resources: Map<PermissionsResourceType, Map<string, ResourcePermissions>>,
    ): Promise<boolean> {
        const organizationPermissions = await this.getOrganizationPermissions(organizationId);

        if (!organizationPermissions) {
            return false;
        }

        for (const [resourceType, mapForType] of resources.entries()) {
            for (const resourceId of mapForType.keys()) {
                if (
                    organizationPermissions.hasResourceAccess(
                        resourceType,
                        resourceId,
                        PermissionLevel.Full,
                    )
                ) {
                    continue;
                }

                if (
                    resourceType === PermissionsResourceType.Events &&
                    (await this.canWriteOrganizationEvent(organizationId, resourceId))
                ) {
                    continue;
                }

                return false;
            }
        }

        return true;
    }

    /**
     * Write access to an event also grants full access to its registrations (see canAccessGroup).
     */
    private async canWriteOrganizationEvent(
        organizationId: string,
        eventId: string,
    ): Promise<boolean> {
        const event = await Event.getByID(eventId);
        if (!event || event.organizationId !== organizationId) {
            return false;
        }
        // A type has events in every period, but only gives access to who registered in the current one
        const isPeriodInUse = await this.isEventPeriodInUse(event);
        return await this.canAccessEvent(event, { throughType: isPeriodInUse });
    }

    async canAccessWebshop(
        webshop: { id: string; organizationId: string },
        permissionLevel: PermissionLevel = PermissionLevel.Read,
    ) {
        const organizationPermissions = await this.getOrganizationPermissions(
            webshop.organizationId,
        );

        if (!organizationPermissions) {
            return false;
        }

        if (
            organizationPermissions.hasResourceAccess(
                PermissionsResourceType.Webshops,
                webshop.id,
                permissionLevel,
            )
        ) {
            return true;
        }

        if (
            permissionLevel === PermissionLevel.Read &&
            organizationPermissions.hasResourceAccessRight(
                PermissionsResourceType.Webshops,
                webshop.id,
                AccessRight.WebshopScanTickets,
            )
        ) {
            return true;
        }

        return false;
    }

    async canAccessWebshopTickets(
        webshop: { id: string; organizationId: string },
        permissionLevel: PermissionLevel = PermissionLevel.Read,
    ) {
        if (!this.checkScope(webshop.organizationId)) {
            return false;
        }

        const organizationPermissions = await this.getOrganizationPermissions(
            webshop.organizationId,
        );

        if (!organizationPermissions) {
            return false;
        }

        if (
            organizationPermissions.hasResourceAccess(
                PermissionsResourceType.Webshops,
                webshop.id,
                permissionLevel,
            )
        ) {
            return true;
        }

        if (
            (permissionLevel === PermissionLevel.Read ||
                permissionLevel === PermissionLevel.Write) &&
            organizationPermissions.hasResourceAccessRight(
                PermissionsResourceType.Webshops,
                webshop.id,
                AccessRight.WebshopScanTickets,
            )
        ) {
            return true;
        }

        return false;
    }

    async canAccessOrder(
        webshop: { id: string; organizationId: string },
        permissionLevel: PermissionLevel = PermissionLevel.Read,
    ) {
        return await this.canAccessWebshop(webshop, permissionLevel);
    }

    async canAccessPayment(
        payment: Payment,
        permissionLevel: PermissionLevel = PermissionLevel.Read,
    ) {
        return await this.canAccessPayments([payment], permissionLevel);
    }

    async canAccessPayments(
        payments: Payment[],
        permissionLevel: PermissionLevel = PermissionLevel.Read,
    ) {
        for (const payment of payments) {
            if (!this.checkScope(payment.organizationId)) {
                // Invalid scope
                return false;
            }
        }

        if (payments.length === 0) {
            return false;
        }

        const organizationId = payments[0].organizationId;
        for (const item of payments) {
            if (item.organizationId !== organizationId) {
                // Cannot merge multiple organizations for now
                return false;
            }
        }

        // First try without queries
        if (!organizationId) {
            return this.hasPlatformFullAccess();
        }

        if (await this.canManagePayments(organizationId)) {
            return true;
        }

        const { balanceItems } = await Payment.loadBalanceItems(payments);

        if (balanceItems.length === 0) {
            return false;
        }
        return await this.canAccessBalanceItems(balanceItems, permissionLevel);
    }

    /**
     * Normally the balance items of a payment decide who can read it (see canAccessBalanceItems). Without balance items,
     * only the payer and the admins that manage the payments of the organization can read it.
     */
    async canReadPaymentWithoutBalanceItems(payment: Payment): Promise<boolean> {
        if (payment.payingUserId === this.user.id) {
            return true;
        }

        if (!payment.organizationId) {
            return this.hasPlatformFullAccess();
        }

        // The paying organization can read the payment from its own scope or from the scope of the receiving organization
        if (
            payment.payingOrganizationId &&
            (this.checkScope(payment.payingOrganizationId) ||
                this.checkScope(payment.organizationId))
        ) {
            if (await this.canManagePayments(payment.payingOrganizationId)) {
                return true;
            }
        }

        if (!this.checkScope(payment.organizationId)) {
            return false;
        }

        return await this.canManagePayments(payment.organizationId);
    }

    async canAccessBalanceItems(
        balanceItems: BalanceItem[],
        permissionLevel: PermissionLevel = PermissionLevel.Read,
        data?: {
            registrations: Registration[];
            orders: Order[];
        },
    ): Promise<boolean> {
        // The paying organization can view, but never change, balance items charged to it by another organization
        if (permissionLevel === PermissionLevel.Read) {
            for (const balanceItem of balanceItems) {
                if (
                    balanceItem.payingOrganizationId &&
                    (this.checkScope(balanceItem.payingOrganizationId) ||
                        this.checkScope(balanceItem.organizationId))
                ) {
                    if (await this.canManagePayments(balanceItem.payingOrganizationId)) {
                        return true;
                    }
                }
            }
        }

        for (const balanceItem of balanceItems) {
            if (!this.checkScope(balanceItem.organizationId)) {
                // Invalid scope
                return false;
            }
        }

        if (balanceItems.length === 0) {
            // Nothing that can grant access
            return false;
        }

        const organizationId = balanceItems[0].organizationId;
        for (const item of balanceItems) {
            if (item.organizationId !== organizationId) {
                // Cannot merge multiple organizations for now
                return false;
            }
        }

        // First try without queries
        if (await this.canManagePayments(organizationId)) {
            return true;
        }

        if (permissionLevel !== PermissionLevel.Read && balanceItems.length > 1) {
            // Reading a payment is allowed when one of its items is accessible, but changing it (manual payments,
            // reallocations, refunds) requires access to every item
            const allData = data ?? (await Payment.loadBalanceItemRelations(balanceItems));

            for (const balanceItem of balanceItems) {
                const itemData = {
                    registrations: allData.registrations.filter(
                        (r) => r.id === balanceItem.registrationId,
                    ),
                    orders: allData.orders.filter((o) => o.id === balanceItem.orderId),
                };

                if (!(await this.canAccessBalanceItems([balanceItem], permissionLevel, itemData))) {
                    return false;
                }
            }
            return true;
        }

        if (permissionLevel === PermissionLevel.Read) {
            for (const balanceItem of balanceItems) {
                if (balanceItem.userId === this.user.id) {
                    return true;
                }
            }
        }

        // Slight optimization possible here
        const { registrations, orders } =
            data ??
            (this.user.permissions || permissionLevel === PermissionLevel.Read
                ? await Payment.loadBalanceItemRelations(balanceItems)
                : { registrations: [], orders: [] });

        if (this.user.permissions) {
            // We grant permission for a whole payment when the user has at least permission for a part of that payment.
            const webshopCache: Map<string, Webshop> = new Map();

            for (const order of orders) {
                const webshop =
                    webshopCache.get(order.webshopId) ?? (await Webshop.getByID(order.webshopId));
                if (webshop) {
                    webshopCache.set(order.webshopId, webshop);

                    if (await this.canAccessWebshop(webshop, permissionLevel)) {
                        return true;
                    }
                }
            }

            for (const registration of registrations) {
                if (await this.canAccessRegistration(registration, permissionLevel)) {
                    return true;
                }
            }

            const seenMemberIds = new Set<string>();

            for (const balanceItem of balanceItems) {
                if (!balanceItem.memberId || seenMemberIds.has(balanceItem.memberId)) continue;
                seenMemberIds.add(balanceItem.memberId);
                const member = await Member.getByIdWithUsersAndRegistrations(balanceItem.memberId);
                if (member && (await this.hasFinancialMemberAccess(member, permissionLevel))) {
                    return true;
                }
            }
        }

        if (permissionLevel === PermissionLevel.Read) {
            // Check members
            const userMembers = await Member.getMembersWithRegistrationForUser(this.user);
            for (const member of userMembers) {
                if (balanceItems.find((m) => m.memberId === member.id)) {
                    return true;
                }
            }
        }

        return false;
    }

    async canAccessDocumentTemplate(
        documentTemplate: { organizationId: string },
        _: PermissionLevel = PermissionLevel.Read,
    ) {
        if (!this.checkScope(documentTemplate.organizationId)) {
            return false;
        }

        return await this.hasFullAccess(documentTemplate.organizationId);
    }

    async canAccessDocument(document: Document, level: PermissionLevel = PermissionLevel.Read) {
        if (!this.checkScope(document.organizationId)) {
            return false;
        }

        if (await this.hasFullAccess(document.organizationId)) {
            return true;
        }

        if (level === PermissionLevel.Read && document.memberId) {
            const members = await Member.getMembersWithRegistrationForUser(this.user);

            if (members.find((m) => m.id == document.memberId)) {
                // Hide draft documents for members
                const template = await DocumentTemplate.getByID(document.templateId);
                return template?.isDocumentVisibleToMembers(document) ?? false;
            }
        }

        return false;
    }

    async canAccessUser(user: User, level: PermissionLevel = PermissionLevel.Read) {
        // Write = edit email, name
        // full = edit permissions
        if (
            user.id === this.user.id &&
            (level === PermissionLevel.Read || level === PermissionLevel.Write)
        ) {
            return true;
        }

        if (!this.checkScope(user.organizationId)) {
            return false;
        }

        if (level !== PermissionLevel.Read) {
            if (!(await this.coversPermissionsOf(user))) {
                return false;
            }
        }

        if (!user.organizationId) {
            if (this.hasPlatformFullAccess()) {
                return true;
            }

            // Check if this user has permissions for the current scoped organization
            if (this.organization && (await this.hasFullAccess(this.organization.id))) {
                if (
                    user.permissions?.forOrganization(
                        this.organization,
                        this.platform,
                        user.email,
                        { inheritFromPlatform: false },
                    )
                ) {
                    return true;
                }
            }

            return false;
        }

        return await this.canManageAdmins(user.organizationId);
    }

    async canImpersonate(user: User): Promise<boolean> {
        // API keys are machine credentials and the system user is nobody: neither is an
        // account you can look through.
        if (this.user.isApiUser || user.isApiUser || user.isSystemUser) {
            return false;
        }

        if (user.id === this.user.id) {
            return false;
        }

        if (!this.checkScope(user.organizationId)) {
            return false;
        }

        if (!(await this.coversPermissionsOf(user))) {
            return false;
        }

        // An impersonated session sees and edits every member of the user, so the user has to be ours through at
        // least one of them. Permissions alone are not enough: any full admin can hand those out (CreateAdmin).
        const relation = await this.getMemberRelation(user);
        if (relation.managesSome === false || !relation.coversResponsibilities) {
            return false;
        }

        if (await this.canAccessUser(user, PermissionLevel.Full)) {
            // Works for admins only, so we need the next checks too
            return true;
        }

        // For impersonating non-admins - organization mode
        if (user.organizationId) {
            return await this.hasFullAccess(user.organizationId);
        }

        // For impersonating non-admins - platform mode
        return relation.managesSome === true;
    }

    /**
     * How this user relates to the members of the given user.
     *
     * `managesSome`: full access to the organization of at least one member or registration, null when the user
     * has no members. Registrations at other organizations don't block: access to a member is per organization,
     * and a member without registrations belongs to nobody yet.
     *
     * `coversResponsibilities`: every responsibility held by one of those members is in an organization this user fully
     * controls. A user manager can add email addresses to a member, and whoever signs in with such an address
     * inherits the responsibility's permissions, so looking through the user would hand those out.
     */
    private async getMemberRelation(
        user: User,
    ): Promise<{ managesSome: boolean | null; coversResponsibilities: boolean }> {
        if (this.hasPlatformFullAccess()) {
            return { managesSome: true, coversResponsibilities: true };
        }

        const members = await Member.getMembersWithRegistrationForUser(user);

        if (members.length === 0) {
            return { managesSome: null, coversResponsibilities: true };
        }

        const hasFullAccessSafe = async (organizationId: string) => {
            try {
                return await this.hasFullAccess(organizationId);
            } catch (e) {
                // An organization that no longer exists cannot be judged, so don't allow it
                const body = 'Could not check member access for organization';
                if (shouldReportError(e)) {
                    void reportException({
                        error: e,
                        boundary: 'backend.permissions.check_member_access',
                        logger,
                        body,
                    });
                } else {
                    logger.emit({ severityNumber: SeverityNumber.WARN, body });
                }
                return false;
            }
        };

        // In platform mode a member is only bound to an organization through its registrations, so a parent whose
        // children have no registration anywhere is nobody's yet
        let managesSome = false;
        for (const organizationId of Formatter.uniqueArray(
            members.flatMap((m) => [
                m.organizationId,
                ...m.registrations.map((r) => r.organizationId),
            ]),
        )) {
            if (await hasFullAccessSafe(organizationId)) {
                managesSome = true;
                break;
            }
        }

        const coversResponsibilities = await this.coversResponsibilities(
            await this.getResponsibilitiesForMembers(members.map((m) => m.id)),
        );

        return { managesSome, coversResponsibilities };
    }

    /**
     * Whether every responsibility in the list is in an organization this user fully controls (platform-level ones
     * require platform full access).
     */
    private async coversResponsibilities(
        responsibilities: { organizationId: string | null }[],
    ): Promise<boolean> {
        for (const { organizationId } of responsibilities) {
            if (organizationId === null) {
                if (!this.hasPlatformFullAccess()) {
                    return false;
                }

                continue;
            }

            try {
                if (!(await this.hasFullAccess(organizationId))) {
                    return false;
                }
            } catch (e) {
                // An organization that no longer exists cannot be judged, so don't allow it
                const body = 'Could not check responsibility coverage for organization';
                if (shouldReportError(e)) {
                    void reportException({
                        error: e,
                        boundary: 'backend.permissions.check_responsibility_coverage',
                        logger,
                        body,
                    });
                } else {
                    logger.emit({ severityNumber: SeverityNumber.WARN, body });
                }
                return false;
            }
        }

        return true;
    }

    /**
     * Whether this user may open a private file that the given user uploaded.
     *
     * Only the administrators that manage a user can read the files they uploaded. A user is not bound to an
     * organization in platform mode, so the organizations of their members decide who that is - the same way
     * impersonation is decided (see canImpersonate).
     */
    async canDownloadFileOfUser(user: User): Promise<boolean> {
        if (user.id === this.user.id) {
            return true;
        }

        if (!this.checkScope(user.organizationId)) {
            return false;
        }

        // The user has to be ours through at least one of their members, like for impersonation
        const relation = await this.getMemberRelation(user);
        if (relation.managesSome === false) {
            return false;
        }

        if (await this.canAccessUser(user, PermissionLevel.Full)) {
            // Works for admins only, so we need the next checks too
            return true;
        }

        if (user.organizationId) {
            return await this.hasFullAccess(user.organizationId);
        }

        return relation.managesSome === true;
    }

    /**
     * Whether every permission of the given user is also held by this user.
     *
     * An impersonated session presents the frontend with the permissions of the account it
     * views, so an administrator may only step into an account that cannot do more than
     * they can themselves.
     */
    async coversPermissionsOf(user: User): Promise<boolean> {
        const permissions = user.permissions;

        if (!permissions) {
            return true;
        }

        if (this.hasPlatformFullAccess()) {
            return true;
        }

        if (
            permissions.globalPermissions &&
            !permissions.globalPermissions.isEmpty &&
            !this.hasPlatformFullAccess()
        ) {
            return false;
        }

        for (const [
            organizationId,
            organizationPermissions,
        ] of permissions.organizationPermissions) {
            if (organizationPermissions.isEmpty) {
                continue;
            }

            try {
                if (!(await this.hasFullAccess(organizationId))) {
                    return false;
                }
            } catch (e) {
                // An organization that no longer exists cannot be judged, so don't allow it
                const body = 'Could not check permissions coverage for organization';
                if (shouldReportError(e)) {
                    void reportException({
                        error: e,
                        boundary: 'backend.permissions.check_permission_coverage',
                        logger,
                        body,
                    });
                } else {
                    logger.emit({ severityNumber: SeverityNumber.WARN, body });
                }
                return false;
            }
        }

        return true;
    }

    async canEditUserName(user: User) {
        if (user.hasAccount() && !user.hasPasswordBasedAccount()) {
            // SSO-managed
            return false;
        }

        if (user.id === this.user.id) {
            return true;
        }

        if (!this.checkScope(user.organizationId)) {
            return false;
        }

        if (await this.coversPermissionsOf(user)) {
            return true;
        }

        return false;
    }

    /**
     * The email address is the credential of an account: whoever controls it can reset the password. Nobody
     * changes it for someone else, not even an administrator who covers all of that user's permissions.
     */
    async canEditUserEmail(user: User): Promise<boolean> {
        if (user.hasAccount() && !user.hasPasswordBasedAccount()) {
            // SSO-managed
            return false;
        }

        return user.id === this.user.id;
    }

    private async getResponsibilitiesForMembers(memberIds: string[]) {
        return await MemberResponsibilityRecord.select()
            .where('memberId', memberIds)
            .where(SQL.where('endDate', null).or('endDate', '>', new Date()))
            .fetch();
    }

    async canEditMemberEmailAddresses(
        member: MemberWithUsers,
        responsibilities?: { organizationId: string | null }[],
    ) {
        if (member.users.some((u) => u.id === this.user.id)) return true;

        if (!responsibilities) {
            responsibilities = await this.getResponsibilitiesForMembers([member.id]);
        }

        return await this.coversResponsibilities(responsibilities);
    }

    /**
     * Whether the new details add a phone number the security code of the member can be sent to. Compared after
     * normalisation, because the frontend reformats a number on every save.
     */
    addsSecurityCodePhoneNumbers(oldDetails: MemberDetails, newDetails: MemberDetails): boolean {
        const defaultCountry = oldDetails.address?.country ?? this.organization?.address?.country;
        const normalize = (phone: string) => {
            try {
                return SMSService.toE164(phone, defaultCountry);
            } catch {
                return phone.replace(/\s/g, '');
            }
        };

        const existingPhones = oldDetails.getPhoneNumbersForVerification().map(normalize);
        return newDetails
            .getPhoneNumbersForVerification()
            .some((phone) => !existingPhones.includes(normalize(phone)));
    }

    async canAccessEmailTemplate(
        template: EmailTemplate,
        level: PermissionLevel = PermissionLevel.Read,
    ): Promise<boolean> {
        if (level === PermissionLevel.Read && !EmailTemplateStruct.isSavedEmail(template.type)) {
            if (template.organizationId === null) {
                // Public templates

                return EmailTemplateStruct.allowPlatformLevel(template.type, this.platform);
            }

            if (!(await this.canReadEmailTemplates(template.organizationId))) {
                return false;
            }

            if (!this.organization) {
                const org = await this.getOrganization(template.organizationId);
                return EmailTemplateStruct.allowOrganizationLevel(
                    template.type,
                    org,
                    this.platform,
                );
            }

            return EmailTemplateStruct.allowOrganizationLevel(
                template.type,
                this.organization,
                this.platform,
            );
        }

        // Note: if the template has an organizationId of null, everyone can access it, but only for reading
        // that is why we only check the scope afterwards
        if (!this.checkScope(template.organizationId)) {
            return false;
        }

        if (!template.organizationId) {
            return (
                this.hasPlatformFullAccess() ||
                !!this.platformPermissions?.hasAccessRight(AccessRight.ManageEmailTemplates)
            );
        }

        if (await this.hasFullAccess(template.organizationId)) {
            return true;
        }

        if (template.webshopId) {
            const webshop = await this.getWebshop(template.webshopId);
            if (!webshop || !(await this.canAccessWebshop(webshop, PermissionLevel.Full))) {
                return false;
            }

            return true;
        }

        if (template.groupId) {
            const group = await this.getGroup(template.groupId);
            if (!group || !(await this.canAccessGroup(group, PermissionLevel.Full))) {
                return false;
            }

            return true;
        }

        const o = await this.getOrganizationPermissions(template.organizationId);
        if (o && o.hasAccessRight(AccessRight.ManageEmailTemplates)) {
            return true;
        }

        return false;
    }

    async canLinkBalanceItemToUser(balanceItem: BalanceItem, linkingUser: User) {
        if (!this.checkScope(linkingUser.organizationId)) {
            return false;
        }

        if (!this.checkScope(balanceItem.organizationId)) {
            return false;
        }

        if (!(await this.canManagePayments(balanceItem.organizationId))) {
            return false;
        }

        if (linkingUser.organizationId) {
            return true;
        }

        // A platform user is not tied to this organization, and linking the user gives access to its contact details
        if (await this.canAccessUser(linkingUser)) {
            return true;
        }

        return await ReceivableBalanceService.isChargedByOrganization(
            balanceItem.organizationId,
            ReceivableBalanceType.user,
            linkingUser.id,
        );
    }

    async canLinkBalanceItemToMember(member: MemberWithUsersAndRegistrations) {
        if (!this.checkScope(member.organizationId)) {
            return false;
        }

        if (member.organizationId) {
            if (await this.canManagePayments(member.organizationId)) {
                return true;
            }
        } else {
            const organizationIds = Formatter.uniqueArray(
                member.registrations.map((r) => r.organizationId),
            );
            for (const organizationId of organizationIds) {
                if (!this.checkScope(organizationId)) {
                    // Rights in another organization do not count for the organization that is charging
                    continue;
                }

                if (await this.canManagePayments(organizationId)) {
                    return true;
                }
            }
        }

        if (await this.hasFinancialMemberAccess(member, PermissionLevel.Write)) {
            return true;
        }

        return false;
    }

    async canManageFinances(organizationId: string) {
        const organizationPermissions = await this.getOrganizationPermissions(organizationId);

        if (!organizationPermissions) {
            return false;
        }

        return organizationPermissions.hasAccessRight(AccessRight.OrganizationFinanceDirector);
    }

    /**
     * A receivable balance contains the name and contact details of its object (member, user or organization),
     * so that object needs a relation with the organization of the balance.
     */
    async canAccessReceivableBalance(balance: CachedBalance): Promise<boolean> {
        if (!this.checkScope(balance.organizationId)) {
            return false;
        }

        if (await this.canManageFinances(balance.organizationId)) {
            if (balance.existsInDatabase) {
                // Listed in the receivable balances of the organization
                return true;
            }

            if (
                await ReceivableBalanceService.isChargedByOrganization(
                    balance.organizationId,
                    balance.objectType,
                    balance.objectId,
                )
            ) {
                return true;
            }
        }

        // Members can be opened without a balance, but only by someone who can access the member
        let memberId: string;
        if (balance.objectType === ReceivableBalanceType.member) {
            memberId = balance.objectId;
        } else if (balance.objectType === ReceivableBalanceType.registration) {
            const registration = await Registration.getByID(balance.objectId);
            if (!registration || registration.organizationId !== balance.organizationId) {
                return false;
            }
            memberId = registration.memberId;
        } else {
            return false;
        }

        const member = await Member.getByIdWithUsersAndRegistrations(memberId);
        if (!member) {
            return false;
        }

        return await this.hasFinancialMemberAccess(
            member,
            PermissionLevel.Read,
            balance.organizationId,
        );
    }

    /**
     * Mainly for transfer payment management
     */
    async canManagePayments(organizationId: string) {
        const organizationPermissions = await this.getOrganizationPermissions(organizationId);

        if (!organizationPermissions) {
            return false;
        }

        return (
            !!organizationPermissions &&
            (organizationPermissions.hasAccessRight(AccessRight.OrganizationManagePayments) ||
                organizationPermissions.hasAccessRight(AccessRight.OrganizationFinanceDirector))
        );
    }

    /**
     * The selling organization can view its debtors' mandates so it can block them.
     */
    async canViewPaymentMandates({
        payingOrganizationId,
        sellingOrganizationId,
    }: {
        payingOrganizationId: string;
        sellingOrganizationId: string;
    }) {
        return (
            (await this.canManageFinances(payingOrganizationId)) ||
            (await this.canManagePayments(sellingOrganizationId))
        );
    }

    async canCreateWebshops(organizationId: string) {
        const organizationPermissions = await this.getOrganizationPermissions(organizationId);

        if (!organizationPermissions) {
            return false;
        }

        return (
            !!organizationPermissions &&
            organizationPermissions.hasAccessRight(AccessRight.OrganizationCreateWebshops)
        );
    }

    async canManagePaymentAccounts(
        organizationId: string,
        level: PermissionLevel = PermissionLevel.Read,
    ) {
        if (level === PermissionLevel.Read) {
            return await this.hasSomeAccess(organizationId);
        }

        return await this.canManageFinances(organizationId);
    }

    async canActivatePackages(organizationId: string) {
        return this.canManageFinances(organizationId);
    }

    async canDeactivatePackages(organizationId: string) {
        return this.canManageFinances(organizationId);
    }

    async canManageDocuments(organizationId: string, _: PermissionLevel = PermissionLevel.Read) {
        const organizationPermissions = await this.getOrganizationPermissions(organizationId);

        if (!organizationPermissions) {
            return false;
        }

        return this.hasFullAccess(organizationId);
    }

    async canAccessEmailBounces(organizationId: string | null) {
        if (organizationId) {
            return this.hasSomeAccess(organizationId);
        }
        return this.hasSomePlatformAccess();
    }

    async canSendEmails(organizationId: Organization | string | null) {
        if (organizationId) {
            return (
                (
                    await this.getOrganizationPermissions(organizationId)
                )?.hasAccessRightForSomeResourceOfType(
                    PermissionsResourceType.Senders,
                    AccessRight.SendMessages,
                ) ?? false
            );
        }
        return (
            this.platformPermissions?.hasAccessRightForSomeResourceOfType(
                PermissionsResourceType.Senders,
                AccessRight.SendMessages,
            ) ?? false
        );
    }

    /**
     * Fast check if this user can read at least one email in the system.
     */
    async canReadEmails(organizationId: Organization | string | null) {
        if (await this.canSendEmails(organizationId)) {
            // A user can reads its own emails, so they can read.
            return true;
        }
        if (organizationId) {
            return (
                (
                    await this.getOrganizationPermissions(organizationId)
                )?.hasAccessForSomeResourceOfType(
                    PermissionsResourceType.Senders,
                    PermissionLevel.Read,
                ) ?? false
            );
        }
        return (
            this.platformPermissions?.hasAccessForSomeResourceOfType(
                PermissionsResourceType.Senders,
                PermissionLevel.Read,
            ) ?? false
        );
    }

    async canReadAllEmails(
        organizationId: Organization | string | null,
        senderId: string = PermissionsResourceKey.All,
    ): Promise<boolean> {
        if (organizationId) {
            return (
                (await this.getOrganizationPermissions(organizationId))?.hasResourceAccess(
                    PermissionsResourceType.Senders,
                    senderId,
                    PermissionLevel.Read,
                ) ?? false
            );
        }
        return (
            this.platformPermissions?.hasResourceAccess(
                PermissionsResourceType.Senders,
                senderId,
                PermissionLevel.Read,
            ) ?? false
        );
    }

    async canAccessEmail(
        email: Email,
        level: PermissionLevel = PermissionLevel.Read,
    ): Promise<boolean> {
        if (!this.checkScope(email.organizationId)) {
            return false;
        }

        if (email.deletedAt) {
            return false;
        }

        if (email.userId === this.user.id) {
            // User can always read their own emails
            // Note; for sending we'll always need to use 'canSendEmailsFrom' externally
            return true;
        }

        if (email.organizationId) {
            const organizationPermissions = await this.getOrganizationPermissions(
                email.organizationId,
            );
            if (!organizationPermissions) {
                return false;
            }
            if (!email.senderId) {
                return organizationPermissions.hasResourceAccess(
                    PermissionsResourceType.Senders,
                    PermissionsResourceKey.All,
                    level,
                );
            }
            return organizationPermissions.hasResourceAccess(
                PermissionsResourceType.Senders,
                email.senderId,
                level,
            );
        }

        // Platform email
        const platformPermissions = this.platformPermissions;
        if (!platformPermissions) {
            return false;
        }
        if (!email.senderId) {
            return platformPermissions.hasResourceAccess(
                PermissionsResourceType.Senders,
                PermissionsResourceKey.All,
                level,
            );
        }
        return platformPermissions.hasResourceAccess(
            PermissionsResourceType.Senders,
            email.senderId,
            level,
        );
    }

    async canSendEmail(email: Email): Promise<boolean> {
        if (email.senderId) {
            return await this.canSendEmailsFrom(email.organizationId, email.senderId);
        }
        return await this.canSendEmails(email.organizationId);
    }

    async canSendEmailsFrom(
        organizationId: Organization | string | null,
        senderId: string,
    ): Promise<boolean> {
        if (organizationId) {
            return (
                (await this.getOrganizationPermissions(organizationId))?.hasResourceAccessRight(
                    PermissionsResourceType.Senders,
                    senderId,
                    AccessRight.SendMessages,
                ) ?? false
            );
        }
        return (
            this.platformPermissions?.hasResourceAccessRight(
                PermissionsResourceType.Senders,
                senderId,
                AccessRight.SendMessages,
            ) ?? false
        );
    }

    async canReadEmailTemplates(organizationId: string) {
        if (!(await this.hasSomeAccess(organizationId)) && !this.hasSomePlatformAccess()) {
            return false;
        }

        return true;
    }

    async canCreateGroupInCategory(organizationId: string, category: GroupCategory) {
        const organizationPermissions = await this.getOrganizationPermissions(organizationId);

        if (!organizationPermissions) {
            return false;
        }

        if (
            organizationPermissions.hasResourceAccessRight(
                PermissionsResourceType.GroupCategories,
                category.id,
                AccessRight.OrganizationCreateGroups,
            )
        ) {
            return true;
        }

        // Check parents
        const organization = await this.getOrganization(organizationId);
        const organizationPeriod = await this.getOrganizationPeriod(
            organization,
            organization.periodId,
        );
        const parentCategories = organizationPeriod
            ? category.getParentCategories(organizationPeriod.settings.categories)
            : [];

        for (const parentCategory of parentCategories) {
            if (
                organizationPermissions.hasResourceAccessRight(
                    PermissionsResourceType.GroupCategories,
                    parentCategory.id,
                    AccessRight.OrganizationCreateGroups,
                )
            ) {
                return true;
            }
        }

        return false;
    }

    canUpload(data: { private: boolean }) {
        if (data.private) {
            return true;
        }
        return !!this.user.permissions;
    }

    canManageOrganizationDomain(organizationId: string) {
        return this.hasFullAccess(organizationId);
    }

    canManageSSOSettings(organizationId: string | null) {
        if (!organizationId) {
            return this.hasPlatformFullAccess();
        }
        return this.hasFullAccess(organizationId);
    }

    async canManageOrganizationSettings(organizationId: string) {
        return this.hasFullAccess(organizationId);
    }

    /**
     * Use this as a circuit breaker to avoid queries for non-admin users
     */
    async hasSomeAccess(organizationOrId: string | Organization): Promise<boolean> {
        const organizationPermissions = await this.getOrganizationPermissions(organizationOrId);
        return !!organizationPermissions && !organizationPermissions.isEmpty;
    }

    /**
     * Use this as a circuit breaker to avoid queries for non-admin users
     */
    async hasSomeUnloadedAccess(organizationOrId: string | Organization): Promise<boolean> {
        const unloadedPermissions = this.getUnloadedOrganizationPermissions(organizationOrId);
        return !!unloadedPermissions && !unloadedPermissions.isEmpty;
    }

    hasSomeUnloadedPlatformAccess(): boolean {
        const unloadedPermissions = this.getUnloadedPlatformPermissions();
        return !!unloadedPermissions && !unloadedPermissions.isEmpty;
    }

    async canManageAdmins(organizationId: string) {
        return !this.user.isApiUser && (await this.hasFullAccess(organizationId));
    }

    async canReviewEventNotification(eventNotification: { organizationId: string }) {
        if (!this.checkScope(eventNotification.organizationId)) {
            return false;
        }

        const organizationPermissions = await this.getOrganizationPermissions(
            eventNotification.organizationId,
        );

        if (!organizationPermissions) {
            return false;
        }

        if (
            organizationPermissions.hasAccessRight(
                AccessRight.OrganizationEventNotificationReviewer,
            )
        ) {
            return true;
        }
        return false;
    }

    async hasFullAccess(
        organizationId: string | Organization,
        level = PermissionLevel.Full,
    ): Promise<boolean> {
        const organizationPermissions = await this.getOrganizationPermissions(organizationId);

        if (!organizationPermissions) {
            return false;
        }

        return !!organizationPermissions && organizationPermissions.hasAccess(level);
    }

    isUserManager(member: MemberWithUsers) {
        return !!member.users.find((u) => u.id === this.user.id);
    }

    /**
     * Return a list of RecordSettings the current user can view or edit
     */
    async hasFinancialMemberAccess(
        member: MemberWithUsersAndRegistrations,
        level: PermissionLevel = PermissionLevel.Read,
        organizationId?: string,
    ): Promise<boolean> {
        const isUserManager = this.isUserManager(member);

        if (isUserManager && level === PermissionLevel.Read) {
            return true;
        }

        // If you can't read the member, you can't have financial access
        if (!(await this.canAccessMember(member, PermissionLevel.Read))) {
            return false;
        }

        // Temporary access
        if (hasTemporaryMemberAccess(this.user.id, member.id, level)) {
            return true;
        }

        // First list all organizations this member is part of
        const organizations: Organization[] = [];

        if (member.organizationId) {
            if (this.checkScope(member.organizationId)) {
                organizations.push(await this.getOrganization(member.organizationId));
            }
        } else {
            if (organizationId) {
                if (this.checkScope(organizationId)) {
                    organizations.push(await this.getOrganization(organizationId));
                }
            } else {
                for (const registration of member.registrations) {
                    if (this.checkScope(registration.organizationId)) {
                        if (!organizations.find((o) => o.id === registration.organizationId)) {
                            organizations.push(
                                await this.getOrganization(registration.organizationId),
                            );
                        }
                    }
                }
            }
        }

        // Loop all organizations.
        for (const organization of organizations) {
            const permissions = await this.getOrganizationPermissions(organization);
            if (!permissions) {
                continue;
            }

            if (isUserManager) {
                // Requirements are higher: you need financial access to write your own financial
                // data changes
                if (permissions.hasAccessRight(AccessRight.OrganizationManagePayments)) {
                    return true;
                }
                continue;
            }

            if (
                permissions.hasAccessRight(
                    level === PermissionLevel.Read
                        ? AccessRight.MemberReadFinancialData
                        : AccessRight.MemberWriteFinancialData,
                )
            ) {
                return true;
            }
        }

        // Platform data
        const platformPermissions = this.platformPermissions;
        if (platformPermissions) {
            if (isUserManager) {
                // Requirements are higher: you need financial access to write your own financial
                // data changes
                if (platformPermissions.hasAccessRight(AccessRight.OrganizationManagePayments)) {
                    return true;
                }
            } else {
                if (
                    platformPermissions.hasAccessRight(
                        level === PermissionLevel.Read
                            ? AccessRight.MemberReadFinancialData
                            : AccessRight.MemberWriteFinancialData,
                    )
                ) {
                    return true;
                }
            }
        }

        return false;
    }

    /**
     * Financial read access for the current scope. List endpoints use this instead of
     * hasFinancialMemberAccess, because they cannot check every member of the list individually.
     */
    async hasFinancialScopeAccess(): Promise<boolean> {
        if (!this.organization) {
            return this.hasPlatformFullAccess();
        }

        const permissions = await this.getOrganizationPermissions(this.organization);
        return permissions?.hasAccessRight(AccessRight.MemberReadFinancialData) ?? false;
    }

    /**
     * Return a list of RecordSettings the current user can view or edit
     */
    async hasNRNAccess(
        member: MemberWithUsersAndRegistrations,
        level: PermissionLevel = PermissionLevel.Read,
    ): Promise<boolean> {
        const isUserManager = this.isUserManager(member);

        if (isUserManager) {
            return true;
        }

        if (!(await this.canAccessMember(member, level))) {
            return false;
        }

        if (hasTemporaryMemberAccess(this.user.id, member.id, PermissionLevel.Full)) {
            return true;
        }

        return await this.hasMemberAccessRight(member, AccessRight.MemberManageNRN);
    }

    /**
     * Whether the user holds an access right for this member, through any organization the member is part of or
     * through the platform.
     *
     * An access right the platform granted for an organization tag arrives on that organization's permissions,
     * so both have to be asked.
     */
    private async hasMemberAccessRight(
        member: MemberWithUsersAndRegistrations,
        right: AccessRight,
    ): Promise<boolean> {
        const organizations: Organization[] = [];

        if (member.organizationId) {
            if (this.checkScope(member.organizationId)) {
                organizations.push(await this.getOrganization(member.organizationId));
            }
        }

        for (const registration of member.registrations) {
            if (this.checkScope(registration.organizationId)) {
                if (!organizations.find((o) => o.id === registration.organizationId)) {
                    organizations.push(await this.getOrganization(registration.organizationId));
                }
            }
        }

        for (const organization of organizations) {
            const permissions = await this.getOrganizationPermissions(organization);

            if (permissions?.hasAccessRight(right)) {
                return true;
            }
        }

        return this.platformPermissions?.hasAccessRight(right) ?? false;
    }

    /**
     * Whether the user may record a review decision on this member's delivered extract, and read the document
     * and the audit trail it rests on.
     *
     * In platform mode only the platform grants `MemberReviewJudicialRecord` for every member it may read: a
     * review binds every organization the member is registered in, so the right is not taken from an
     * organization role, nor from a grant for an organization tag. In organization mode it comes from the
     * organization's own permissions, and its full admins hold it. Deliberately not `isUserManager`, unlike
     * every other member right: a member and their parents are the last people who should decide whether their
     * own extract is acceptable.
     */
    async canReviewJudicialRecord(member: MemberWithUsersAndRegistrations): Promise<boolean> {
        if (!this.user.permissions) {
            return false;
        }

        if (!(await this.canAccessMember(member, PermissionLevel.Read))) {
            return false;
        }

        if (STAMHOOFD.userMode === 'platform') {
            return (
                this.platformPermissions?.hasAccessRight(AccessRight.MemberReviewJudicialRecord) ??
                false
            );
        }

        return await this.hasMemberAccessRight(member, AccessRight.MemberReviewJudicialRecord);
    }

    /**
     * Whether the user may review delivered extracts in the current scope, which is what lists them.
     *
     * The same split as `canReviewJudicialRecord`: in platform mode only a right of the platform itself counts.
     */
    hasJudicialRecordReviewScopeAccess(): boolean {
        if (!this.user.permissions) {
            return false;
        }

        if (STAMHOOFD.userMode === 'platform' || !this.organization) {
            return (
                this.platformPermissions?.hasAccessRight(AccessRight.MemberReviewJudicialRecord) ??
                false
            );
        }

        return (
            this.user.permissions
                .forOrganization(this.organization, this.platform, this.user.email)
                ?.hasAccessRight(AccessRight.MemberReviewJudicialRecord) ?? false
        );
    }

    /**
     * Whether the user may read this member's judicial record status: through the permissions of an
     * organization the member is part of, or through a right the platform granted for every member.
     */
    async canViewJudicialRecordStatus(member: MemberWithUsersAndRegistrations): Promise<boolean> {
        if (!this.user.permissions) {
            return false;
        }

        if (!(await this.canAccessMember(member, PermissionLevel.Read))) {
            return false;
        }

        return await this.hasMemberAccessRight(member, AccessRight.MemberViewJudicialRecord);
    }

    /**
     * Whether the user may read the judicial record status of the members in the current scope.
     *
     * Lists, counts and exports ask this instead of `canViewJudicialRecordStatus`, because filtering or exporting
     * on the status reveals it for every member in the result. Synchronous: the organization in scope is already
     * loaded, so an export can decide its columns before it fetches anything.
     *
     * A right the platform granted for every member also holds inside an organization: `forOrganization` carries
     * the platform's own rights onto the organization's permissions.
     */
    hasJudicialRecordStatusScopeAccess(): boolean {
        if (!this.user.permissions) {
            return false;
        }

        const permissions = this.organization
            ? this.user.permissions.forOrganization(
                  this.organization,
                  this.platform,
                  this.user.email,
              )
            : this.platformPermissions;

        return permissions?.hasAccessRight(AccessRight.MemberViewJudicialRecord) ?? false;
    }

    /**
     * Whether the user may deliver an extract for this member.
     *
     * The same right that reads the status, rather than the review right: delivering decides nothing, because
     * the automatic checks settle the outcome and a document that is not a genuine extract fails them. Someone
     * who may not read the status has no reason to hand one in either - they could not see what came of it.
     */
    async canDeliverJudicialRecordFor(member: MemberWithUsersAndRegistrations): Promise<boolean> {
        if (this.isUserManager(member)) {
            return true;
        }

        return await this.canViewJudicialRecordStatus(member);
    }

    private async getSingleRecord(id: string): Promise<RecordCacheEntry | null> {
        // For userMode organization the records should not be cached
        if (STAMHOOFD.userMode === 'organization') {
            if (this.organization) {
                for (const recordCategory of this.organization.meta.recordsConfiguration
                    .recordCategories) {
                    for (const record of recordCategory.getAllRecords()) {
                        if (id === record.id) {
                            return {
                                record,
                                rootCategoryId: recordCategory.id,
                                organizationId: this.organization.id,
                            };
                        }
                    }
                }
                return null;
            }
            // should never get called if no organization
            void reportException({
                error: new Error('Record lookup was called without an organization'),
                boundary: 'backend.permissions.record_without_organization',
                logger,
                body: 'getRecord called without an organization',
            });
            return null;
        }

        return MemberRecordStore.getRecord(id);
    }

    async canFilterMembersOnRecordId(
        recordId: string,
    ): Promise<
        | { canAccess: false; record: RecordSettings | null }
        | { canAccess: true; record: RecordSettings }
    > {
        const record = await this.getSingleRecord(recordId);
        if (!record) {
            return {
                canAccess: false,
                record: null,
            };
        }

        if (!this.checkScope(record.organizationId)) {
            return {
                canAccess: false,
                record: record.record,
            };
        }

        if (!this.user.permissions) {
            return {
                canAccess: false,
                record: record.record,
            };
        }

        if (record.organizationId) {
            const organizationPermissions = await this.getOrganizationPermissions(
                record.organizationId,
            );
            if (
                organizationPermissions &&
                organizationPermissions.hasResourceAccess(
                    PermissionsResourceType.RecordCategories,
                    record.rootCategoryId,
                    PermissionLevel.Read,
                )
            ) {
                return {
                    canAccess: true,
                    record: record.record,
                };
            }
        } else {
            // ONLY check current scoped organization
            if (this.organization) {
                const organizationPermissions = await this.getOrganizationPermissions(
                    this.organization.id,
                );
                if (
                    organizationPermissions &&
                    organizationPermissions.hasResourceAccess(
                        PermissionsResourceType.RecordCategories,
                        record.rootCategoryId,
                        PermissionLevel.Read,
                    )
                ) {
                    return {
                        canAccess: true,
                        record: record.record,
                    };
                }
            }
        }

        // 2. Check platform permissions
        if (
            this.platformPermissions?.hasResourceAccess(
                PermissionsResourceType.RecordCategories,
                record.rootCategoryId,
                PermissionLevel.Read,
            )
        ) {
            return {
                canAccess: true,
                record: record.record,
            };
        }

        // All member access, means also having access to record categories of non-registered members
        if (this.canAccessAllPlatformMembers(PermissionLevel.Read)) {
            return {
                canAccess: true,
                record: record.record,
            };
        }

        return {
            canAccess: false,
            record: record.record,
        };
    }

    private async loopRecordAnswerSettingsAccess<
        T extends RecordAnswer | AutoEncoderPatchType<RecordAnswer>,
    >({
        member,
        level,
        recordAnswers,
        callback,
    }: {
        member: MemberWithUsersRegistrationsAndGroups;
        level: PermissionLevel;
        recordAnswers: PatchMap<string, T | null | undefined> | Map<string, T>;
        callback: (
            result:
                | { canAccess: false; record: RecordSettings | null }
                | { canAccess: true; record: RecordSettings },
            entry: [keys: string, value: T | null | undefined],
        ) => void;
    }): Promise<void> {
        if (STAMHOOFD.userMode !== 'platform') {
            let organization = this.organization;

            if (!organization) {
                // Platform admins can read and edit members without an organization scope
                let organizationId = member.organizationId;

                if (!organizationId) {
                    if (member.registrations.length === 0) {
                        // no access to any records (theoretically a global admin should have access, but normally this case should not happen)
                        for (const entry of recordAnswers.entries()) {
                            callback({ canAccess: false, record: null }, entry);
                        }
                        return;
                    }

                    // in userMode organization a member can only be linked to 1 organization
                    organizationId = member.registrations[0].organizationId;
                }

                organization = await this.getOrganization(organizationId);
            }

            const organizationId = organization.id;
            const map = new Map<string, RecordCacheEntry>();

            // create map
            for (const category of organization.meta.recordsConfiguration.recordCategories) {
                const rootCategoryId = category.id;

                for (const record of category.getAllRecords()) {
                    map.set(record.id, {
                        record,
                        organizationId,
                        rootCategoryId,
                    });
                }
            }

            for (const entry of recordAnswers.entries()) {
                const key = entry[0];
                const cachedRecordEntry = map.get(key);
                if (cachedRecordEntry) {
                    const canAccess = await this.canAccessRecordCategory({
                        member,
                        record: cachedRecordEntry.record,
                        organizationId: cachedRecordEntry.organizationId,
                        rootCategoryId: cachedRecordEntry.rootCategoryId,
                        level,
                    });
                    callback({ canAccess, record: cachedRecordEntry.record }, entry);
                } else {
                    callback({ canAccess: false, record: null }, entry);
                }
            }

            return;
        }

        // userMode platform
        for (const entry of recordAnswers.entries()) {
            const key = entry[0];
            const cachedRecordEntry = await MemberRecordStore.getRecord(key);
            if (cachedRecordEntry) {
                const canAccess = await this.canAccessRecordCategory({
                    member,
                    record: cachedRecordEntry.record,
                    organizationId: cachedRecordEntry.organizationId,
                    rootCategoryId: cachedRecordEntry.rootCategoryId,
                    level,
                });
                callback({ canAccess, record: cachedRecordEntry.record }, entry);
            } else {
                callback({ canAccess: false, record: null }, entry);
            }
        }
    }

    /**
     * Whether the answers of a member for a record in this category may be read or written.
     */
    async canAccessRecordCategory({
        member,
        level,
        record,
        organizationId,
        rootCategoryId,
    }: {
        member: MemberWithUsersRegistrationsAndGroups;
        record: RecordSettings;
        organizationId: string | null;
        rootCategoryId: string;
        level: PermissionLevel;
    }): Promise<boolean> {
        if (!this.checkScope(organizationId)) {
            return false;
        }

        const isUserManager = this.isUserManager(member);
        if (isUserManager) {
            if (record.checkPermissionForUserManager(level)) {
                return true;
            }
        }

        if (!this.user.permissions) {
            return false;
        }

        if (organizationId) {
            const organizationPermissions = await this.getOrganizationPermissions(organizationId);
            if (
                organizationPermissions &&
                organizationPermissions.hasResourceAccess(
                    PermissionsResourceType.RecordCategories,
                    rootCategoryId,
                    level,
                )
            ) {
                return true;
            }
        } else {
            // Also check current scoped organization
            if (this.organization) {
                const organizationPermissions = await this.getOrganizationPermissions(
                    this.organization.id,
                );
                if (
                    organizationPermissions &&
                    organizationPermissions.hasResourceAccess(
                        PermissionsResourceType.RecordCategories,
                        rootCategoryId,
                        level,
                    )
                ) {
                    return true;
                }
            }
        }

        // 2. Check platform permissions
        if (
            this.platformPermissions?.hasResourceAccess(
                PermissionsResourceType.RecordCategories,
                rootCategoryId,
                level,
            )
        ) {
            return true;
        }

        // All member access, means also having access to record categories of non-registered members
        if (this.canAccessAllPlatformMembers(level)) {
            // Intentionally at the requested level: access to all organizations already grants the same level on their record categories through tag inheritance
            return true;
        }

        if (hasTemporaryMemberAccess(this.user.id, member.id, PermissionLevel.Full)) {
            // You created this member, so temporary can read all records in order to set the member up correctly
            return true;
        }

        // It is possible that this is a platform admin (or an admin that has access to multiple organizations), and inherits automatic permissions for tags. So'll need to loop all the organizations where this member has an active registration for
        if (!organizationId && !this.organization) {
            const checkedOrganizations = new Map<string, boolean>();
            for (const registration of member.registrations) {
                const permissions = checkedOrganizations.get(registration.organizationId);

                // Checking the organization permissions is faster (and less data lookups required), so we do that first before doing the more expensive registration access check
                if (permissions !== undefined) {
                    if (
                        permissions === true &&
                        (await this.canAccessRegistration(registration, level))
                    ) {
                        return true;
                    }
                    continue;
                }

                const organizationPermissions = await this.getOrganizationPermissions(
                    registration.organizationId,
                );
                if (
                    organizationPermissions &&
                    organizationPermissions.hasResourceAccess(
                        PermissionsResourceType.RecordCategories,
                        rootCategoryId,
                        level,
                    )
                ) {
                    checkedOrganizations.set(registration.organizationId, true);
                    if (await this.canAccessRegistration(registration, level)) {
                        return true;
                    }
                } else {
                    checkedOrganizations.set(registration.organizationId, false);
                }
            }
        }

        return false;
    }

    /**
     * Performance helper
     */
    async canAccessAllMembersInCurrentPeriod(
        organizationId: string,
        level: PermissionLevel = PermissionLevel.Read,
    ): Promise<boolean> {
        const permissions = await this.getOrganizationPermissions(organizationId);
        if (!permissions) {
            return false;
        }

        return permissions.hasResourceAccess(
            PermissionsResourceType.Groups,
            PermissionsResourceKey.CurrentPeriod,
            level,
        );
    }

    async canAccessAllMembersInEveryPeriod(
        organizationId: string,
        level: PermissionLevel = PermissionLevel.Read,
    ): Promise<boolean> {
        const permissions = await this.getOrganizationPermissions(organizationId);
        if (!permissions) {
            return false;
        }

        return permissions.hasResourceAccess(
            PermissionsResourceType.Groups,
            PermissionsResourceKey.All,
            level,
        );
    }

    /**
     * Changes data inline
     */
    async filterMemberData(
        member: MemberWithUsersRegistrationsAndGroups,
        data: MemberWithRegistrationsBlob,
        options?: {
            forAdminCartCalculation?: boolean;
            responsibilities?: { organizationId: string | null }[];
        },
    ): Promise<MemberWithRegistrationsBlob> {
        const cloned = data.clone();

        if (!ProfilePictureService.isEnabled(this.platform, this.organization)) {
            cloned.details.profilePicture = null;
        }
        ProfilePictureService.cacheLonger(cloned.details.profilePicture);

        await this.loopRecordAnswerSettingsAccess({
            member,
            level: PermissionLevel.Read,
            recordAnswers: cloned.details.recordAnswers,
            callback: ({ canAccess, record }, [key, value]) => {
                if (!canAccess) {
                    cloned.details.recordAnswers.delete(key);
                } else {
                    if (
                        value &&
                        RecordAnswerHelper.haveTypesSameClass(value.settings.type, record.type)
                    ) {
                        // Force update
                        value.settings = record;
                    }
                }
            },
        });

        const isUserManager = this.isUserManager(member);
        if (isUserManager) {
            // For a user manager without an organization, we don't delete data, because when registering a new member, it doesn't have any organizations yet...
            if (!(await this.canAccessMember(member, PermissionLevel.Full))) {
                cloned.details.notes = null;
                // a user manager can see the security codes
            }

            return cloned;
        }

        // Has financial read access?
        if (
            !options?.forAdminCartCalculation &&
            !(await this.hasFinancialMemberAccess(member, PermissionLevel.Read))
        ) {
            cloned.details.requiresFinancialSupport = null;
            cloned.details.uitpasNumberDetails = null;
            cloned.outstandingBalance = 0;

            for (const registration of cloned.registrations) {
                registration.price = 0;
                registration.pricePaid = 0;
                registration.balances = [];
            }

            for (const membership of cloned.platformMemberships) {
                membership.price = null;
                membership.priceWithoutDiscount = null;
            }
        }

        if (
            !(await this.canAccessMember(member, PermissionLevel.Write)) ||
            !(await this.canEditMemberEmailAddresses(member, options?.responsibilities))
        ) {
            cloned.details.securityCode = null;
        }

        if (!(await this.hasNRNAccess(member, PermissionLevel.Read))) {
            cloned.details.nationalRegisterNumber = null;

            for (const parent of cloned.details.parents) {
                parent.nationalRegisterNumber = null;
            }
        }

        return cloned;
    }

    /**
     * Only for creating new members
     */
    filterMemberPut(
        member: MemberWithUsersRegistrationsAndGroups,
        data: MemberWithRegistrationsBlob,
        options: { asUserManager: boolean },
    ) {
        if (options.asUserManager || STAMHOOFD.userMode === 'platform') {
            // A user manager cannot choose the member number + in platform mode, nobody can choose the member number
            data.details.memberNumber = null;
        }

        // Do not allow setting the security code
        data.details.securityCode = null;
        if (data.details.uitpasNumberDetails) {
            data.details.uitpasNumberDetails.socialTariff = UitpasSocialTariff.create({
                status: UitpasSocialTariffStatus.Unknown,
            });
        }
    }

    async filterMemberPatch(
        member: MemberWithUsersRegistrationsAndGroups,
        data: AutoEncoderPatchType<MemberWithRegistrationsBlob>,
    ): Promise<AutoEncoderPatchType<MemberWithRegistrationsBlob>> {
        if (!data.details) {
            return data;
        }
        if (data.details.isPut()) {
            throw new SimpleError({
                code: 'invalid_request',
                message: 'Cannot PUT a full member details object',
                statusCode: 400,
            });
        }

        if (Array.isArray(data.details.parents)) {
            throw new SimpleError({
                code: 'invalid_request',
                message: 'Cannot PUT a full member details parents',
                statusCode: 400,
            });
        }

        const hasRecordAnswers = !!data.details.recordAnswers;
        const hasNotes = data.details.notes !== undefined;
        const isSetFinancialSupportTrue = data.details.didSetManualFinancialSupport;

        let canEditEmailAddresses: boolean | undefined;
        const getCanEditEmailAddresses = async () => {
            canEditEmailAddresses ??= await this.canEditMemberEmailAddresses(member);
            return canEditEmailAddresses;
        };

        if (data.details.securityCode !== undefined || data.details.trackingYear !== undefined) {
            const hasFullAccess = await this.canAccessMember(member, PermissionLevel.Full);

            if (!hasFullAccess || !(await getCanEditEmailAddresses())) {
                if (data.details.securityCode !== undefined) {
                    // can only be set to null, and only if can access member with full access
                    if (data.details.securityCode !== null) {
                        // Unset silently
                        data.details.securityCode = undefined;
                    }
                }
            }

            if (!hasFullAccess) {
                if (data.details.trackingYear !== undefined) {
                    // Unset silently
                    data.details.trackingYear = undefined;
                }
            }
        }

        if (
            data.details.uitpasNumberDetails &&
            data.details.uitpasNumberDetails.socialTariff !== undefined
        ) {
            if (data.details.uitpasNumberDetails.uitpasNumber === undefined) {
                data.details.uitpasNumberDetails = undefined;
            } else if (
                data.details.uitpasNumberDetails.uitpasNumber !==
                member.details.uitpasNumberDetails?.uitpasNumber
            ) {
                // if uitpas number did change -> status should be reset
                data.details.uitpasNumberDetails = UitpasNumberDetails.create({
                    uitpasNumber: data.details.uitpasNumberDetails.uitpasNumber,
                });
            } else {
                // if uitpas number did not change
                data.details.uitpasNumberDetails.socialTariff =
                    member.details.uitpasNumberDetails?.socialTariff;
            }
        }

        const details = data.details;
        let patchedDetails: MemberDetails | undefined;
        const getPatchedDetails = () => {
            if (!patchedDetails) {
                patchedDetails = member.details.clone();
                patchedDetails.patchOrPut(details);
            }
            return patchedDetails;
        };

        const willLinkedEmailsChange = () => {
            if (isEmptyPatch(details.parents) && isEmptyPatch(details.unverifiedEmails)) {
                return false;
            }
            const patchedDetails = getPatchedDetails();

            if (
                patchedDetails.getParentEmails().join('\n') !==
                member.details.getParentEmails().join('\n')
            ) {
                return true;
            }

            // Removing unverified emails only revokes access
            return patchedDetails.unverifiedEmails.some(
                (email) => !member.details.unverifiedEmails.includes(email),
            );
        };

        if (
            data.details.email !== undefined ||
            Array.isArray(data.details.alternativeEmails) ||
            data.details.alternativeEmails.changes.length > 0 ||
            willLinkedEmailsChange()
        ) {
            if (!(await getCanEditEmailAddresses())) {
                throw this.error({
                    message: "You don't have access to change the emailaddresses of this user.",
                    human: $t('%ZtM'),
                });
            }
        }

        // The security code can be sent by SMS to these numbers, so a new number gives access to the member
        const willVerificationPhonesChange = () => {
            if (details.phone === undefined && isEmptyPatch(details.parents)) {
                return false;
            }
            return this.addsSecurityCodePhoneNumbers(member.details, getPatchedDetails());
        };

        if (willVerificationPhonesChange() && !(await getCanEditEmailAddresses())) {
            throw this.error({
                message: "You don't have access to change the phone numbers of this member.",
                human: $t('%Ztk'),
            });
        }

        if (hasRecordAnswers) {
            if (!(data.details.recordAnswers instanceof PatchMap)) {
                throw new SimpleError({
                    code: 'invalid_request',
                    message: 'Cannot PUT recordAnswers',
                    statusCode: 400,
                });
            }

            await this.loopRecordAnswerSettingsAccess({
                member,
                level: PermissionLevel.Write,
                recordAnswers: data.details.recordAnswers,
                callback: ({ canAccess, record }, [_key, value]) => {
                    if (!canAccess) {
                        throw new SimpleError({
                            code: 'permission_denied',
                            message: $t('%Ff', { name: record?.name ?? 'deze vraag' }),
                            statusCode: 400,
                        });
                    }

                    // Force set the value settings
                    if (value) {
                        value.settings = record;
                    }
                },
            });
        }

        const isUserManager = this.isUserManager(member);

        // In platform mode member numbers are assigned automatically. User managers can only set it when they also have admin access to the member.
        if (
            STAMHOOFD.userMode === 'platform' ||
            (isUserManager && !(await this.canAccessMember(member, PermissionLevel.Full)))
        ) {
            delete data.details.memberNumber;
        }

        if (
            hasNotes &&
            isUserManager &&
            !(await this.canAccessMember(member, PermissionLevel.Full))
        ) {
            throw new SimpleError({
                code: 'permission_denied',
                message: 'Cannot edit notes',
                statusCode: 400,
            });
        }

        // Has financial write access?
        if (!(await this.hasFinancialMemberAccess(member, PermissionLevel.Write))) {
            if (isUserManager && isSetFinancialSupportTrue) {
                const financialSupportSettings = await getFinancialSupportSettingsAsync(
                    this.platform,
                    async () => {
                        if (member.organizationId) {
                            return await this.getOrganization(member.organizationId);
                        }
                        return null;
                    },
                );

                const preventSelfAssignment =
                    financialSupportSettings?.preventSelfAssignment === true;

                if (preventSelfAssignment) {
                    throw new SimpleError({
                        code: 'permission_denied',
                        message: 'No permissions to enable financial support for your own members',
                        human:
                            financialSupportSettings.preventSelfAssignmentText ??
                            FinancialSupportSettings.defaultPreventSelfAssignmentText,
                        statusCode: 400,
                    });
                }
            }

            if (data.details.requiresFinancialSupport) {
                if (isUserManager) {
                    // Already handled
                } else {
                    throw new SimpleError({
                        code: 'permission_denied',
                        message: $t('%a1Q'),
                        statusCode: 400,
                    });
                }
            }

            if (!isUserManager) {
                if (data.details.uitpasNumberDetails) {
                    throw new SimpleError({
                        code: 'permission_denied',
                        message: $t('%a5s'),
                        statusCode: 400,
                    });
                }
            }

            if (data.outstandingBalance) {
                throw new SimpleError({
                    code: 'permission_denied',
                    message: $t('%a7h'),
                    statusCode: 400,
                });
            }

            for (const { put: registration } of data.registrations.getPuts()) {
                if (registration.price) {
                    throw new SimpleError({
                        code: 'permission_denied',
                        message: $t('%a48'),
                        statusCode: 400,
                    });
                }

                if (registration.pricePaid) {
                    throw new SimpleError({
                        code: 'permission_denied',
                        message: $t('%a7z'),
                        statusCode: 400,
                    });
                }
            }
        }

        if (!(await this.hasNRNAccess(member, PermissionLevel.Write))) {
            if (data.details.nationalRegisterNumber) {
                throw new SimpleError({
                    code: 'permission_denied',
                    message: $t('%a7i'),
                    statusCode: 400,
                });
            }

            for (const parent of data.details.parents.getPatches()) {
                if (parent.nationalRegisterNumber) {
                    throw new SimpleError({
                        code: 'permission_denied',
                        message: $t('%a65'),
                        statusCode: 400,
                    });
                }
            }
        }

        return data;
    }

    canAccessAllPlatformMembers(level: PermissionLevel): boolean {
        return this.getPlatformAccessibleOrganizationTags(level) === 'all';
    }

    canAccess(accessRight: AccessRight): boolean {
        return !!this.platformPermissions && !!this.platformPermissions.hasAccessRight(accessRight);
    }

    hasPlatformFullAccess(): boolean {
        return !!this.platformPermissions && !!this.platformPermissions.hasFullAccess();
    }

    getPlatformAccessibleOrganizationTags(level: PermissionLevel): string[] | 'all' {
        if (!this.hasSomePlatformAccess()) {
            return [];
        }

        if (this.hasPlatformFullAccess()) {
            return 'all';
        }

        if (
            this.platformPermissions?.hasResourceAccess(
                PermissionsResourceType.OrganizationTags,
                PermissionsResourceKey.All,
                level,
            )
        ) {
            return 'all';
        }

        const allTags = this.platform.config.tags;
        const tags: string[] = [];

        for (const tag of allTags) {
            if (
                this.platformPermissions?.hasResourceAccess(
                    PermissionsResourceType.OrganizationTags,
                    tag.id,
                    level,
                )
            ) {
                tags.push(tag.id);
            }
        }

        return tags;
    }

    getOrganizationTagsWithAccessRight(right: AccessRight): string[] | 'all' {
        if (!this.hasSomePlatformAccess()) {
            return [];
        }

        if (this.hasPlatformFullAccess()) {
            return 'all';
        }

        if (
            this.platformPermissions?.hasResourceAccessRight(
                PermissionsResourceType.OrganizationTags,
                PermissionsResourceKey.All,
                right,
            )
        ) {
            return 'all';
        }

        const allTags = this.platform.config.tags;
        const tags: string[] = [];

        for (const tag of allTags) {
            if (
                this.platformPermissions?.hasResourceAccessRight(
                    PermissionsResourceType.OrganizationTags,
                    tag.id,
                    right,
                )
            ) {
                tags.push(tag.id);
            }
        }

        if (tags.length > 0 && tags.length === allTags.length) {
            return 'all';
        }

        return tags;
    }

    hasSomePlatformAccess(): boolean {
        return !!this.platformPermissions && !this.platformPermissions.isEmpty;
    }

    canManagePlatformAdmins() {
        return this.hasPlatformFullAccess();
    }

    checkFeatureFlagChanges(previous: string[], next: string[]) {
        for (const flag of [
            'table-list-view',
            profilePictureFeatureFlag,
            CREDITS_FEATURE_FLAG,
            attendanceFeatureFlag,
            eventTypesFeatureFlag,
        ]) {
            if (previous.includes(flag) !== next.includes(flag) && !this.isStamhoofdStaff()) {
                throw this.error({ message: 'Only Stamhoofd staff can change ' + flag });
            }
        }
    }

    isStamhoofdStaff(): boolean {
        return (
            this.user.email.endsWith('@stamhoofd.be') || this.user.email.endsWith('@stamhoofd.nl')
        );
    }
}
