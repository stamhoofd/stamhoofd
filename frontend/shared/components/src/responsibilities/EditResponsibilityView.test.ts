import { judicialRecordFeatureFlag, MemberResponsibility, Organization, OrganizationPrivateMetaData, Platform, PlatformConfig } from '@stamhoofd/structures';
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
function renderView({ organization }: { organization: Organization | null }) {
    const platform = Platform.create({
        config: PlatformConfig.create({ featureFlags: [judicialRecordFeatureFlag] }),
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

test('a responsibility the organization defines itself cannot, even with the feature on for that organization', () => {
    renderView({
        organization: Organization.create({
            name: 'KSA Sint-Jan',
            privateMeta: OrganizationPrivateMetaData.create({ featureFlags: [judicialRecordFeatureFlag] }),
        }),
    });

    expect(document.querySelector<HTMLInputElement>('input.input')?.value).toBe('Leiding');
    expect(document.body.textContent).not.toContain('Uittreksel uit het strafregister');
});
