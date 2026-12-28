import { SimpleError } from '@stamhoofd/common-errors';
import { EncryptionKey, EncryptionPublicKeys, judicialRecordFeatureFlag, MemberResponsibility, Organization, OrganizationPrivateMetaData, Platform, PlatformConfig } from '@stamhoofd/structures';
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
function renderView({ organization, platformFeatureFlags = [judicialRecordFeatureFlag], hasSecurityKey = true, isFullAdmin = true, minimumAge = null }: { organization: Organization | null; platformFeatureFlags?: string[]; hasSecurityKey?: boolean; isFullAdmin?: boolean; minimumAge?: number | null }) {
    const present = vi.fn().mockResolvedValue(undefined);
    const request = vi.fn().mockImplementation(() => hasSecurityKey
        ? Promise.resolve({ data: EncryptionPublicKeys.create({}) })
        : Promise.reject(new SimpleError({ code: 'no_active_encryption_key', message: 'No key' })));
    const platform = Platform.create({
        config: PlatformConfig.create({ featureFlags: platformFeatureFlags }),
    });

    render(EditResponsibilityView, {
        props: {
            responsibility: MemberResponsibility.create({ name: 'Leiding', judicialRecordMinimumAge: minimumAge }),
            isNew: false,
            saveHandler: vi.fn().mockResolvedValue(undefined),
            deleteHandler: null,
        },
        global: {
            components: { Checkbox, STErrorsDefault, STInputBox, STList, STListItem },
            provide: {
                $context: { platform, organization, server: { request }, auth: { hasFullAccess: () => isFullAdmin } },
                stamhoofd_app: organization ? 'dashboard' : 'admin',
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_dismiss: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_present: present,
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
    return { present };
}

function byTestId(testId: string) {
    return document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
}

function extractCheckbox() {
    const row = [...document.querySelectorAll('label')].find(label => label.textContent?.includes('Uittreksel uit het strafregister'));
    return row!.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
}

test('asks to add a security key first, and asks for the extract right after', async () => {
    TestUtils.setEnvironment('userMode', 'organization');
    const { present } = renderView({ organization: createOrganization([judicialRecordFeatureFlag]), hasSecurityKey: false });
    await expect.poll(() => byTestId('judicial-record-security-key-notice')).not.toBeNull();
    expect(extractCheckbox().disabled).toBe(true);

    byTestId('judicial-record-add-security-key')!.click();
    await expect.poll(() => present).toHaveBeenCalled();
    const addView = await present.mock.calls[0][0].components[0].properties.root.properties.promise();
    addView.properties.onAdded(EncryptionKey.create({ approvedAt: new Date() }));

    await expect.poll(() => byTestId('judicial-record-security-key-notice')).toBeNull();
    expect(extractCheckbox().disabled).toBe(false);
    expect(extractCheckbox().checked).toBe(true);
});

test('sends an administrator who cannot add a security key to a full administrator', async () => {
    TestUtils.setEnvironment('userMode', 'organization');
    renderView({ organization: createOrganization([judicialRecordFeatureFlag]), hasSecurityKey: false, isFullAdmin: false });
    await expect.poll(() => byTestId('judicial-record-security-key-notice')?.textContent).toContain('Vraag een hoofdbeheerder');
    expect(byTestId('judicial-record-add-security-key')).toBeNull();
});

test('can stop asking for an extract without a security key', async () => {
    TestUtils.setEnvironment('userMode', 'organization');
    renderView({ organization: createOrganization([judicialRecordFeatureFlag]), hasSecurityKey: false, minimumAge: 18 });
    await expect.poll(() => byTestId('judicial-record-security-key-notice')).not.toBeNull();
    expect(extractCheckbox().disabled).toBe(false);
});

test('a platform responsibility can ask for a judicial record extract', () => {
    TestUtils.setEnvironment('userMode', 'platform');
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
