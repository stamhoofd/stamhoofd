import '@stamhoofd/scss/base/text-styles-output.scss';
import '@stamhoofd/scss/components/icons.scss';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STDefinition from './STDefinition.vue';
import STIcon from './STIcon.vue';

test('shows the label as a heading above the value', async () => {
    const screen = render(STDefinition, { props: { label: 'Naam', value: 'Lotte Peeters' } });
    const label = screen.container.querySelector('h3')!;
    const value = screen.container.querySelector('p')!;

    await expect.element(screen.getByRole('heading', { level: 3, name: 'Naam' })).toBeInTheDocument();
    expect(value.textContent).toBe('Lotte Peeters');
    expect(label.getBoundingClientRect().bottom).toBeLessThanOrEqual(value.getBoundingClientRect().top);
    expect(getComputedStyle(label).textTransform).toBe('uppercase');
    expect(getComputedStyle(value).fontSize).toBe('17px');
});

test('keeps the line breaks of a text value', () => {
    const { container } = render(STDefinition, { props: { label: 'Opmerkingen', value: 'Na 18 uur.\nBel aan.' } });
    const value = container.querySelector('p')!;
    const lineHeight = parseFloat(getComputedStyle(value).lineHeight);

    expect(value.getBoundingClientRect().height).toBeCloseTo(lineHeight * 2, 0);
});

test('shows a gray placeholder when there is no value', async () => {
    const { container, rerender } = render(STDefinition, { props: { label: 'Tags', value: '', placeholder: 'Geen' } });
    container.style.setProperty('--color-gray-4', 'rgb(1, 2, 3)');
    container.style.setProperty('--color-dark', 'rgb(4, 5, 6)');
    const value = container.querySelector('p')!;

    expect(value.textContent).toBe('Geen');
    expect(getComputedStyle(value).color).toBe('rgb(1, 2, 3)');

    await rerender({ value: 'Kookploeg' });
    expect(value.textContent).toBe('Kookploeg');
    expect(getComputedStyle(value).color).toBe('rgb(4, 5, 6)');
});

test('shows other content in the default slot and passes attributes to the value', () => {
    const { container } = render(STDefinition, {
        props: { label: 'Website', value: 'ignored' },
        attrs: { 'data-testid': 'website' },
        slots: { default: () => h('a', { href: 'https://www.example.com' }, 'www.example.com') },
    });
    const value = container.querySelector('p')!;

    expect(value.dataset.testid).toBe('website');
    expect(value.querySelector('a')?.textContent).toBe('www.example.com');
    expect(value.textContent).toBe('www.example.com');
    expect(container.querySelector('h3')!.dataset.testid).toBeUndefined();
    expect(getComputedStyle(value).whiteSpace).toBe('normal');
});

test('keeps the icons of the suffix visible next to a value that is too long', () => {
    const { container } = render(STDefinition, {
        props: { label: 'Betaalmethode', value: 'Overschrijving naar de rekening van de vereniging' },
        slots: { suffix: () => h(STIcon, { name: 'success', size: 'medium', label: 'Betaald' }) },
    });
    container.style.width = '200px';
    const value = container.querySelector('p')!;
    const text = value.querySelector('span')!;
    const icon = value.querySelector('.icon')!;

    expect(icon.getBoundingClientRect().width).toBe(20);
    expect(icon.getBoundingClientRect().right).toBeLessThanOrEqual(container.getBoundingClientRect().right);
    expect(text.scrollWidth).toBeGreaterThan(text.clientWidth);
    expect(getComputedStyle(text).textOverflow).toBe('ellipsis');
});
