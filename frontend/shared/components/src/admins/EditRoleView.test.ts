import { AccessRightHelper, judicialRecordFeatureFlag, Organization, OrganizationMetaData, OrganizationPackages, OrganizationPrivateMetaData, PermissionRoleDetailed, Platform, PlatformConfig, STPackageStatus, STPackageType } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import Checkbox from '#inputs/Checkbox.vue';
import Radio from '#inputs/Radio.vue';
import STInputBox from '#inputs/STInputBox.vue';
import STList from '#layout/STList.vue';
import STListItem from '#layout/STListItem.vue';
import EditRoleView from './EditRoleView.vue';

/**
 * Without an organization in the context the view edits a role of the platform, as in the admin app; with one it
 * edits a role of that organization.
 */
function renderView({ organization, role = PermissionRoleDetailed.create({ name: 'Leiding' }), withFeature = true }: { organization: Organization | null; role?: PermissionRoleDetailed; withFeature?: boolean }) {
    const platform = Platform.create({
        config: PlatformConfig.create({ featureFlags: withFeature ? [judicialRecordFeatureFlag] : [] }),
    });

    render(EditRoleView, {
        props: {
            role,
            isNew: true,
            saveHandler: vi.fn().mockResolvedValue(undefined),
        },
        global: {
            components: { Checkbox, Radio, STErrorsDefault, STInputBox, STList, STListItem },
            provide: {
                $context: {
                    platform,
                    organization,
                    auth: { hasPlatformFullAccess: () => false, unloadedPermissions: null },
                    authenticatedServer: { request: vi.fn().mockResolvedValue({ data: { users: [] } }) },
                },
                stamhoofd_app: organization ? 'dashboard' : 'admin',
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_dismiss: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_present: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_push: vi.fn().mockResolvedValue(undefined),
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                    $isStamhoofd: false,
                    STAMHOOFD: (globalThis as any).STAMHOOFD,
                    $isMobile: false,
                    $isPhone: false,
                } as any,
            },
            directives: {
                autofocus: {},
                tooltip: {},
                longPress: {},
            },
        },
    });
}

function createOrganization(featureFlags: string[] = []) {
    return Organization.create({
        name: 'Sint-Jan',
        privateMeta: OrganizationPrivateMetaData.create({ featureFlags }),
        meta: OrganizationMetaData.create({
            packages: OrganizationPackages.create({
                packages: new Map([[STPackageType.Members, STPackageStatus.create({ startDate: new Date(2020, 0, 1) })]]),
            }),
        }),
    });
}

/** The checkbox of the row with this access right, or null without such a row. */
function checkboxOf(right: AccessRight): HTMLInputElement | null {
    const name = AccessRightHelper.getName(right);
    const row = [...document.querySelectorAll('.st-list-item')].find(item => item.querySelector('.style-title-list')?.textContent?.trim() === name);
    return row?.querySelector<HTMLInputElement>('input[type="checkbox"]') ?? null;
}

test('a role of an organization only reads the status in platform mode, because reviewing is up to the platform', () => {
    TestUtils.setEnvironment('userMode', 'platform');
    renderView({ organization: createOrganization() });

    expect(checkboxOf(AccessRight.MemberManageNRN)).not.toBeNull();
    expect(checkboxOf(AccessRight.MemberViewJudicialRecord)).not.toBeNull();
    expect(checkboxOf(AccessRight.MemberReviewJudicialRecord)).toBeNull();
});

test('a role of an organization also reviews in organization mode', () => {
    TestUtils.setEnvironment('userMode', 'organization');
    renderView({ organization: createOrganization([judicialRecordFeatureFlag]), withFeature: false });

    expect(checkboxOf(AccessRight.MemberViewJudicialRecord)).not.toBeNull();
    expect(checkboxOf(AccessRight.MemberReviewJudicialRecord)).not.toBeNull();
});

test('a role of the platform reads and reviews, and nothing else about members', () => {
    TestUtils.setEnvironment('userMode', 'platform');
    renderView({ organization: null });

    expect(checkboxOf(AccessRight.MemberViewJudicialRecord)).not.toBeNull();
    expect(checkboxOf(AccessRight.MemberReviewJudicialRecord)).not.toBeNull();
    expect(checkboxOf(AccessRight.MemberReadFinancialData)).toBeNull();
    expect(checkboxOf(AccessRight.MemberManageNRN)).toBeNull();
});

test('reviewing includes reading the status', () => {
    TestUtils.setEnvironment('userMode', 'platform');
    renderView({
        organization: null,
        role: PermissionRoleDetailed.create({ name: 'Beoordelaar', accessRights: [AccessRight.MemberReviewJudicialRecord] }),
    });

    const view = checkboxOf(AccessRight.MemberViewJudicialRecord)!;
    expect(view.checked).toBe(true);
    expect(view.disabled).toBe(true);
});

test.each([
    ['of the platform', null],
    ['of an organization', createOrganization()],
])('a role %s grants nothing about the judicial record without the feature', (_, organization) => {
    TestUtils.setEnvironment('userMode', 'organization');
    renderView({ organization, withFeature: false });

    expect(checkboxOf(AccessRight.MemberViewJudicialRecord)).toBeNull();
    expect(checkboxOf(AccessRight.MemberReviewJudicialRecord)).toBeNull();
});
