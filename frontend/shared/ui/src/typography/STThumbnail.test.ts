import '@stamhoofd/scss/base/text-styles-output.scss';
import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { expect, test } from 'vitest';
import { cdp, page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import { drawnColor } from '../../tests/color.ts';
import { paymentLogo, welpen } from '../../tests/sampleImages.ts';
import STThumbnail from './STThumbnail.vue';

const brokenImage = 'data:image/png;base64,invalid';

test('renders nothing without an image, initials or icon', () => {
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
    // Like the group avatars in the sidebar
    ['medium', 20, 5],
    [undefined, 20, 5],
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

test.each([
    ['small', 14, '3px'],
    ['medium', 24, '6px'],
    ['large', 36, '9px'],
] as const)('with largerOnTouch, size %s is %i px on touch screens', async (size, pixels, radius) => {
    await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    try {
        const { container } = render(STThumbnail, { props: { src: welpen, size, largerOnTouch: true } });
        const thumbnail = container.querySelector('.st-thumbnail')!;

        expect(thumbnail.getBoundingClientRect().width).toBe(pixels);
        expect(thumbnail.getBoundingClientRect().height).toBe(pixels);
        expect(getComputedStyle(thumbnail).borderRadius).toBe(radius);
    } finally {
        await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: false });
    }
});

test('stays 20 px on touch screens without largerOnTouch, and with it on other screens', async () => {
    const width = (largerOnTouch: boolean) => render(STThumbnail, { props: { src: welpen, largerOnTouch } }).container.querySelector('.st-thumbnail')!.getBoundingClientRect().width;

    expect(width(true)).toBe(20);
    await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    try {
        expect(width(false)).toBe(20);
    } finally {
        await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: false });
    }
});

test.each([
    ['W', '10px', '12px'],
    ['JG', '8px', '10px'],
])('with largerOnTouch, the initials %s grow from %s to %s on touch screens', async (initials, normal, touch) => {
    const { container } = render(STThumbnail, { props: { initials, largerOnTouch: true } });
    const fontSize = () => getComputedStyle(container.querySelector('.initials')!).fontSize;

    expect(fontSize()).toBe(normal);
    await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    try {
        expect(fontSize()).toBe(touch);
    } finally {
        await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: false });
    }
});

