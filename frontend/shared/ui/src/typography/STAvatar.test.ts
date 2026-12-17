import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { welpen } from '../../tests/sampleImages.ts';
import STAvatar from './STAvatar.vue';

const brokenImage = 'data:image/png;base64,invalid';

test('renders nothing without an icon or image', () => {
    const { container } = render(STAvatar);

    expect(container.querySelector('.st-avatar')).toBeNull();
});

test('shows a decorative icon', () => {
    const { container } = render(STAvatar, { props: { icon: 'clock' } });

    expect(container.querySelector('.st-avatar')?.getAttribute('data-kind')).toBe('icon');
    expect(container.querySelector('.icon.clock')?.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelector('img')).toBeNull();
});

test('shows a decorative image instead of the icon', async () => {
    const { container } = render(STAvatar, { props: { src: welpen, icon: 'group' } });
    const image = container.querySelector('img')!;

    expect(image.getAttribute('src')).toBe(welpen);
    expect(image.getAttribute('alt')).toBe('');
    expect(container.querySelector('.icon')).toBeNull();
    await expect.poll(() => image.complete && image.naturalWidth > 0).toBe(true);
});

test.each([
    ['small', 14, 3],
    ['medium', 16, 4],
    [undefined, 16, 4],
] as const)('size %s is %i px with rounded corners', (size, pixels, radius) => {
    const { container } = render(STAvatar, { props: { src: welpen, size } });
    const avatar = container.querySelector('.st-avatar')!;
    const image = avatar.querySelector('img')!;

    expect(avatar.getBoundingClientRect().width).toBe(pixels);
    expect(avatar.getBoundingClientRect().height).toBe(pixels);
    expect(image.getBoundingClientRect().width).toBe(pixels);
    expect(getComputedStyle(image).borderRadius).toBe(radius + 'px');
});

test.each([
    ['small', 14],
    ['medium', 16],
] as const)('a %s icon glyph is %i px', (size, pixels) => {
    const { container } = render(STAvatar, { props: { icon: 'clock', size } });
    const icon = container.querySelector('.icon')!;

    expect(icon.getBoundingClientRect().width).toBe(pixels);
    expect(getComputedStyle(icon, '::before').fontSize).toBe(pixels + 'px');
});

test.each([
    ['primary', '--color-primary'],
    ['secondary', '--color-secundary'],
    ['tertiary', '--color-tertiary'],
    ['success', '--color-success'],
    ['error', '--color-error'],
    ['warning', '--color-warning'],
] as const)('colors the icon with the %s token', async (variant, token) => {
    const props: InstanceType<typeof STAvatar>['$props'] = { icon: 'clock' };
    const screen = render(STAvatar, { props });
    const neutral = 'rgb(122, 123, 124)';
    const accent = 'rgb(67, 45, 205)';
    screen.container.style.setProperty('--color-gray-1', neutral);
    screen.container.style.setProperty(token, accent);
    const icon = screen.container.querySelector('.icon')!;
    expect(getComputedStyle(icon).color).toBe(neutral);

    await screen.rerender({ ...props, variant });

    expect(getComputedStyle(icon).color).toBe(accent);
});

test('falls back to the icon when the image fails to load, and tries a new image again', async () => {
    const screen = render(STAvatar, { props: { src: brokenImage, icon: 'group' } });

    await expect.poll(() => screen.container.querySelector('.icon.group')).not.toBeNull();
    expect(screen.container.querySelector('img')).toBeNull();

    await screen.rerender({ src: welpen, icon: 'group' });

    expect(screen.container.querySelector('img')?.getAttribute('src')).toBe(welpen);
});

test('tries the image again when only the srcset changes', async () => {
    const screen = render(STAvatar, { props: { src: welpen, srcset: brokenImage + ' 2x', icon: 'group' } });

    await expect.poll(() => screen.container.querySelector('.icon.group')).not.toBeNull();

    await screen.rerender({ src: welpen, srcset: welpen + ' 2x', icon: 'group' });

    expect(screen.container.querySelector('img')?.getAttribute('srcset')).toBe(welpen + ' 2x');
});

test('renders nothing when the image fails to load and there is no icon', async () => {
    const { container } = render(STAvatar, { props: { src: brokenImage } });

    await expect.poll(() => container.querySelector('.st-avatar')).toBeNull();
});
