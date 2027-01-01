import type { EmailPreview, Event, Group, GroupCategory, LoadedPermissions, Organization, OrganizationForPermissionCalculation, OrganizationRegistrationPeriod, OrganizationTag, PaymentGeneral, Permissions, Platform, PlatformMember, Registration, RegistrationPeriodBase, UserWithMembers } from '@stamhoofd/structures';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { PermissionsResourceType } from '@stamhoofd/types/PermissionsResourceType';
import { EventPeriodHelper, EventPermissionChecker, GroupType, PermissionsResourceKey } from '@stamhoofd/structures';
import type { Ref } from 'vue';
import { toRaw, unref } from 'vue';

/**
 * Frontend permission checks for a user, organization scope and platform.
 * Accepts values or refs; checks return plain values. Loaded permissions are cached
 * and organization/platform internals are read raw, so not every permission edit
 * is reactive. Reload the context/page to refresh cached permissions.
 * These checks control UI availability only; endpoints must authorize requests too.
 */
export class ContextPermissions {
    reactiveUser: UserWithMembers | null | Ref<UserWithMembers | null>;
    reactiveOrganization: Organization | null | Ref<Organization | null>;
    reactivePlatform: Platform | Ref<Platform>;

    /**
     * Whether to allow inheriting platoform permissions
     * (mosty disabled when editing permissions)
     */
    allowInheritingPermissions = true;

    constructor(
        user: UserWithMembers | null | undefined | Ref<UserWithMembers | null>,
        organization: Organization | null | undefined | Ref<Organization | null>,
        platform: Platform | Ref<Platform>,
        options?: { allowInheritingPermissions?: boolean },
    ) {
        this.reactiveUser = user ?? null;
        this.reactiveOrganization = organization ?? null;
        this.reactivePlatform = platform;
        if (options?.allowInheritingPermissions !== undefined) {
            this.allowInheritingPermissions = options.allowInheritingPermissions;
        }
    }

    get user() {
        return unref(this.reactiveUser);
    }

    get userPermissions() {
        return this.user?.permissions ?? null;
    }

    get organization() {
        // We mark organization as raw, because the permission calculation is too expensive to run on every change of an organization
        // to reload permissions, a user needs to reload the page or app
        return toRaw(unref(this.reactiveOrganization));
    }

    get platform() {
        // We mark platform as raw, because the permission calculation is too expensive to run on every change of the platform
        // to reload permissions, a user needs to reload the page or app
        return toRaw(unref(this.reactivePlatform));
    }

    _cachedPlatformPermissions: LoadedPermissions | null = null;
    get platformPermissions() {
        if (this._cachedPlatformPermissions) {
            return this._cachedPlatformPermissions;
        }

        const c = this._platformPermissions;
        this._cachedPlatformPermissions = c;
        return c;
    }

    get _platformPermissions() {
        return unref(this.userPermissions)?.forPlatform(this.platform, this.user?.email ?? null) ?? null;
    }

    _cachedPermissions: LoadedPermissions | null = null;

    get permissions() {
        if (this._cachedPermissions) {
            return this._cachedPermissions;
        }

        const c = this._permissions;
        this._cachedPermissions = c;
        return c;
    }

    get requiresPrivateMeta() {
        return (!!this.unloadedPermissions && !this.unloadedPermissions.isEmpty) || (!!this.unloadedPlatformPermissions && !this.unloadedPlatformPermissions.isEmpty);
    }

    get _permissions() {
        if (!this.organization) {
            return this.platformPermissions;
        }
        return unref(this.userPermissions)?.forOrganization(this.organization, this.platform, this.user?.email ?? null, { inheritFromPlatform: this.allowInheritingPermissions }) ?? null;
    }

    getPermissionsForOrganization(organization: OrganizationForPermissionCalculation) {
        return unref(this.userPermissions)?.forOrganization(organization, this.platform, this.user?.email ?? null, { inheritFromPlatform: this.allowInheritingPermissions }) ?? null;
    }

    get unloadedPermissions(): Permissions | null {
        if (!this.organization) {
            return this.unloadedPlatformPermissions;
        }
        return unref(this.userPermissions)?.organizationPermissions.get(this.organization.id) ?? null;
    }

    get unloadedPlatformPermissions(): Permissions | null {
        return unref(this.userPermissions)?.globalPermissions ?? null;
    }

    hasFullAccess() {
        return this.permissions?.hasFullAccess() ?? false;
    }

