import { File, Image } from '@stamhoofd/structures';
import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import type { FilterOptionVisual } from '../FilterOptionVisual';
import FilterOptionIcon from './FilterOptionIcon.vue';

function renderIcon(option: FilterOptionVisual) {
    return render(FilterOptionIcon, { props: { option } }).container;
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

    test('shows the icon of an option in its color', () => {
        const container = renderIcon({ icon: 'clock', color: 'secondary' });
        const icon = container.querySelector('.st-icon.clock');

        expect(icon?.getAttribute('data-variant')).toBe('secondary');
        expect(icon?.getAttribute('data-size')).toBe('small');
        expect(container.querySelector('img')).toBeNull();
    });

    test('shows nothing for an option without an image or icon', () => {
        const container = renderIcon({ image: null });

        expect(container.querySelector('img')).toBeNull();
        expect(container.querySelector('.st-icon')).toBeNull();
    });
});
