import { judicialRecordFeatureFlag, MemberResponsibility, Organization, OrganizationPrivateMetaData, Platform, PlatformConfig } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import Checkbox from '#inputs/Checkbox.vue';
import STInputBox from '#inputs/STInputBox.vue';
import STList from '#layout/STList.vue';
import STListItem from '#layout/STListItem.vue';
import EditResponsibilityView from './EditResponsibilityView.vue';

/**
 * Without an organization in the context the view edits a platform responsibility, as in the admin app; with one
 * it edits a responsibility that organization defines itself.
 */
function renderView({ organization, platformFeatureFlags = [judicialRecordFeatureFlag] }: { organization: Organization | null; platformFeatureFlags?: string[] }) {
    const platform = Platform.create({
        config: PlatformConfig.create({ featureFlags: platformFeatureFlags }),
    });

    render(EditResponsibilityView, {
        props: {
            responsibility: MemberResponsibility.create({ name: 'Leiding' }),
            isNew: false,
            saveHandler: vi.fn().mockResolvedValue(undefined),
            deleteHandler: null,
        },
        global: {
            components: { Checkbox, STErrorsDefault, STInputBox, STList, STListItem },
            provide: {
                $context: { platform, organization },
                stamhoofd_app: organization ? 'dashboard' : 'admin',
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_dismiss: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_present: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_push: vi.fn().mockResolvedValue(undefined),
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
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

test('a platform responsibility can ask for a judicial record extract', () => {
    renderView({ organization: null });

    expect(document.body.textContent).toContain('Uittreksel uit het strafregister');
});

function createOrganization(featureFlags: string[]) {
    return Organization.create({
        name: 'Voorbeeldvereniging',
        privateMeta: OrganizationPrivateMetaData.create({ featureFlags }),
    });
}

test('a responsibility an individual organization defines itself can, once it turned the feature on', () => {
    TestUtils.setEnvironment('userMode', 'organization');
    renderView({ organization: createOrganization([judicialRecordFeatureFlag]), platformFeatureFlags: [] });

    expect(document.body.textContent).toContain('Uittreksel uit het strafregister');
});

test('a responsibility an individual organization defines itself cannot while the feature is off', () => {
    TestUtils.setEnvironment('userMode', 'organization');
    renderView({ organization: createOrganization([]), platformFeatureFlags: [] });

    expect(document.querySelector<HTMLInputElement>('input.input')?.value).toBe('Leiding');
    expect(document.body.textContent).not.toContain('Uittreksel uit het strafregister');
});

test('a responsibility an organization of a platform defines itself cannot, even with the feature on', () => {
    TestUtils.setEnvironment('userMode', 'platform');
    renderView({ organization: createOrganization([judicialRecordFeatureFlag]) });

    expect(document.querySelector<HTMLInputElement>('input.input')?.value).toBe('Leiding');
    expect(document.body.textContent).not.toContain('Uittreksel uit het strafregister');
});