    /**
     * @deprecated
     * Use hasPlatformFullAccess instead
     */
    hasFullPlatformAccess() {
        return this.platformPermissions?.hasFullAccess() ?? false;
    }

    hasAccessRight(right: AccessRight) {
        return this.permissions?.hasAccessRight(right) ?? false;
    }

    /**
     * Whether the user holds an access right for this member, through any organization the member is part of or
     * through the platform. Mirrors `hasMemberAccessRight` of the backend's AdminPermissionChecker.
     *
     * Unlike `hasAccessRight`, this also finds a right the platform granted for an organization tag outside that
     * organization: such a right only arrives on the permissions of an organization with that tag.
     */
    hasMemberAccessRight(member: PlatformMember, right: AccessRight): boolean {
        const organizationIds = new Set<string>();

        if (member.patchedMember.organizationId) {
            organizationIds.add(member.patchedMember.organizationId);
        }

        for (const registration of member.patchedMember.registrations) {
            if (registration.registeredAt !== null) {
                organizationIds.add(registration.organizationId);
            }
        }

        for (const organizationId of organizationIds) {
            if (this.organization && organizationId !== this.organization.id) {
                continue;
            }

            if (this.organization) {
                if (this.permissions?.hasAccessRight(right)) {
                    return true;
                }
                continue;
            }

            const organization = member.family.getOrganization(organizationId);
            if (organization && this.getPermissionsForOrganization(organization)?.hasAccessRight(right)) {
                return true;
            }
        }

        return this.platformPermissions?.hasAccessRight(right) ?? false;
    }

    /**
     * Whether the user may review judicial record extracts in the current scope. Mirrors `canReviewJudicialRecord`
     * of the backend's AdminPermissionChecker: in platform mode a review binds every organization the member is
     * registered in, so only a right of the platform itself counts, not one the platform granted for an
     * organization tag.
     */
    canReviewJudicialRecords(): boolean {
        if (STAMHOOFD.userMode === 'platform') {
            return this.platformPermissions?.hasAccessRight(AccessRight.MemberReviewJudicialRecord) ?? false;
        }
        return this.hasAccessRight(AccessRight.MemberReviewJudicialRecord);
    }

    hasResourceAccess(resourceType: PermissionsResourceType, resourceId: string, level: PermissionLevel = PermissionLevel.Read) {
        return this.permissions?.hasResourceAccess(resourceType, resourceId, level) ?? false;
    }

    hasResourceAccessRight(resourceType: PermissionsResourceType, resourceId: string, right: AccessRight) {
        return this.permissions?.hasResourceAccessRight(resourceType, resourceId, right) ?? false;
    }

    hasAccessRightForSomeResourceOfType(resourceType: PermissionsResourceType, right: AccessRight) {
        return this.permissions?.hasAccessRightForSomeResourceOfType(resourceType, right) ?? false;
    }

    hasAccessForSomeResourceOfType(resourceType: PermissionsResourceType, level: PermissionLevel = PermissionLevel.Read) {
        return this.permissions?.hasAccessForSomeResourceOfType(resourceType, level) ?? false;
    }

    canSendEmails() {
        return this.hasAccessRightForSomeResourceOfType(PermissionsResourceType.Senders, AccessRight.SendMessages) ?? false;
    }

    canReadEmails() {
        if (this.canSendEmails()) {
            // A user can reads its own emails, so they can read.
            return true;
        }

        return this.hasAccessForSomeResourceOfType(PermissionsResourceType.Senders, PermissionLevel.Read);
    }

    canManagePayments() {
        return this.hasAccessRight(AccessRight.OrganizationManagePayments) || this.hasAccessRight(AccessRight.OrganizationFinanceDirector);
    }

    canManageEmailTemplates() {
        return this.hasAccessRight(AccessRight.ManageEmailTemplates);
    }

    isPeriodInUse(periodId: string, organization: Organization): boolean {
        if (periodId === organization.period.period.id) {
            return true;
        }

        return STAMHOOFD.userMode !== 'organization' && periodId === this.platform.period.id;
    }

