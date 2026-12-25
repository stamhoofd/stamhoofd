import { expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, h } from 'vue';
import CategorizedBox from './CategorizedBox.vue';
import CategorizedView from './CategorizedView.vue';

test.each([
    { width: 800, columns: false },
    { width: 801, columns: true },
])('the form fills the screen, or the room beside the categories, at $width px', async ({ width, columns }) => {
    await page.viewport(width, 800);
    const { container } = render(defineComponent({
        setup: () => () => h(CategorizedView, { title: 'Lotte bewerken' }, {
            default: () => ['Algemeen', 'Notities'].map(title => h(CategorizedBox, { title, icon: 'user' })),
        }),
    }), {
        global: {
            directives: { tooltip: {} },
            config: { globalProperties: { $t: (globalThis as any).$t } as any },
        },
    });

    const form = container.querySelector('.scroll-column')!;
    await expect.poll(() => container.querySelector('.summary-column') !== null).toBe(columns);
    await expect.poll(() => Math.round(form.getBoundingClientRect().width)).toBe(columns ? width - 350 : width);
});
