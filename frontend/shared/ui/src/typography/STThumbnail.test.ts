import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { welpen } from '../../tests/sampleImages.ts';
import STThumbnail from './STThumbnail.vue';

const brokenImage = 'data:image/png;base64,invalid';

test('renders nothing without an image or icon', () => {
    const { container } = render(STThumbnail);

    expect(container.querySelector('.st-thumbnail')).toBeNull();
});

test('shows a decorative image', async () => {
    const { container } = render(STThumbnail, { props: { src: welpen, icon: 'group' } });
    const image = container.querySelector('img')!;

    expect(image.getAttribute('src')).toBe(welpen);
    expect(image.getAttribute('alt')).toBe('');
    expect(container.querySelector('.icon')).toBeNull();
    await expect.poll(() => image.complete && image.naturalWidth > 0).toBe(true);
});

test('shows a gray, decorative icon without an image', () => {
    const screen = render(STThumbnail, { props: { icon: 'group' } });
    const neutral = 'rgb(122, 123, 124)';
    screen.container.style.setProperty('--color-gray-1', neutral);
    const icon = screen.container.querySelector('.icon.group')!;

    expect(icon.getAttribute('aria-hidden')).toBe('true');
    expect(getComputedStyle(icon).color).toBe(neutral);
    expect(screen.container.querySelector('img')).toBeNull();
});

test.each([
    ['small', 14, 3],
    ['medium', 16, 4],
    [undefined, 16, 4],
] as const)('size %s is %i px with rounded corners', (size, pixels, radius) => {
    const { container } = render(STThumbnail, { props: { src: welpen, size } });
    const thumbnail = container.querySelector('.st-thumbnail')!;
    const image = thumbnail.querySelector('img')!;

    expect(thumbnail.getBoundingClientRect().width).toBe(pixels);
    expect(thumbnail.getBoundingClientRect().height).toBe(pixels);
    expect(image.getBoundingClientRect().width).toBe(pixels);
    expect(getComputedStyle(image).borderRadius).toBe(radius + 'px');
});

test.each([
    ['small', 14],
    ['medium', 16],
] as const)('a %s fallback icon is %i px', (size, pixels) => {
    const { container } = render(STThumbnail, { props: { icon: 'group', size } });
    const icon = container.querySelector('.icon')!;

    expect(icon.getBoundingClientRect().width).toBe(pixels);
    expect(getComputedStyle(icon, '::before').fontSize).toBe(pixels + 'px');
});

test('falls back to the icon when the image fails to load, and tries a new image again', async () => {
    const screen = render(STThumbnail, { props: { src: brokenImage, icon: 'group' } });

    await expect.poll(() => screen.container.querySelector('.icon.group')).not.toBeNull();
    expect(screen.container.querySelector('img')).toBeNull();

    await screen.rerender({ src: welpen, icon: 'group' });

    expect(screen.container.querySelector('img')?.getAttribute('src')).toBe(welpen);
});

test('tries the image again when only the srcset changes', async () => {
    const screen = render(STThumbnail, { props: { src: welpen, srcset: brokenImage + ' 2x', icon: 'group' } });

    await expect.poll(() => screen.container.querySelector('.icon.group')).not.toBeNull();

    await screen.rerender({ src: welpen, srcset: welpen + ' 2x', icon: 'group' });

    expect(screen.container.querySelector('img')?.getAttribute('srcset')).toBe(welpen + ' 2x');
});

test('renders nothing when the image fails to load and there is no icon', async () => {
    const { container } = render(STThumbnail, { props: { src: brokenImage } });

    await expect.poll(() => container.querySelector('.st-thumbnail')).toBeNull();
});
