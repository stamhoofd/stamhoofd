import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STColumns from './STColumns.vue';

const slots = { default: () => [h('section', 'Algemeen'), h('section', 'Controle')] };

function rects(container: Element) {
    return [...container.querySelectorAll('section')].map(column => column.getBoundingClientRect());
}

test('places equally wide columns next to each other, and stacks them where there is no room', () => {
    const screen = render(STColumns, { slots });
    screen.container.style.width = '600px';
    let [first, second] = rects(screen.container);
    expect(second.top).toBe(first.top);
    expect(second.width).toBe(first.width);

    screen.container.style.width = '400px';
    [first, second] = rects(screen.container);
    expect(second.top).toBeGreaterThan(first.bottom);
    expect(second.left).toBe(first.left);
});
