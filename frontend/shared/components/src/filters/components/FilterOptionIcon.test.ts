import { File, Image, Resolution } from '@stamhoofd/structures';
import { describe, expect, test, vi } from 'vitest';
import { cdp } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import type { FilterOptionVisual } from '../FilterOptionVisual';
import FilterOptionIcon from './FilterOptionIcon.vue';

function renderIcon(option: FilterOptionVisual, size?: 'small' | 'medium' | 'large') {
    return render(FilterOptionIcon, { props: { option, size } }).container;
}

describe('FilterOptionIcon', () => {
    test('shows the image of an option', () => {
        const image = Image.create({
            source: new File({ id: 'photo', server: 'https://files.example.com', path: 'kapoenen.jpg', size: 1000 }),
        });
        const container = renderIcon({ image, icon: 'group' });

        expect(container.querySelector('img')?.getAttribute('src')).toBe('https://files.example.com/kapoenen.jpg');
        expect(container.querySelector('.st-icon.group')).toBeNull();
    });

    test('shows the logo of an option over its image', () => {
        const image = Image.create({
            source: new File({ id: 'photo', server: 'https://files.example.com', path: 'kapoenen.jpg', size: 1000 }),
        });
        const container = renderIcon({ src: '/logo.svg', image, icon: 'card' });

        expect(container.querySelector('img')?.getAttribute('src')).toBe('/logo.svg');
        expect(container.querySelector('.st-icon.card')).toBeNull();
    });

    test('shows the initials of an option without an image, in its color', () => {
        const container = renderIcon({ image: null, initials: { letters: 'JG', color: '#006622' }, icon: 'group' });
        const thumbnail = container.querySelector<HTMLElement>('.st-thumbnail');

        expect(thumbnail?.dataset.kind).toBe('initials');
        expect(thumbnail?.querySelector('.initials')?.getAttribute('data-initials')).toBe('JG');
        expect(thumbnail?.style.getPropertyValue('--st-thumbnail-hue')).toBe('140deg');
        expect(container.querySelector('.st-icon.group')).toBeNull();
    });

    test('shows the image of an option over its initials', () => {
        const image = Image.create({
            source: new File({ id: 'photo', server: 'https://files.example.com', path: 'kapoenen.jpg', size: 1000 }),
        });
        const container = renderIcon({ image, initials: { letters: 'K', color: null } });

        expect(container.querySelector('img')).not.toBeNull();
        expect(container.querySelector('.initials')).toBeNull();
    });

    test('shows a large image at 36 px, from a resolution of at least that size', () => {
        const file = (path: string) => new File({ id: path, server: 'https://files.example.com', path, size: 1000 });
        const image = Image.create({
            source: file('weekend.jpg'),
            resolutions: [new Resolution({ file: file('weekend-small.jpg'), width: 32, height: 18 }), new Resolution({ file: file('weekend-medium.jpg'), width: 128, height: 72 })],
        });
        const container = renderIcon({ image, largeImage: true }, 'large');

        expect(container.querySelector('img')?.getAttribute('src')).toBe('https://files.example.com/weekend-medium.jpg');
        expect(container.querySelector('.st-thumbnail')!.getBoundingClientRect().width).toBe(36);
    });

    test('shows small initials in a pill', () => {
        const container = renderIcon({ initials: { letters: 'JG', color: null } }, 'small');

        expect(container.querySelector('.st-thumbnail')!.getBoundingClientRect().width).toBe(14);
    });

    test('shows the icon of an option in its color', () => {
        const container = renderIcon({ icon: 'clock', color: 'secondary' });
        const icon = container.querySelector('.st-icon.clock');

        expect(icon?.getAttribute('data-variant')).toBe('secondary');
        expect(icon?.getAttribute('data-size')).toBe('small');
        expect(container.querySelector('img')).toBeNull();
    });

    test('shows an icon without a color in a square as large as an image, but not in a pill or on the right of a row', () => {
        const container = renderIcon({ icon: 'bank' });
        expect(container.querySelector('.st-thumbnail')!.getBoundingClientRect().width).toBe(20);
        expect(container.querySelector('.st-icon.bank')!.getBoundingClientRect().width).toBe(16);

        for (const size of ['small', 'large'] as const) {
            const container = renderIcon({ icon: 'bank' }, size);
            expect(container.querySelector('.st-thumbnail')).toBeNull();
            expect(container.querySelector('.st-icon.bank')).not.toBeNull();
        }
    });

    test('shows the icon of an image that fails to load in the same color as the icons of the other options', async () => {
        const failed = renderIcon({ src: 'data:image/png;base64,broken', icon: 'card' });
        const icon = renderIcon({ icon: 'bank' }).querySelector('.st-icon.bank')!;

        await vi.waitFor(() => expect(failed.querySelector('.st-icon.card')).not.toBeNull());
        expect(getComputedStyle(failed.querySelector('.st-icon.card')!).color).toBe(getComputedStyle(icon).color);
    });

    test('on touch screens, shows a 24 px image in a list, from a resolution of at least that size, and a 14 px image in a pill', async () => {
        const file = (path: string) => new File({ id: path, server: 'https://files.example.com', path, size: 1000 });
        const image = Image.create({
            source: file('kapoenen.jpg'),
            resolutions: [new Resolution({ file: file('kapoenen-20.jpg'), width: 20, height: 20 }), new Resolution({ file: file('kapoenen-24.jpg'), width: 24, height: 24 })],
        });
        expect(renderIcon({ image }).querySelector('img')?.getAttribute('src')).toBe('https://files.example.com/kapoenen-20.jpg');

        await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
        try {
            const container = renderIcon({ image });
            expect(container.querySelector('img')?.getAttribute('src')).toBe('https://files.example.com/kapoenen-24.jpg');
            expect(container.querySelector('.st-thumbnail')!.getBoundingClientRect().width).toBe(24);
            expect(renderIcon({ image }, 'small').querySelector('.st-thumbnail')!.getBoundingClientRect().width).toBe(14);

            // The square of an icon grows with the images, the icon itself does not
            const iconContainer = renderIcon({ icon: 'bank' });
            expect(iconContainer.querySelector('.st-thumbnail')!.getBoundingClientRect().width).toBe(24);
            expect(iconContainer.querySelector('.st-icon.bank')!.getBoundingClientRect().width).toBe(16);
        } finally {
            await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: false });
        }
    });

    test('shows nothing for an option without an image or icon', () => {
        const container = renderIcon({ image: null });

        expect(container.querySelector('img')).toBeNull();
        expect(container.querySelector('.st-icon')).toBeNull();
    });
});
