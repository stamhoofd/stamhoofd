import '@stamhoofd/scss/components/icons.scss';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import STIconContainer from './STIconContainer.vue';

test('shows a decorative icon without a badge', () => {
    const { container } = render(STIconContainer, { props: { icon: 'key' } });
    const root = container.querySelector('figure.style-image-with-icon')!;

    expect(root.querySelector('figure > .icon.key')?.getAttribute('aria-hidden')).toBe('true');
    expect(root.querySelector('aside')).toBeNull();
    expect([...root.classList]).toEqual(['style-image-with-icon', 'st-icon-container']);
});

test('shows the badge in the corner', () => {
    const { container } = render(STIconContainer, { props: { icon: 'key', badge: 'add' } });

    expect(container.querySelector('aside > .icon.add')?.getAttribute('aria-hidden')).toBe('true');
});

test.each([
    ['secondary', 'secundary'],
    ['tertiary', 'tertiary'],
    ['success', 'success'],
    ['warning', 'warning'],
    ['error', 'error'],
    ['neutral', 'gray'],
] as const)('variant %s uses the existing class %s', (variant, className) => {
    const { container } = render(STIconContainer, { props: { icon: 'key', variant } });

    expect(container.querySelector('.style-image-with-icon')!.classList.contains(className)).toBe(true);
});
