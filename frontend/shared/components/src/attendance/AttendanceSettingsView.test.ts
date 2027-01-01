import { TestUtils } from '@stamhoofd/test-utils';
import { Organization, OrganizationMetaData, Platform } from '@stamhoofd/structures';
import { beforeEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import AttendanceSettingsView from './AttendanceSettingsView.vue';

beforeEach(() => {
    TestUtils.setEnvironment('userMode', 'organization');
});

test('saves only what the organization changed', async () => {
    const organization = Organization.create({ name: 'Demokoor', meta: OrganizationMetaData.create({ attendanceMaybe: true, showAttendances: true }) });
    const request = vi.fn(({ body }: { body: Organization }) => Promise.resolve({ data: organization.patch(body) }));
    const pop = vi.fn().mockResolvedValue(undefined);
    render(AttendanceSettingsView, {
        global: {
            provide: {
                $context: { organization, platform: Platform.create({}), authenticatedServer: { request }, updateOrganization: vi.fn(), fetchOrganization: vi.fn().mockResolvedValue(undefined) },
                reactive_navigation_pop: pop,
                reactive_navigation_dismiss: vi.fn(),
                reactive_navigation_present: vi.fn(),
                reactive_navigation_can_dismiss: true,
            },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
        },
    });
    await expect.element(page.getByTestId('save-button')).toBeDisabled();
    await page.getByTestId('show-attendances').click();
    await page.getByTestId('save-button').click();
    await vi.waitFor(() => expect(pop).toHaveBeenCalled());

    const { meta } = organization.patch(request.mock.calls[0][0].body);
    expect(meta).toMatchObject({ showAttendances: false, attendanceMaybe: true });
    expect((request.mock.calls[0][0].body.meta as any).attendanceMaybe).toBeUndefined();
});
