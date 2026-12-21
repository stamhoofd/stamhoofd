import '@stamhoofd/scss/base/text-styles-output.scss';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import { loadLegacyStylesLast } from '../../tests/legacyStyles.ts';
import STCountBadge from './STCountBadge.vue';

const properties = ['height', 'min-width', 'padding', 'border-radius', 'background-color', 'color', 'font-size', 'font-weight', 'line-height', 'text-align', 'vertical-align', 'box-sizing'];

test('shows the count as text', () => {
    const { container } = render(STCountBadge, { props: { count: 12 } });

    expect(container.textContent).toBe('12');
});

test.each([
    [undefined, 'primary'],
    ['primary', 'primary'],
    ['secondary', 'secundary'],
    ['tertiary', 'tertiary'],
    ['success', 'success'],
    ['warning', 'warn'],
    ['error', 'error'],
    ['gray', 'gray'],
] as const)('variant %s looks like the legacy style-bubble %s', (variant, legacyClass) => {
    const screen = render(() => h('div', [
        h(STCountBadge, { count: 3, variant }),
        h('span', { class: `style-bubble ${legacyClass} legacy` }, '3'),
    ]));
    expect(loadLegacyStylesLast()).toBeGreaterThan(0);
    const badge = screen.container.querySelector('.st-count-badge')!;
    const legacy = screen.container.querySelector('.legacy')!;

    for (const property of properties) {
        expect(getComputedStyle(badge).getPropertyValue(property), property).toBe(getComputedStyle(legacy).getPropertyValue(property));
    }
    expect(badge.getBoundingClientRect().height).toBe(22);
});

test('the small size looks like the style-bubble in the corner of a legacy avatar', () => {
    const screen = render(() => h('div', [
        h(STCountBadge, { count: 3, size: 'small' }),
        h('figure', { class: 'style-image-with-icon gray' }, [
            h('figure', [h('span', { class: 'icon small membership-filled' })]),
            h('aside', [h('span', { class: 'style-bubble primary legacy' }, '3')]),
        ]),
    ]));
    loadLegacyStylesLast();
    const badge = screen.container.querySelector('.st-count-badge')!;
    const legacy = screen.container.querySelector('.legacy')!;

    for (const property of [...properties, 'max-width', 'text-overflow', 'white-space', 'overflow']) {
        expect(getComputedStyle(badge).getPropertyValue(property), property).toBe(getComputedStyle(legacy).getPropertyValue(property));
    }
    expect(badge.getBoundingClientRect().height).toBe(16);
});

test('a small badge truncates a long count', () => {
    const { container } = render(STCountBadge, { props: { count: 1234567890, size: 'small' } });

    expect(container.querySelector('.st-count-badge')!.getBoundingClientRect().width).toBe(42);
});
