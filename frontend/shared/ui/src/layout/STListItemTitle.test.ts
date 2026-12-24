import '../../.storybook/preview.scss';
import { expect, onTestFinished, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { page } from 'vitest/browser';
import { h, nextTick, ref } from 'vue';
import type { VNode } from 'vue';
import STSecondaryText from '../typography/STSecondaryText.vue';
import STTag from '../typography/STTag.vue';
import STListItem from './STListItem.vue';
import STListItemTitle from './STListItemTitle.vue';

/** Legacy markup of the text of a row, as views write it today. */
function legacyText(description: string) {
    return [
        h('p', { class: 'style-title-prefix-list' }, 'Groep'),
        h('h3', { class: 'style-title-list' }, 'Kapoenen'),
        h('p', { class: 'style-description-small' }, description),
    ];
}

/** Every row in its own container, so each one is the last row and has no divider. */
function rows(items: VNode[]) {
    return items.map(item => h('div', null, [item]));
}

test('renders the markup and classes of the legacy title, so existing styles keep working', () => {
    const { container } = render(STListItemTitle, { props: { title: 'Kapoenen', prefix: 'Groep' } });

    const prefix = container.querySelector('p.style-title-prefix-list')!;
    expect(prefix.textContent?.trim()).toBe('Groep');
    const title = prefix.nextElementSibling!;
    expect(title.tagName).toBe('H3');
    expect(title.classList.contains('style-title-list')).toBe(true);
    expect(title.textContent?.trim()).toBe('Kapoenen');
});

test('renders no prefix, suffix or modifier classes when they are not set', () => {
    const { container } = render(STListItemTitle, { props: { title: 'Kapoenen' } });

    expect(container.querySelector('.style-title-prefix-list, .title-suffix')).toBeNull();
    expect(container.querySelector('h3')!.className).toBe('style-title-list st-list-item-title');
});

test('uses the heading level, and passes attributes to the heading', () => {
    const { container } = render(STListItemTitle, { props: { title: 'Kapoenen', prefix: 'Groep', level: 2 }, attrs: { 'data-testid': 'group-title' } });

    expect(container.querySelector('h2')?.getAttribute('data-testid')).toBe('group-title');
    expect(container.querySelector('p')?.hasAttribute('data-testid')).toBe(false);
});

test.each([
    [{ size: 'small' }, 'smaller'],
    [{ size: 'large' }, 'larger'],
    [{ bold: true }, 'bolder'],
] as const)('maps %o to the legacy class %s', (props, className) => {
    const { container } = render(STListItemTitle, { props: { title: 'Kapoenen', ...props } });
    const title = container.querySelector('h3')!;
    const plain = document.createElement('h3');
    plain.className = 'style-title-list';
    const legacy = document.createElement('h3');
    legacy.className = 'style-title-list ' + className;
    container.append(plain, legacy);

    expect(title.classList.contains(className)).toBe(true);
    expect(getComputedStyle(title).fontSize).toBe(getComputedStyle(legacy).fontSize);
    expect(getComputedStyle(title).fontWeight).toBe(getComputedStyle(legacy).fontWeight);
    expect([getComputedStyle(title).fontSize, getComputedStyle(title).fontWeight]).not.toEqual([getComputedStyle(plain).fontSize, getComputedStyle(plain).fontWeight]);
});

test('shows the suffix after the title in secondary text, with a gap', () => {
    const { container } = render(STListItemTitle, { props: { title: 'Kapoenen', suffix: '2026-2027' } });
    const title = container.querySelector('h3')!;
    const suffix = title.querySelector('.title-suffix')!;

    expect(suffix.textContent).toBe('2026-2027');
    expect(getComputedStyle(suffix).fontSize).toBe('13px');
    const text = document.createRange();
    text.selectNodeContents([...title.childNodes].find(node => node.textContent === 'Kapoenen')!);
    expect(suffix.getBoundingClientRect().left - text.getBoundingClientRect().right).toBeCloseTo(5, 0);
});

test('keeps a tag in the suffix slot next to a title that wraps', () => {
    const { container } = render(STListItemTitle, {
        props: { title: 'Een lange naam voor een leeftijdsgroep op een smal scherm' },
        slots: { suffix: () => h(STTag, { icon: 'success', label: 'Standaard' }) },
    });
    container.style.width = '260px';
    const title = container.querySelector('h3')!;
    const text = title.querySelector(':scope > span:first-child')!.getBoundingClientRect();
    const tagText = title.querySelector('.st-tag .text')!;
    const tag = title.querySelector('.st-tag')!.getBoundingClientRect();

    // The tag is not cut off
    expect(tagText.scrollWidth).toBeLessThanOrEqual(tagText.clientWidth);

    expect(title.querySelector('.title-suffix')).toBeNull();
    expect(text.height).toBeGreaterThan(30);
    expect(tag.left - text.right).toBeCloseTo(7, 0);
    expect(tag.right).toBeLessThanOrEqual(container.getBoundingClientRect().right);
    // Centered on the wrapped title
    expect(tag.top + tag.height / 2).toBeCloseTo(text.top + text.height / 2, 0);
});

test.each([
    ['medium', 320],
    ['large', 800],
    ['large', 320],
] as const)('leaves the same space above an STSecondaryText as the legacy markup above a description (%s, %i px)', async (size, width) => {
    const original = [window.innerWidth, window.innerHeight] as const;
    onTestFinished(() => page.viewport(...original));
    await page.viewport(width, 600);
    const { container } = render(() => rows([
        h(STListItem, null, { default: () => [h(STListItemTitle, { title: 'Kapoenen', prefix: 'Groep', size }), h(STSecondaryText, { label: '6 - 8 jaar' })] }),
        h(STListItem, null, { default: () => [
            h('p', { class: 'style-title-prefix-list' }, 'Groep'),
            h('h3', { class: ['style-title-list', { larger: size === 'large' }] }, 'Kapoenen'),
            h('p', { class: 'style-description-small' }, '6 - 8 jaar'),
        ] }),
    ]));

    const [row, legacy] = container.querySelectorAll('.st-list-item');
    expect(row.getBoundingClientRect().height).toBeGreaterThan(40);
    expect(row.getBoundingClientRect().height).toBe(legacy.getBoundingClientRect().height);
    const description = row.querySelector('.st-secondary-text')!.getBoundingClientRect();
    const legacyDescription = legacy.querySelector('.style-description-small')!;
    const legacyRow = legacy.getBoundingClientRect();
    expect(description.bottom - row.getBoundingClientRect().top).toBe(legacyDescription.getBoundingClientRect().bottom - legacyRow.top);
});

test('adds no extra space above a legacy description, or below a title without description', () => {
    const { container } = render(() => rows([
        h(STListItem, null, { default: () => [h(STListItemTitle, { title: 'Kapoenen', prefix: 'Groep' }), h('p', { class: 'style-description-small' }, '6 - 8 jaar')] }),
        h(STListItem, null, { default: () => legacyText('6 - 8 jaar') }),
        h(STListItem, null, { default: () => h(STListItemTitle, { title: 'Kapoenen' }) }),
        h(STListItem, null, { default: () => h('h3', { class: 'style-title-list' }, 'Kapoenen') }),
    ]));
    const [mixed, legacy, titleOnly, legacyTitleOnly] = [...container.querySelectorAll('.st-list-item')].map(row => row.getBoundingClientRect().height);

    expect(mixed).toBe(legacy);
    expect(titleOnly).toBe(legacyTitleOnly);
});

test('adds the description space above other content than a paragraph', () => {
    const { container } = render(() => rows([
        h(STListItem, null, { default: () => [h(STListItemTitle, { title: 'Kapoenen' }), h('div', { style: 'height: 20px' })] }),
        h(STListItem, null, { default: () => [h('h3', { class: 'style-title-list' }, 'Kapoenen'), h('div', { style: 'height: 20px' })] }),
    ]));
    const [row, legacy] = [...container.querySelectorAll('.st-list-item')].map(item => item.getBoundingClientRect().height);

    expect(row - legacy).toBe(3);
});

test('moves a long suffix below the title instead of below the button at the right on a phone', () => {
    const { container } = render(() => h(STListItem, { smartphoneLeft: 'inline' }, {
        left: () => h('i', { style: 'display: block; width: 35px; height: 35px' }),
        default: () => h(STListItemTitle, { title: 'Scouts Ruimtereis', bold: true }, { suffix: () => h('span', { style: 'width: 180px' }, 'acct_1A2B3C4D5E6F7G8H') }),
        right: () => h('button', { style: 'width: 24px; height: 24px' }),
    }));
    container.style.width = '360px';
    const title = container.querySelector('h3 > span:first-child')!.getBoundingClientRect();
    const suffix = container.querySelector('.st-list-item-title-suffix > span')!.getBoundingClientRect();

    expect(suffix.width).toBe(180);
    expect(suffix.top).toBeGreaterThanOrEqual(title.bottom);
    expect(suffix.right).toBeLessThanOrEqual(container.querySelector('button')!.getBoundingClientRect().left);
});

test('passes a class to the heading, and shows the suffix slot instead of the suffix prop', () => {
    const { container } = render(STListItemTitle, {
        props: { title: 'Kapoenen', prefix: 'Groep', suffix: '2026-2027', size: 'large', bold: true },
        attrs: { class: 'group-title' },
        slots: { suffix: () => h('span', { class: 'tag' }, 'Standaard') },
    });
    const title = container.querySelector('h3')!;

    expect([...title.classList]).toEqual(expect.arrayContaining(['style-title-list', 'larger', 'bolder', 'group-title']));
    expect(container.querySelector('p')!.classList.contains('group-title')).toBe(false);
    expect(title.textContent).toBe('KapoenenStandaard');
});

test('places the left slot centered before the title, also when it appears later', async () => {
    const showThumbnail = ref(false);
    const { container } = render(() => h(STListItemTitle, { title: 'Kapoenen', suffix: '2026-2027', level: 4 }, showThumbnail.value ? { left: () => h('i', { style: 'width: 20px; height: 20px' }) } : {}));
    expect(container.querySelector('h4')!.textContent?.trim()).toBe('Kapoenen2026-2027');

    showThumbnail.value = true;
    await nextTick();
    const thumbnail = container.querySelector('h4 > i')!.getBoundingClientRect();
    const text = container.querySelector('h4 > span')!.getBoundingClientRect();
    expect(text.left).toBeGreaterThan(thumbnail.right);
    expect(text.top + text.height / 2).toBeCloseTo(thumbnail.top + thumbnail.height / 2, 0);
    expect(container.querySelector('h4')!.textContent?.trim()).toBe('Kapoenen2026-2027');
});
