import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import STListItemArrow from './STListItemArrow.vue';

test('shows the same gray arrow as the legacy icon, hidden from assistive technology', () => {
    const { container } = render(STListItemArrow);
    const arrow = container.querySelector('.icon.arrow-right-small')!;

    const legacy = document.createElement('span');
    legacy.className = 'icon arrow-right-small gray';
    container.append(legacy);

    // The color of the surrounding text must not reach the arrow
    container.style.color = 'rgb(1, 2, 3)';
    expect(getComputedStyle(arrow).color).toBe(getComputedStyle(legacy).color);
    expect(getComputedStyle(arrow).color).not.toBe('rgb(1, 2, 3)');
    expect(getComputedStyle(arrow).width).toBe(getComputedStyle(legacy).width);
    expect(getComputedStyle(arrow, '::before').content).toBe(getComputedStyle(legacy, '::before').content);
    expect(arrow.getAttribute('aria-hidden')).toBe('true');
});
