import { SimpleError } from '@stamhoofd/common-errors';
import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Organization, Platform } from '@stamhoofd/structures';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import FreeContributionSettingsView from './FreeContributionSettingsView.vue';

afterEach(() => vi.restoreAllMocks());

test('a failed save shows the error', async () => {
    const context = new SessionContext(Organization.create({}), Platform.create({}));
    const request = vi.fn().mockRejectedValue(new SimpleError({ code: 'save_failed', message: 'Opslaan is mislukt' }));
    vi.spyOn(context, 'authenticatedServer', 'get').mockReturnValue({ request } as any);

    const result = render(FreeContributionSettingsView, {
        global: {
            provide: { $context: context, reactive_navigation_pop: vi.fn(), reactive_navigation_dismiss: vi.fn() },
            config: { globalProperties: { $t: (key: string) => key } as any },
        },
    });

    result.container.querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
    await expect.poll(() => result.container.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(false);
    result.container.querySelector<HTMLButtonElement>('button[type=submit]')!.click();

    await expect.poll(() => request.mock.calls.length).toBe(1);
    await expect.poll(() => result.container.textContent).toContain('Opslaan is mislukt');
});
