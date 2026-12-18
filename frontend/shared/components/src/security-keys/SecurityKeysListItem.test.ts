import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import SecurityKeysListItem from './SecurityKeysListItem.vue';
import SecurityKeysView from './SecurityKeysView.vue';

test('opens the list of security keys', async () => {
    const show = vi.fn().mockResolvedValue(undefined);
    const screen = render(SecurityKeysListItem, {
        global: {
            provide: {
                reactive_navigation_show: show,
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                    STAMHOOFD: (globalThis as any).STAMHOOFD,
                } as any,
            },
        },
    });

    await screen.getByTestId('open-security-keys').click();

    expect(show).toHaveBeenCalledTimes(1);

    // Views are loaded through an async wrapper
    const shown = show.mock.calls[0][0].components[0];
    expect((await shown.properties.promise()).component).toBe(SecurityKeysView);
});
