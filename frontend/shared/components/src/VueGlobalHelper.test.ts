import { expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { createApp, h } from 'vue';
import AddressInput from './inputs/AddressInput.vue';
import { VueGlobalHelper } from './VueGlobalHelper';

test('Enter in the last field of an address skips the country that is only there for autofill', async () => {
    // Listens to the keyboard of the whole page
    VueGlobalHelper.setup(createApp({}));
    render(() => h('form', [h(AddressInput), h('input', { 'data-testid': 'next' })]), {
        global: { config: { globalProperties: { $t: (globalThis as any).$t } as any } },
    });

    await userEvent.click(document.querySelector('input[name="city"]')!);
    await userEvent.keyboard('{Enter}');

    await expect.element(page.getByTestId('next')).toHaveFocus();
});
