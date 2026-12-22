import '@stamhoofd/scss/base/text-styles-output.scss';
import { afterEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import { groupIllustration as illustration } from '../../tests/sampleImages.ts';
import STList from '../layout/STList.vue';
import STListItem from '../layout/STListItem.vue';
import STIllustration from './STIllustration.vue';

const original = { width: innerWidth, height: innerHeight };

afterEach(async () => {
    await page.viewport(original.width, original.height);
});

test('shows a decorative image', async () => {
    const { container } = render(STIllustration, { props: { src: illustration } });
    const image = container.querySelector('img')!;

    expect(image.getAttribute('src')).toBe(illustration);
    expect(image.getAttribute('alt')).toBe('');
    await expect.poll(() => image.complete && image.naturalWidth > 0).toBe(true);
});

test.each([
    [900, 32, 5],
    [601, 32, 5],
    [600, 32, 0],
    [401, 32, 0],
    [400, 35, 0],
    [351, 35, 0],
    [350, 30, 0],
])('has the size and position of the legacy illustration at %i px, without its margin', async (viewportWidth, size, legacyMargin) => {
    await page.viewport(viewportWidth, 600);
    const row = (left: () => unknown) => h(STListItem, { leftAlign: 'center' }, { left, default: () => 'Groepen' });
    const { container } = render(() => [
        h(STList, () => row(() => h(STIllustration, { src: illustration }))),
        h(STList, { class: 'illustration-list' }, () => row(() => h('img', { src: illustration }))),
    ]);
    const [list, legacy] = container.querySelectorAll('.st-list');
    const image = list.querySelector('img')!;
    const legacyImage = legacy.querySelector('img')!;
    await Promise.all([image.decode(), legacyImage.decode()]);

    const drawing = getComputedStyle(image);
    expect([drawing.width, drawing.height]).toEqual([size + 'px', size + 'px']);
    expect(legacyImage.getBoundingClientRect().width).toBe(size);
    expect(image.getBoundingClientRect().left).toBe(legacyImage.getBoundingClientRect().left);
    expect(image.getBoundingClientRect().top - list.getBoundingClientRect().top).toBe(legacyImage.getBoundingClientRect().top - legacy.getBoundingClientRect().top);
    expect(list.getBoundingClientRect().height).toBe(legacy.getBoundingClientRect().height);

    // The row decides the room before the text, like for an icon or a thumbnail: the legacy margin is gone
    const textLeft = (element: Element) => element.querySelector('.middle')!.getBoundingClientRect().left;
    expect(textLeft(list) - image.getBoundingClientRect().left).toBe(size + 15);
    expect(textLeft(legacy) - textLeft(list)).toBe(legacyMargin);
});

test('has no margin, also inside a legacy illustration list', async () => {
    await page.viewport(900, 600);
    const { container } = render(() => h(STList, { class: 'illustration-list' }, () => [
        h(STListItem, null, { left: () => h(STIllustration, { src: illustration }) }),
        h(STListItem, null, { left: () => h('img', { src: illustration }) }),
    ]));
    const [image, legacyImage] = container.querySelectorAll('img');

    expect(getComputedStyle(legacyImage).marginRight).toBe('5px');
    expect(getComputedStyle(image).margin).toBe('0px');
    expect(image.getBoundingClientRect().width).toBe(32);
});
