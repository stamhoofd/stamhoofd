import '../../.storybook/preview.scss';
import { expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STSplitInputs from './STSplitInputs.vue';

function renderColumns(count: number, width: number) {
    const screen = render(() => h('div', { style: `width: ${width}px` }, [
        h(STSplitInputs, () => Array.from({ length: count }, (_, index) => h('div', { class: 'field', style: 'height: 40px' }, `Veld ${index + 1}`))),
    ]));
    return screen.container.querySelectorAll('.field');
}

async function withViewport(width: number, run: () => void) {
    const { innerWidth, innerHeight } = window;
    try {
        await page.viewport(width, 700);
        run();
    } finally {
        await page.viewport(innerWidth, innerHeight);
    }
}

test('puts two fields next to each other in columns of the same width', async () => {
    await withViewport(1280, () => {
        const [first, second] = renderColumns(2, 620);
        const a = first!.getBoundingClientRect();
        const b = second!.getBoundingClientRect();

        expect(b.top).toBe(a.top);
        expect(a.width).toBe(300);
        expect(b.width).toBe(300);
        expect(b.left - a.right).toBe(20);
    });
});

test('moves a column that does not fit to the next row', async () => {
    await withViewport(1280, () => {
        const [first, second, third] = renderColumns(3, 500);

        expect(second!.getBoundingClientRect().top).toBe(first!.getBoundingClientRect().top);
        expect(third!.getBoundingClientRect().top).toBe(first!.getBoundingClientRect().bottom);
    });
});

test('gives a single field the full width', async () => {
    await withViewport(1280, () => {
        const [field] = renderColumns(1, 620);

        expect(field!.getBoundingClientRect().width).toBe(620);
    });
});

test('stacks the fields over the full width on a phone, without room of its own between them', async () => {
    await withViewport(390, () => {
        const [first, second] = renderColumns(2, 350);
        const a = first!.getBoundingClientRect();
        const b = second!.getBoundingClientRect();

        expect(b.top).toBe(a.bottom);
        expect(a.width).toBe(350);
        expect(b.width).toBe(350);
    });
});
