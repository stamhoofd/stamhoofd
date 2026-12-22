import { SimpleError } from '@stamhoofd/common-errors';
import ToastBox from '@stamhoofd/components/overlays/ToastBox.vue';
import { WebshopDeliveryMethod } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, h } from 'vue';
import EditDeliveryRegionsSection from './EditDeliveryRegionsSection.vue';

describe('EditDeliveryRegionsSection', () => {
    test('A failed search stops loading and shows the error', async () => {
        const message = 'Zoeken is mislukt';
        const context = {
            server: {
                request: () => Promise.reject(new SimpleError({ code: 'search_failed', message })),
            },
        };
        const TestApp = defineComponent({
            render: () => [h(EditDeliveryRegionsSection, { deliveryMethod: WebshopDeliveryMethod.create({}) }), h(ToastBox)],
        });

        const screen = render(TestApp, {
            global: {
                config: { globalProperties: { $t: (key: string, replacements?: Record<string, string>) => $t(key, replacements) } as any },
                provide: { $context: context },
            },
        });

        await page.getByRole('searchbox').fill('Gent');

        await expect.element(page.getByText(message)).toBeVisible();
        expect(screen.container.querySelector('.loading-button.loading')).toBeNull();
    });
});