    /**
     * @param groupPeriod the period the group belongs to. Required to evaluate category grants on a
     * group outside the organization's current period, because categories are stored per period.
     */
    canAccessGroup(group: Group, permissionLevel: PermissionLevel = PermissionLevel.Read, organization?: Organization | null, groupPeriod?: OrganizationRegistrationPeriod | null) {
        if (organization === undefined || (organization === null && this.organization)) {
            organization = this.organization;
        }

        // National events are managed via platform roles, regardless of the organization that owns the group
        const event = group.type === GroupType.EventRegistration
            ? group.event
            : (group.type === GroupType.WaitingList && group.parentGroup?.type === GroupType.EventRegistration ? group.parentGroup.event : null);

        if (event && event.organizationId === null && this.canAccessNationalEvent(event, permissionLevel)) {
            return true;
        }

        if (!organization || group.organizationId !== organization.id) {
            return this.hasFullPlatformAccess();
        }

        let permissions = this.getPermissionsForOrganization(organization);
        if (!permissions) {
            return false;
        }

        const isPeriodInUse = this.isPeriodInUse(group.periodId, organization);
        permissions = permissions.forPeriod(isPeriodInUse);

        if (permissions.hasResourceAccess(PermissionsResourceType.Groups, group.id, permissionLevel)) {
            return true;
        }

        // Check parent categories
        if (group.type === GroupType.Membership) {
            // A period other than the group's own lists none of its categories, so it is ignored
            // rather than silently answering for the wrong period.
            const period = groupPeriod?.period.id === group.periodId ? groupPeriod : organization.period;
            const parentCategories = group.getParentCategories(period.settings.categories);
            for (const category of parentCategories) {
                if (permissions.hasResourceAccess(PermissionsResourceType.GroupCategories, category.id, permissionLevel)) {
                    return true;
                }
            }
        }

        if (group.type === GroupType.EventRegistration && group.event && group.event.organizationId === organization.id) {
            // we'll need to check the event permissions
            return this.canAccessEventForOrganization(group.event, permissions, permissionLevel, organization, isPeriodInUse);
        }

        if (group.type === GroupType.WaitingList && group.parentGroup && group.parentGroup.type === GroupType.EventRegistration && group.parentGroup.event && group.parentGroup.event.organizationId === organization.id) {
            // we'll need to check the event permissions
            return this.canAccessEventForOrganization(group.parentGroup.event, permissions, permissionLevel, organization, isPeriodInUse);
        }

        return false;
    }

    canRegisterMembersInGroup(group: Group, organization?: Organization | null, groupPeriod?: OrganizationRegistrationPeriod | null) {
        if (this.canAccessGroup(group, PermissionLevel.Write, organization, groupPeriod)) {
            return true;
        }
        if (this.organization) {
            if (group.settings.allowRegistrationsByOrganization && !group.closed) {
                if (this.organization.id !== group.organizationId) {
                    return this.hasFullAccess();
                } else {
                    return this.hasSomeAccess();
                }
            }
        }
        return false;
    }

    canCreateGroupInCategory(category: GroupCategory) {
        if (!this.organization) {
            return this.hasFullPlatformAccess();
        }

        return category.canCreate(this.permissions, this.organization.period.settings.categories);
    }

    canAccessRegistration(registration: Registration, organization: Organization, permissionLevel: PermissionLevel = PermissionLevel.Read, groupPeriod?: OrganizationRegistrationPeriod | null) {
        const organizationPermissions = this.getPermissionsForOrganization(organization);

        if (organizationPermissions?.hasAccess(PermissionLevel.Full)) {
            // Only full permissions; because non-full doesn't have access to other periods
            return true;
        }

        if (registration.deactivatedAt || !registration.registeredAt) {
            // We can't grant access to a member because of a deactivated registration - unless full permission
            return false;
        }

        if (this.canAccessGroup(registration.group, permissionLevel, organization, groupPeriod)) {
            return true;
        }
        return false;
    }

    canAccessEmail(email: EmailPreview, permissionLevel: PermissionLevel = PermissionLevel.Read) {
        if (this.hasFullAccess()) {
            return true;
        }

        if (this.user && email.user?.id === this.user?.id) {
            return true;
        }

        if (!email.senderId || !this.hasResourceAccess(PermissionsResourceType.Senders, email.senderId, permissionLevel)) {
            return false;
        }

        return true;
    }

    /** Whether this member is one of the signed-in account's own, rather than one they administer. */
    isOwnMember(member: { id: string }) {
        return !!this.user && 'members' in this.user && this.user.members.members.some(m => m.id === member.id);
    }