test('a medium icon uses the bold glyph of an icon that has one, like a small STIcon', () => {
    const { container } = render(STThumbnail, { props: { icon: 'clock' } });

    expect(getComputedStyle(container.querySelector('.fallback-icon')!, '::before').content).toBe(legacyGlyph('tiny clock'));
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

test('shows the initials on a square in the hue of the color, when there is no image', () => {
    const { container } = render(STThumbnail, { props: { initials: 'JG', color: '#006622', icon: 'group', size: 'large' } });
    const thumbnail = container.querySelector<HTMLElement>('.st-thumbnail')!;
    const initials = thumbnail.querySelector('.initials')!;

    expect(thumbnail.dataset.kind).toBe('initials');
    expect(initials.getAttribute('data-initials')).toBe('JG');
    expect(getComputedStyle(initials, '::before').content).toBe('"JG"');
    // Not text: a name or pill beside it reads without the letters
    expect(thumbnail.textContent).toBe('');
    expect(initials.getAttribute('aria-hidden')).toBe('true');
    expect(thumbnail.querySelector('.icon')).toBeNull();
    expect(thumbnail.style.getPropertyValue('--st-thumbnail-hue')).toBe('140deg');
    expect(thumbnail.style.getPropertyValue('--st-thumbnail-saturation-factor')).toBe('1');
    // The light and dark tones of the primary color (#dfe9ff and #001f61) in hue 140
    expect(getComputedStyle(thumbnail).backgroundColor).toBe('rgb(223, 255, 234)');
    expect(getComputedStyle(thumbnail).color).toBe('rgb(0, 97, 32)');
});

test('inverts the lightness of the initials in dark mode', () => {
    const { container } = render(STThumbnail, { props: { initials: 'JG', color: '#006622', size: 'large' } });
    const thumbnail = container.querySelector<HTMLElement>('.st-thumbnail')!;
    container.style.setProperty('--is-dark-mode', '1');

    expect(getComputedStyle(thumbnail).backgroundColor).toBe('rgb(0, 73, 24)');

    // On a raised surface, such as a menu, only the square becomes as much lighter as the surface
    const { color } = getComputedStyle(thumbnail);
    container.style.setProperty('--dark-raised-lightness', '10%');
    expect(getComputedStyle(thumbnail).backgroundColor).toBe('rgb(0, 124, 41)');
    expect(getComputedStyle(thumbnail).color).toBe(color);
});

test('uses the primary color for initials without a color, or with a color that is not a hex color', () => {
    for (const color of [undefined, null, 'red']) {
        const { container } = render(STThumbnail, { props: { initials: 'K', color } });
        const thumbnail = container.querySelector<HTMLElement>('.st-thumbnail')!;

        expect(thumbnail.hasAttribute('data-colored')).toBe(false);
        expect(thumbnail.style.getPropertyValue('--st-thumbnail-hue')).toBe('');
    }
});

test('reads the hue of a short hex color', () => {
    const { container } = render(STThumbnail, { props: { initials: 'K', color: '#06f' } });

    expect(container.querySelector<HTMLElement>('.st-thumbnail')!.style.getPropertyValue('--st-thumbnail-hue')).toBe('216deg');
});

test.each([
    ['small', 'jg', 'JG'],
    ['medium', 'jg', 'JG'],
    ['medium', 'K', 'K'],
    ['small', 'ssj', 'SS'],
    ['medium', 'ssj', 'SS'],
    ['large', 'jg', 'JG'],
    ['large', 'ssj', 'SSJ'],
    ['large', 'ABCD', 'ABC'],
] as const)('at size %s, initials %s show as %s', (size, initials, visible) => {
    const { container } = render(STThumbnail, { props: { initials, size } });

    expect(container.querySelector('.initials')!.getAttribute('data-initials')).toBe(visible);
});

test.each(['small', 'medium'] as const)('at size %s, two letters fit inside the square with a margin', (size) => {
    const { container } = render(STThumbnail, { props: { initials: 'JG', size } });
    const initials = container.querySelector('.initials')!;
    const square = container.querySelector('.st-thumbnail')!.getBoundingClientRect();

    expect(initials.getAttribute('data-initials')).toBe('JG');
    expect(initials.getBoundingClientRect().width).toBeLessThanOrEqual(square.width - 2);
});

test('two letters at large size keep the spacing of the legacy avatars', () => {
    const { container } = render(STThumbnail, { props: { initials: 'JG', size: 'large' } });

    expect(getComputedStyle(container.querySelector('.initials')!).letterSpacing).toBe('normal');
});

test('prefers the image over the initials, and falls back to the initials when the image fails to load', async () => {
    const screen = render(STThumbnail, { props: { src: welpen, initials: 'W', icon: 'group' } });
    expect(screen.container.querySelector('img')).not.toBeNull();
    expect(screen.container.querySelector('.initials')).toBeNull();

    await screen.rerender({ src: brokenImage, initials: 'W', icon: 'group' });

    await expect.poll(() => screen.container.querySelector('.initials')?.getAttribute('data-initials')).toBe('W');
    expect(screen.container.querySelector('.icon')).toBeNull();
});

test.each([
    [undefined, 36],
    ['24px', 24],
])('a large thumbnail follows --block-width (%s)', (blockWidth, pixels) => {
    const { container } = render(STThumbnail, { props: { initials: 'JG', size: 'large' } });
    if (blockWidth) {
        container.style.setProperty('--block-width', blockWidth);
    }
    const thumbnail = container.querySelector('.st-thumbnail')!;

    expect(thumbnail.getBoundingClientRect().width).toBe(pixels);
    expect(getComputedStyle(thumbnail).borderRadius).toBe(pixels / 4 + 'px');
});

test.each([
    [undefined, '28px', 7],
    ['fixed', '28px', 9],
    ['fixed', '36px', 9],
] as const)('a large thumbnail with radius %s has at --block-width %s a corner radius of %i px', (radius, blockWidth, pixels) => {
    const { container } = render(STThumbnail, { props: { src: welpen, radius, size: 'large' } });
    container.style.setProperty('--block-width', blockWidth);

    expect(getComputedStyle(container.querySelector('img')!).borderRadius).toBe(pixels + 'px');
});

test('shows a large icon on a square in the color of its variant, and a small icon without a square', () => {
    const large = render(STThumbnail, { props: { icon: 'email', variant: 'error', size: 'large' } });
    const error = 'rgb(1, 2, 3)';
    large.container.style.setProperty('--color-error-background', error);
    const thumbnail = large.container.querySelector('.st-thumbnail')!;

    expect(getComputedStyle(thumbnail).backgroundColor).toBe(error);
    expect(thumbnail.querySelector('.icon')!.getBoundingClientRect().width).toBe(20);

    const small = render(STThumbnail, { props: { icon: 'email', variant: 'error', size: 'small' } });
    expect(getComputedStyle(small.container.querySelector('.st-thumbnail')!).backgroundColor).toBe('rgba(0, 0, 0, 0)');
});

test('shows a decorative badge in the bottom right corner, only at large size', () => {
    const large = render(STThumbnail, { props: { initials: 'JG', badge: 'clock', badgeVariant: 'warning', size: 'large' } });
    const thumbnail = large.container.querySelector('.st-thumbnail')!.getBoundingClientRect();
    const badge = large.container.querySelector('.badge')!;
    const badgeRect = badge.getBoundingClientRect();
    const icon = badge.querySelector('.icon.clock')!;

    expect(icon.getAttribute('data-variant')).toBe('warning');
    expect(icon.getAttribute('aria-hidden')).toBe('true');
    expect(badgeRect.left + badgeRect.width / 2).toBeCloseTo(thumbnail.right, 0);
    expect(badgeRect.top + badgeRect.height / 2).toBeCloseTo(thumbnail.bottom, 0);

    large.container.style.setProperty('--block-width', '18px');
    expect(badge.getBoundingClientRect().width).toBeCloseTo(badgeRect.width / 2, 0);

    const medium = render(STThumbnail, { props: { initials: 'JG', badge: 'clock' } });
    expect(medium.container.querySelector('.badge')).toBeNull();
});

test('shows a count in the bottom right corner instead of the badge icon, only at large size', () => {
    const large = render(STThumbnail, { props: { icon: 'membership-filled', variant: 'gray', badge: 'clock', count: 3, size: 'large' } });
    const thumbnail = large.container.querySelector('.st-thumbnail')!.getBoundingClientRect();
    const corner = large.container.querySelector('.count')!;
    const cornerRect = corner.getBoundingClientRect();
    const count = corner.querySelector('.st-count-badge')!;

    expect(count.textContent).toBe('3');
    expect(count.getAttribute('data-size')).toBe('small');
    expect(large.container.querySelector('.badge')).toBeNull();
    // A ring of 2 px in the background color around the 16 px badge, like the aside of the legacy avatars
    expect(cornerRect.height).toBe(20);
    const background = 'rgb(254, 253, 252)';
    large.container.style.setProperty('--color-background', background);
    expect(getComputedStyle(corner).backgroundColor).toBe(background);
    expect(cornerRect.left + cornerRect.width / 2).toBeCloseTo(thumbnail.right, 0);
    expect(cornerRect.top + cornerRect.height / 2).toBeCloseTo(thumbnail.bottom, 0);

    large.container.style.setProperty('--block-width', '18px');
    expect(corner.getBoundingClientRect().height).toBeCloseTo(cornerRect.height / 2, 0);

    const medium = render(STThumbnail, { props: { icon: 'membership-filled', count: 3 } });
    expect(medium.container.querySelector('.st-count-badge')).toBeNull();
});

test('shows no count when it is null', () => {
    const { container } = render(STThumbnail, { props: { icon: 'membership-filled', count: null, size: 'large' } });

    expect(container.querySelector('.st-count-badge')).toBeNull();
});

test('shows the progress as a ring in the bottom right corner, only at large size and above 0', () => {
    const large = render(STThumbnail, { props: { icon: 'group', variant: 'gray', progress: 0.25, size: 'large' } });
    const thumbnail = large.container.querySelector('.st-thumbnail')!.getBoundingClientRect();
    const corner = large.container.querySelector('.progress')!;
    const cornerRect = corner.getBoundingClientRect();
    const background = 'rgb(254, 253, 252)';
    large.container.style.setProperty('--color-background', background);

    expect(corner.querySelector('.st-progress-ring')).not.toBeNull();
    // The 16 px ring on a circle of 20 px, like the aside of the legacy avatars
    expect(cornerRect.width).toBe(20);
    expect(cornerRect.height).toBe(20);
    expect(getComputedStyle(corner).backgroundColor).toBe(background);
    expect(cornerRect.left + cornerRect.width / 2).toBeCloseTo(thumbnail.right, 0);
    expect(cornerRect.top + cornerRect.height / 2).toBeCloseTo(thumbnail.bottom, 0);

    large.container.style.setProperty('--block-width', '18px');
    expect(corner.getBoundingClientRect().height).toBeCloseTo(cornerRect.height / 2, 0);

    const medium = render(STThumbnail, { props: { icon: 'group', progress: 0.25 } });
    expect(medium.container.querySelector('.st-progress-ring')).toBeNull();
    const empty = render(STThumbnail, { props: { icon: 'group', progress: 0, size: 'large' } });
    expect(empty.container.querySelector('.st-progress-ring')).toBeNull();
});

test.each([
    ['badge', { badge: 'success' }],
    ['count', { count: 3 }],
])('shows the %s instead of the progress', (corner, props) => {
    const { container } = render(STThumbnail, { props: { icon: 'group', progress: 0.25, size: 'large', ...props } });

    expect(container.querySelector('.' + corner)).not.toBeNull();
    expect(container.querySelector('.st-progress-ring')).toBeNull();
});

test('shows a contained image at 24 px with a margin in the color of its variant, like the legacy payment method logos', async () => {
    const { container } = render(STThumbnail, { props: { src: paymentLogo, fit: 'contain', variant: 'gray', size: 'large' } });
    const gray = 'rgb(1, 2, 3)';
    container.style.setProperty('--color-background-shade-darker', gray);
    const thumbnail = container.querySelector('.st-thumbnail')!;
    const image = thumbnail.querySelector('img')!;
    await expect.poll(() => image.complete && image.naturalWidth > 0).toBe(true);
    const square = thumbnail.getBoundingClientRect();
    const logo = image.getBoundingClientRect();

    expect(getComputedStyle(thumbnail).backgroundColor).toBe(gray);
    expect(getComputedStyle(thumbnail).borderRadius).toBe('9px');
    expect(square.width).toBe(36);
    expect(logo.width).toBe(24);
    expect(logo.height).toBe(24);
    expect(logo.left - square.left).toBe(6);
    expect(logo.top - square.top).toBe(6);
    expect(getComputedStyle(image).borderRadius).toBe('0px');

    // The logo keeps its size when --block-width makes the square smaller, like in the legacy avatars
    container.style.setProperty('--block-width', '30px');
    expect(thumbnail.getBoundingClientRect().width).toBe(30);
    expect(image.getBoundingClientRect().width).toBe(24);
});

test('a contained image is four fifths of a medium thumbnail', () => {
    const { container } = render(STThumbnail, { props: { src: paymentLogo, fit: 'contain', size: 'medium' } });

    expect(container.querySelector('img')!.getBoundingClientRect().width).toBeCloseTo(16, 1);
});

test('the white variant has a white square with a light shadow, like the legacy white avatars', () => {
    const { container } = render(STThumbnail, { props: { src: paymentLogo, fit: 'contain', variant: 'white', size: 'large' } });
    const white = 'rgb(254, 254, 254)';
    container.style.setProperty('--color-background', white);
    const style = getComputedStyle(container.querySelector('.st-thumbnail')!);

    expect(style.backgroundColor).toBe(white);
    expect(style.boxShadow).toContain('rgba(0, 0, 0, 0.03) 0px 10px 20px 5px');
});

test('the transparent variant shows an icon in the primary color without a square', () => {
    const { container } = render(STThumbnail, { props: { icon: 'search', variant: 'transparent', size: 'large' } });
    const thumbnail = container.querySelector('.st-thumbnail')!;
    const primary = getComputedStyle(render(STThumbnail, { props: { icon: 'search', size: 'large' } }).container.querySelector('.st-thumbnail')!).color;

    expect(getComputedStyle(thumbnail).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(getComputedStyle(thumbnail).color).toBe(primary);
    expect(thumbnail.getBoundingClientRect().width).toBe(36);
});

test('a large icon with its own color keeps it, such as the Stripe icon', () => {
    const { container } = render(STThumbnail, { props: { icon: 'stripe', variant: 'gray', size: 'large' } });

    expect(getComputedStyle(container.querySelector('.fallback-icon')!).color).toBe('rgb(99, 91, 255)');
});

test('an image without fit fills the square without a background', () => {
    const { container } = render(STThumbnail, { props: { src: paymentLogo, size: 'large' } });
    const thumbnail = container.querySelector('.st-thumbnail')!;

    expect(container.querySelector('img')!.getBoundingClientRect().width).toBe(36);
    expect(getComputedStyle(thumbnail).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(getComputedStyle(thumbnail).boxShadow).toBe('none');
});

test('a gray badge has the light gray of a pending status', () => {
    const { container } = render(STThumbnail, { props: { icon: 'bank', variant: 'gray', badge: 'clock', badgeVariant: 'gray', size: 'large' } });
    const gray = 'rgb(1, 2, 3)';
    container.style.setProperty('--color-gray-4', gray);
    const icon = container.querySelector('.badge .icon.clock')!;

    expect(icon.getAttribute('data-variant')).toBeNull();
    expect(getComputedStyle(icon).color).toBe(gray);
});

test('a contained image is never larger than a small large square', () => {
    const { container } = render(STThumbnail, { props: { src: paymentLogo, fit: 'contain', size: 'large' } });
    container.style.setProperty('--block-width', '20px');

    expect(container.querySelector('img')!.getBoundingClientRect().width).toBe(20);
});

/** The content of ::before of a legacy icon with these classes, as the icon font styles set it. */
function legacyGlyph(classes: string) {
    const legacy = document.createElement('span');
    legacy.className = 'icon ' + classes;
    document.body.append(legacy);
    const content = getComputedStyle(legacy, '::before').content;
    legacy.remove();
    return content;
}

test('a badge has the stroke of the legacy avatars instead of a circle', () => {
    const { container } = render(STThumbnail, { props: { initials: 'JG', badge: 'dot', badgeVariant: 'success', size: 'large' } });
    const background = 'rgb(254, 253, 252)';
    container.style.setProperty('--color-background', background);
    const badge = container.querySelector('.badge')!;
    const icon = badge.querySelector('.icon')!;
    const stroke = getComputedStyle(icon, '::after');

    expect(getComputedStyle(badge).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(getComputedStyle(badge).borderRadius).toBe('0px');
    expect(stroke.content).toBe(legacyGlyph('dot'));
    expect(stroke.getPropertyValue('-webkit-text-stroke-width')).toBe('5px');
    expect(stroke.getPropertyValue('-webkit-text-stroke-color')).toBe(background);
});

test('a badge uses the bold glyph of an icon, like a legacy tiny icon', () => {
    const { container } = render(STThumbnail, { props: { initials: 'JG', badge: 'clock', size: 'large' } });
    const icon = container.querySelector('.badge .icon')!;

    expect(legacyGlyph('tiny clock')).not.toBe(legacyGlyph('clock'));
    expect(getComputedStyle(icon, '::before').content).toBe(legacyGlyph('tiny clock'));
    expect(getComputedStyle(icon, '::after').content).toBe(legacyGlyph('tiny clock'));
    expect(icon.getBoundingClientRect().width).toBe(16);
});

test('the badge of an image that fills the square is dark gray, like the legacy avatars with a photo', () => {
    const { container } = render(STThumbnail, { props: { src: welpen, badge: 'clock', size: 'large' } });
    const dark = 'rgb(1, 2, 3)';
    container.style.setProperty('--color-dark', dark);

    expect(getComputedStyle(container.querySelector('.badge .icon')!).color).toBe(dark);
});

test.each([
    [undefined, 20],
    ['large', 24],
] as const)('a large icon with icon size %s is %i px, 1.5 px right of the center like the legacy avatars', (iconSize, pixels) => {
    const { container } = render(STThumbnail, { props: { icon: 'bank', iconSize, size: 'large' } });
    const square = container.querySelector('.st-thumbnail')!.getBoundingClientRect();
    const icon = container.querySelector('.fallback-icon')!.getBoundingClientRect();

    expect(icon.width).toBe(pixels);
    expect(icon.left - square.left).toBe((36 - pixels) / 2 + 1.5);
});

test('stacks several badges from top to bottom in the corner, like the legacy payment rows', () => {
    const { container } = render(STThumbnail, { props: { icon: 'bank', badges: [{ icon: 'undo', variant: 'primary' }, { icon: 'disabled', variant: 'error' }], size: 'large' } });
    const square = container.querySelector('.st-thumbnail')!.getBoundingClientRect();
    const [top, bottom] = [...container.querySelectorAll('.badge .icon')];

    expect(top.classList.contains('undo')).toBe(true);
    expect(top.getAttribute('data-variant')).toBe('primary');
    expect(bottom.classList.contains('disabled')).toBe(true);
    expect(bottom.getAttribute('data-variant')).toBe('error');
    expect(top.getBoundingClientRect().bottom).toBeCloseTo(square.bottom, 0);
    expect(bottom.getBoundingClientRect().top).toBeCloseTo(square.bottom, 0);
    expect(bottom.getBoundingClientRect().left + 8).toBeCloseTo(square.right, 0);
    expect([top, bottom].every(icon => icon.hasAttribute('data-outlined') && icon.getAttribute('data-size') === 'small')).toBe(true);
});

test('a medium badge is a 20 px regular glyph on a circle, like the legacy mandate icons', () => {
    const { container } = render(STThumbnail, { props: { icon: 'bank', badge: 'clock', badgeSize: 'medium', size: 'large' } });
    const background = 'rgb(254, 253, 252)';
    container.style.setProperty('--color-background', background);
    const badge = container.querySelector('.badge')!;
    const icon = badge.querySelector('.icon')!;

    expect(icon.getBoundingClientRect().width).toBe(20);
    expect(icon.hasAttribute('data-outlined')).toBe(false);
    expect(getComputedStyle(icon, '::before').content).toBe(legacyGlyph('clock'));
    expect(getComputedStyle(badge).backgroundColor).toBe(background);
    expect(getComputedStyle(badge).borderRadius).toBe('40px');
});

test('an outlined medium badge is a 20 px regular glyph with an outline instead of a circle', () => {
    const { container } = render(STThumbnail, { props: { icon: 'email', badge: 'clock', badgeSize: 'medium', badgeOutlined: true, size: 'large' } });
    const badge = container.querySelector('.badge')!;
    const icon = badge.querySelector('.icon')!;

    expect(icon.getBoundingClientRect().width).toBe(20);
    expect(getComputedStyle(icon, '::before').content).toBe(legacyGlyph('clock'));
    expect(getComputedStyle(icon, '::after').content).toBe(legacyGlyph('clock'));
    expect(getComputedStyle(badge).backgroundColor).toBe('rgba(0, 0, 0, 0)');
});

test('the white variant puts the legacy shadow around a photo', () => {
    const { container } = render(STThumbnail, { props: { src: welpen, variant: 'white', size: 'large' } });

    expect(getComputedStyle(container.querySelector('.st-thumbnail')!).boxShadow).toContain('rgba(0, 0, 0, 0.03) 0px 10px 20px 5px');
});

test('large initials are centered in a line of the full height, like the legacy avatars', () => {
    const { container } = render(STThumbnail, { props: { initials: 'JG', size: 'large' } });
    container.style.setProperty('--block-width', '35px');

    expect(getComputedStyle(container.querySelector('.initials')!).lineHeight).toBe('35px');
});

test.each([
    [390, undefined, 20],
    [390, 'large', 20],
    [340, undefined, 14],
    [340, 'large', 14],
] as const)('on a %i px wide screen, a large icon with icon size %s is %i px, like the legacy avatars', async (width, iconSize, pixels) => {
    await page.viewport(width, 800);
    try {
        const { container } = render(STThumbnail, { props: { icon: 'bank', iconSize, size: 'large' } });

        expect(container.querySelector('.fallback-icon')!.getBoundingClientRect().width).toBe(pixels);
    } finally {
        await page.viewport(414, 896);
    }
});

test('shows a small icon of the gray variant in the dark color', () => {
    const { container } = render(() => [undefined, 'gray' as const].map(variant => h(STThumbnail, { icon: 'card', variant, size: 'medium' })));
    container.style.setProperty('--color-dark', 'rgb(1, 2, 3)');
    const [standard, gray] = [...container.querySelectorAll('.icon')].map(icon => getComputedStyle(icon).color);

    expect(gray).toBe('rgb(1, 2, 3)');
    expect(standard).not.toBe(gray);
});

test.each([
    ['contain', '24px', 'contain'],
    ['full', '36px', 'contain'],
    ['cover', '36px', 'cover'],
] as const)('fit %s shows the image at %s', (fit, width, objectFit) => {
    const { container } = render(STThumbnail, { props: { src: welpen, fit, size: 'large' } });
    const image = getComputedStyle(container.querySelector('.image')!);

    expect(image.width).toBe(width);
    expect(image.objectFit).toBe(objectFit);
});

test('an image fills the square inside a legacy illustration list, which adds a margin to images on a wide screen', async () => {
    const original = { width: innerWidth, height: innerHeight };
    await page.viewport(900, 600);
    try {
        const { container } = render(() => h('div', { class: 'illustration-list' }, [h('img', { src: welpen }), h(STThumbnail, { src: welpen, size: 'large' })]));
        const [legacyImage, image] = container.querySelectorAll('img');
        const position = ({ left, width }: DOMRect) => ({ left, width });

        expect(getComputedStyle(legacyImage).marginRight).toBe('5px');
        expect(position(image.getBoundingClientRect())).toEqual(position(container.querySelector('.st-thumbnail')!.getBoundingClientRect()));
    } finally {
        await page.viewport(original.width, original.height);
    }
});

test('a large thumbnail is not moved down by the line height of the text around it', () => {
    const { container } = render(() => h('div', { style: 'font-size: 26px; line-height: 60px' }, [h(STThumbnail, { initials: 'JG', size: 'large' })]));

    expect(container.querySelector('.st-thumbnail')!.getBoundingClientRect().top).toBe(container.firstElementChild!.getBoundingClientRect().top);
});

test('the badge of an image with a variant has the color of that variant', () => {
    const { container } = render(STThumbnail, { props: { src: welpen, variant: 'primary', badge: 'clock', size: 'large' } });
    const primary = 'rgb(1, 2, 3)';
    container.style.setProperty('--color-primary-dark', primary);

    expect(getComputedStyle(container.querySelector('.badge .icon')!).color).toBe(primary);
});

test('a full image has the color of its variant around it, except for white', () => {
    const { container } = render(() => ([undefined, 'white', 'primary', 'success'] as const).map(variant => h(STThumbnail, { src: paymentLogo, fit: 'full', variant, size: 'large' })));
    container.style.setProperty('--color-primary-light', 'rgb(1, 2, 3)');
    container.style.setProperty('--color-success-background', 'rgb(4, 5, 6)');

    expect([...container.querySelectorAll('.st-thumbnail')].map(thumbnail => getComputedStyle(thumbnail).backgroundColor)).toEqual(['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)', 'rgb(1, 2, 3)', 'rgb(4, 5, 6)']);
});

test.each([
    ['V', '14.4px', '14px'],
    ['SE', '11.52px', '14px'],
    ['SSJ', '11.52px', '11.52px'],
])('small initials %s are %s instead of %s', (initials, small, medium) => {
    const { container } = render(() => (['small', 'medium'] as const).map(initialsSize => h(STThumbnail, { initials, initialsSize, size: 'large' })));

    expect([...container.querySelectorAll('.initials')].map(element => getComputedStyle(element).fontSize)).toEqual([small, medium]);
});

test('shows another image in dark mode', () => {
    const { container } = render(STThumbnail, { props: { src: welpen, srcDark: paymentLogo, size: 'large' } });
    const source = container.querySelector('source')!;

    expect(source.getAttribute('srcset')).toBe(paymentLogo);
    expect(source.media).toBe('(prefers-color-scheme: dark)');
    expect(container.querySelector('img')!.getAttribute('src')).toBe(welpen);
});

test('a circle is round at every size, with the badge on its edge', () => {
    const { container } = render(() => (['small', 'medium', 'large'] as const).map(size => h(STThumbnail, { initials: 'JG', size, radius: 'circle', badge: 'clock' })));
    const thumbnails = [...container.querySelectorAll('.st-thumbnail')];

    expect(thumbnails.map(thumbnail => getComputedStyle(thumbnail).borderRadius)).toEqual(['50%', '50%', '50%']);
    const circle = thumbnails[2].getBoundingClientRect();
    const badge = container.querySelector('.badge')!.getBoundingClientRect();
    const distance = Math.hypot(badge.x + badge.width / 2 - circle.x - circle.width / 2, badge.y + badge.height / 2 - circle.y - circle.height / 2);
    expect(Math.abs(distance - circle.width / 2)).toBeLessThan(3);
});

test('tries an image again when the connection returns', async () => {
    const { container } = render(STThumbnail, { props: { src: brokenImage, initials: 'JG' } });
    await expect.poll(() => container.querySelector('.initials')).not.toBeNull();

    window.dispatchEvent(new Event('online'));

    await expect.poll(() => container.querySelector('img')).not.toBeNull();
});

test('the hover icon only shows with the mouse on the thumbnail, instead of the initials', async () => {
    const { container } = render(STThumbnail, { props: { initials: 'JG', size: 'large', hoverIcon: 'camera' } });
    const opacity = (selector: string) => getComputedStyle(container.querySelector(selector)!).opacity;
    expect([opacity('.overlay'), opacity('.initials')]).toEqual(['0', '1']);

    await userEvent.hover(container.querySelector('.st-thumbnail')!);

    await expect.poll(() => [opacity('.overlay'), opacity('.initials')]).toEqual(['1', '0']);
});

test('a loading thumbnail always shows its spinner, also with a hover icon', async () => {
    const { container } = render(STThumbnail, { props: { initials: 'JG', size: 'large', hoverIcon: 'camera', loading: true } });

    await expect.poll(() => getComputedStyle(container.querySelector('.overlay')!).opacity).toBe('1');
    expect(container.querySelector('.overlay .spinner')).not.toBeNull();
    expect(container.querySelector('.overlay .icon')).toBeNull();
});

test('draws the svg of an own icon in the color of the thumbnail, at the size of an icon', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="red" d="M0 0h24v24z"/></svg>';
    const { container } = render(STThumbnail, { props: { svg, color: '#0053ff', size: 'large' } });
    const icon = container.querySelector('svg')!;
    expect(icon.getBoundingClientRect().width).toBe(20);
    // An icon of the icon font is moved a little to the right, but an svg is exactly in the middle
    const center = (element: Element) => element.getBoundingClientRect().left + element.getBoundingClientRect().width / 2;
    expect(center(icon)).toBeCloseTo(center(container.querySelector('.st-thumbnail')!));
    expect(getComputedStyle(icon.querySelector('path')!).fill).toBe(getComputedStyle(container.querySelector('.st-thumbnail')!).color);
});

test('an icon has the chosen color itself, and letters a dark tone of it', () => {
    const color = (props: Record<string, unknown>) => {
        const { container } = render(STThumbnail, { props: { ...props, color: '#0053ff', size: 'large' } });
        return drawnColor(getComputedStyle(container.querySelector('.st-thumbnail')!).color);
    };
    expect(color({ icon: 'group' })).toBe('rgb(0, 83, 255)');
    expect(color({ initials: 'JG' })).not.toBe('rgb(0, 83, 255)');
});

test('a small or medium icon with a color shows that color, and stays gray without one', () => {
    const color = (props: Record<string, unknown>) => {
        const { container } = render(STThumbnail, { props: { icon: 'group', ...props } });
        return drawnColor(getComputedStyle(container.querySelector('.fallback-icon')!).color);
    };
    for (const size of ['small', 'medium']) {
        expect(color({ size, color: '#0053ff' })).toBe('rgb(0, 83, 255)');
        expect(color({ size })).not.toBe('rgb(0, 83, 255)');
    }
});

test('a variant other than primary and transparent keeps its own color', () => {
    const color = (props: Record<string, unknown>) => {
        const { container } = render(STThumbnail, { props: { icon: 'group', size: 'large', variant: 'error', ...props } });
        return getComputedStyle(container.querySelector('.st-thumbnail')!).color;
    };
    expect(color({ color: '#0053ff' })).toBe(color({}));
});
