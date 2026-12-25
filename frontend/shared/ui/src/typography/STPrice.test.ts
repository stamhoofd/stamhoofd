import '@stamhoofd/scss/base/text-styles-output.scss';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { drawnColor } from '../../tests/color.ts';
import { loadLegacyStylesLast } from '../../tests/legacyStyles.ts';
import STPrice from './STPrice.vue';

function setTokens(container: HTMLElement) {
    container.style.setProperty('--color-primary', 'rgb(1, 2, 3)');
    container.style.setProperty('--color-error', 'rgb(4, 5, 6)');
    container.style.setProperty('--color-discount', 'rgb(7, 8, 9)');
    container.style.color = 'rgb(10, 11, 12)';
}

test('shows the formatted amount in the color of the surrounding text', () => {
    const { container } = render(STPrice, { props: { label: '€ 12,50' } });
    setTokens(container);
    const price = container.querySelector('.st-price')!;

    expect(container.textContent).toBe('€ 12,50');
    expect(getComputedStyle(price).color).toBe('rgb(10, 11, 12)');
    expect(getComputedStyle(price).fontSize).toBe('15px');
    expect(getComputedStyle(price).fontVariantNumeric).toBe('tabular-nums');
});

test.each([
    ['primary', 'rgb(1, 2, 3)'],
    ['negative', 'rgb(4, 5, 6)'],
] as const)('colors the %s variant', (variant, color) => {
    const { container } = render(STPrice, { props: { label: '€ 12,50', variant } });
    setTokens(container);

    expect(drawnColor(getComputedStyle(container.querySelector('.st-price')!).color)).toBe(color);
});

test.each([['small', '13px'], ['medium', '15px'], ['large', '20px']] as const)('is %s', (size, fontSize) => {
    const { container } = render(STPrice, { props: { label: '€ 12,50', size, variant: 'primary' } });

    expect(getComputedStyle(container.querySelector('.st-price')!).fontSize).toBe(fontSize);
});

test('fades a dimmed amount', () => {
    const { container } = render(STPrice, { props: { label: '(€ 12,50)', dimmed: true } });

    expect(getComputedStyle(container.querySelector('.st-price')!).opacity).toBe('0.6');
});

test('marks the price before a discount as deleted and the new price as inserted', () => {
    const { container } = render(STPrice, { props: { label: '€ 8,00', oldLabel: '€ 10,00', size: 'large' } });
    expect(loadLegacyStylesLast()).toBeGreaterThan(0);
    setTokens(container);
    const oldPrice = container.querySelector('del')!;
    const newPrice = container.querySelector('ins')!;

    expect(oldPrice.textContent).toBe('€ 10,00');
    expect(newPrice.textContent).toBe('€ 8,00');
    expect(getComputedStyle(oldPrice).textDecorationLine).toBe('line-through');
    expect(getComputedStyle(newPrice).textDecorationLine).toBe('none');
    expect(drawnColor(getComputedStyle(newPrice).color)).toBe('rgb(7, 8, 9)');
    expect(getComputedStyle(oldPrice).fontSize).toBe('20px');
    expect(getComputedStyle(newPrice).fontSize).toBe('20px');
    expect(oldPrice.getBoundingClientRect().right).toBeLessThan(newPrice.getBoundingClientRect().left);
});