    canAccessPlatformMember(member: PlatformMember, permissionLevel: PermissionLevel = PermissionLevel.Read) {
        if (member.hasFullAccess || member.isNew) {
            return true;
        }

        if (this.hasFullPlatformAccess()) {
            return true;
        }

        if (this.isOwnMember(member)) {
            return true;
        }

        if (this.getPlatformAccessibleOrganizationTags(permissionLevel) === 'all') {
            // Can access all members: even members without any registration
            return true;
        }

        if (member.patchedMember.organizationId && member.patchedMember.organizationId === this.organization?.id && this.hasFullAccess()) {
            return true;
        }

        for (const registration of member.filterRegistrations({})) {
            const organization = member.family.getOrganization(registration.organizationId);
            if (organization) {
                if (this.canAccessRegistration(registration, organization, permissionLevel)) {
                    return true;
                }
            }
        }
        return false;
    }

    /**
     * Access as an administrator of the groups of this organization. Unlike canAccessPlatformMember, this does not count
     * access to an event the member registered for, or to another organization of the member.
     */
    canAccessMemberOfOrganization(member: PlatformMember, permissionLevel: PermissionLevel = PermissionLevel.Read) {
        const organization = this.organization;
        if (!organization) {
            return false;
        }
        if (this.hasFullAccess() || this.getPlatformAccessibleOrganizationTags(permissionLevel) === 'all') {
            return true;
        }
        return member.filterRegistrations({ types: [GroupType.Membership], organizationId: organization.id })
            .some(r => this.canAccessRegistration(r, organization, permissionLevel));
    }

    canAccessPayment(payment: PaymentGeneral | null | undefined, level: PermissionLevel) {
        if (!payment) {
            return false;
        }

        if (this.organization && payment.organizationId !== this.organization.id) {
            return false;
        }

        if (this.canManagePayments() || this.hasFullAccess()) {
            return true;
        }

        if (this.organization) {
            for (const webshopId of payment.webshopIds) {
                const webshop = this.organization.webshops.find(w => w.id === webshopId);
                if (webshop && this.canAccessWebshop(webshop, level)) {
                    return true;
                }
            }

            for (const groupId of payment.groupIds) {
                const group = this.organization.groups.find(w => w.id === groupId);
                if (group && this.canAccessGroup(group, level)) {
                    return true;
                }
            }
        }
        return false;
    }

    canAccessMemberPayments(member: PlatformMember, level: PermissionLevel) {
        if (this.canManagePayments()) {
            return true;
        }

        if (this.canAccessPlatformMember(member, level)) {
            return true;
        }

        return false;
    }

    canAccessWebshop(webshop: { id: string }, permissionLevel: PermissionLevel = PermissionLevel.Read, autoIncludeScanTickets = true) {
        if (!this.permissions) {
            return false;
        }

        if (this.permissions.hasResourceAccess(PermissionsResourceType.Webshops, webshop.id, permissionLevel)) {
            return true;
        }

        if (autoIncludeScanTickets && permissionLevel === PermissionLevel.Read && this.permissions.hasResourceAccessRight(PermissionsResourceType.Webshops, webshop.id, AccessRight.WebshopScanTickets)) {
            return true;
        }

        return false;
    }

    canAccessWebshopTickets(webshop: { id: string }, permissionLevel: PermissionLevel = PermissionLevel.Read) {
        if (!this.permissions) {
            return false;
        }

        if (this.permissions.hasResourceAccess(PermissionsResourceType.Webshops, webshop.id, permissionLevel)) {
            return true;
        }

        if ((permissionLevel === PermissionLevel.Read || permissionLevel === PermissionLevel.Write) && this.permissions.hasResourceAccessRight(PermissionsResourceType.Webshops, webshop.id, AccessRight.WebshopScanTickets)) {
            return true;
        }

        return false;
    }

    hasSomePlatformAccess(): boolean {
        return !!this.platformPermissions && !this.platformPermissions.isEmpty;
    }

    hasSomeAccess(): boolean {
        return !!this.permissions && !this.permissions.isEmpty;
    }

    /**
     * Whether the user can reach membership groups at all: the gate for the members module.
     *
     * Grants are not resolved against a period, because a grant on a group of another period
     * must count too. Event permissions are deliberately excluded: they only give access to the
     * registrations of an event, which live outside the members module.
     */
    canAccessSomeMembershipGroup(): boolean {
        const permissions = this.permissions;

        if (!permissions) {
            return false;
        }

        // Only groups and categories are listed here: a Groups grant without a level (e.g. one that
        // only adds the event write right) doesn't give access to the group's members.
        for (const type of [PermissionsResourceType.Groups, PermissionsResourceType.GroupCategories]) {
            if (permissions.hasAccessForSomeResourceOfType(type, PermissionLevel.Read)) {
                return true;
            }
        }

        // Someone who can add groups needs the module to do so, even without an existing group
        return permissions.hasAccessRightForSomeResourceOfType(PermissionsResourceType.GroupCategories, AccessRight.OrganizationCreateGroups);
    }

