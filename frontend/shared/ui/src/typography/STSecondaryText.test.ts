import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { drawnColor } from '../../tests/color.ts';
import STSecondaryText from './STSecondaryText.vue';

test('wraps the full label separately from its optional decorative icon', async () => {
    const label = 'Eerste lijn\nTweede lijn';
    const props: InstanceType<typeof STSecondaryText>['$props'] = { label };
    const screen = render(STSecondaryText, { props });
    const detail = screen.container.querySelector('.st-secondary-text')!;
    expect(detail.querySelector('.detail-icon')).toBeNull();

    const neutral = 'rgb(122, 123, 124)';
    const warning = 'rgb(225, 135, 44)';
    screen.container.style.setProperty('--color-gray-1', neutral);
    screen.container.style.setProperty('--color-warning', warning);
    await screen.rerender({ label, icon: 'warning' });
    const textColor = getComputedStyle(detail.lastElementChild!).color;
    expect(getComputedStyle(detail.querySelector('.detail-icon')!).color).toBe(neutral);
    expect(textColor).not.toBe(warning);

    await screen.rerender({ label, icon: 'warning', variant: 'warning' });
    expect(detail.querySelector('.detail-icon')?.getAttribute('aria-hidden')).toBe('true');
    expect(drawnColor(getComputedStyle(detail.querySelector('.detail-icon')!).color)).toBe(warning);
    expect(getComputedStyle(detail.lastElementChild!).color).toBe(textColor);
    expect(detail.lastElementChild?.textContent).toBe(label);

    const text = detail.lastElementChild!.firstChild!;
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, 1);
    const firstLine = range.getBoundingClientRect().top;
    range.setStart(text, label.length - 1);
    range.setEnd(text, label.length);
    expect(range.getBoundingClientRect().top).toBeGreaterThan(firstLine);
});

test('wraps an unbroken label beside the icon in a narrow row', () => {
    const label = 'Ontmoetingscentrum'.repeat(4);
    const { container } = render(STSecondaryText, { props: { icon: 'location', label } });
    container.style.width = '120px';
    const detail = container.querySelector('.st-secondary-text')!;
    expect(detail.scrollWidth).toBeLessThanOrEqual(detail.clientWidth);
    expect(detail.getBoundingClientRect().height).toBeGreaterThan(parseFloat(getComputedStyle(detail).lineHeight));
});

test('is darker with contrast', () => {
    const getColor = (contrast: boolean) => getComputedStyle(render(STSecondaryText, { props: { label: 'Even geduld', contrast } }).container.querySelector('.st-secondary-text')!).color;
    expect(getColor(true)).not.toBe(getColor(false));
});