    hasSomeAccessInPeriod(period: OrganizationRegistrationPeriod): boolean {
        const organization = this.organization;
        const permissions = this.permissions;

        if (!organization || !permissions) {
            return false;
        }

        if (permissions.hasFullAccess()) {
            return true;
        }

        const scoped = permissions.forPeriod(this.isPeriodInUse(period.period.id, organization));

        // Grants that apply irrespective of a specific group: base grants and $all / $currentPeriod entries.
        if (scoped.level !== PermissionLevel.None || scoped.accessRights.length > 0) {
            return true;
        }
        for (const type of [PermissionsResourceType.Groups, PermissionsResourceType.GroupCategories]) {
            for (const key of [PermissionsResourceKey.All, PermissionsResourceKey.CurrentPeriod]) {
                const r = scoped.resources.get(type)?.get(key);
                if (r && !r.isEmpty) {
                    return true;
                }
            }
        }

        return period.groups.some(group => group.hasSomeAccess(scoped, period.settings.categories));
    }

    hasPlatformFullAccess(): boolean {
        return !!this.platformPermissions && !!this.platformPermissions.hasFullAccess();
    }

    getPlatformAccessibleOrganizationTags(level: PermissionLevel): OrganizationTag[] | 'all' {
        if (!this.hasSomePlatformAccess()) {
            return [];
        }

        if (this.hasPlatformFullAccess()) {
            return 'all';
        }

        if (this.platformPermissions?.hasResourceAccess(PermissionsResourceType.OrganizationTags, PermissionsResourceKey.All, level)) {
            return 'all';
        }

        const allTags = this.platform.config.tags;
        const tags: OrganizationTag[] = [];

        for (const tag of allTags) {
            if (this.platformPermissions?.hasResourceAccess(PermissionsResourceType.OrganizationTags, tag.id, level)) {
                tags.push(tag);
            }
        }

        if (tags.length > 0 && tags.length === allTags.length) {
            return 'all';
        }

        return tags;
    }

    canWriteEventForCurrentOrganization(event: Event) {
        return this.canWriteEventForOrganization(event, this.organization);
    }

    canWriteEventForOrganization(event: Event, organization: Organization | null) {
        return EventPermissionChecker.hasPermissionToWriteEvent(
            event,
            {
                userPermissions: this.userPermissions,
                userEmail: this.user?.email ?? null,
                platform: this.platform,
                organization,
                isPeriodInUse: this.isEventPeriodInUse(event, organization),
            });
    }

    isEventPeriodInUse(event: Event, organization: Organization | null): boolean {
        return EventPeriodHelper.isInAnyPeriod(event, this.getPeriodsInUse(organization));
    }

    /**
     * The periods an organization is working in, and the platform period when it applies.
     */
    getPeriodsInUse(organization: Organization | null): RegistrationPeriodBase[] {
        const periods: RegistrationPeriodBase[] = [];

        if (organization) {
            periods.push(organization.period.period);
        }

        if (STAMHOOFD.userMode !== 'organization' && !periods.some(p => p.id === this.platform.period.id)) {
            periods.push(this.platform.period);
        }

        return periods;
    }

    private canAccessEventForOrganization(event: Event, permissions: LoadedPermissions, permissionLevel: PermissionLevel, organization: Organization, isPeriodInUse: boolean) {
        if (permissions.hasResourceAccess(PermissionsResourceType.Events, event.id, permissionLevel)) {
            return true;
        }

        // A type has events in every period, but this gives access to the members who registered
        if (isPeriodInUse && permissions.hasResourceAccess(PermissionsResourceType.EventTypes, event.typeId, permissionLevel)) {
            return true;
        }

        return isPeriodInUse && this.canWriteEventForOrganization(event, organization);
    }

    private canAccessNationalEvent(event: Event, permissionLevel: PermissionLevel) {
        const platformPermissions = this.platformPermissions;
        if (!platformPermissions) {
            return false;
        }

        const isPeriodInUse = this.isEventPeriodInUse(event, null);
        if (platformPermissions.forPeriod(isPeriodInUse).hasResourceAccess(PermissionsResourceType.Events, event.id, permissionLevel)) {
            return true;
        }

        return isPeriodInUse && this.canWriteEventForOrganization(event, null);
    }
}
