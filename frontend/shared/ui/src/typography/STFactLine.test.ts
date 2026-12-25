import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import STFactLine from './STFactLine.vue';

test('moves a fact to the next line as a whole, unless it is wider than the row', () => {
    const facts = [{ value: 'Kapoenen' }, { label: 'Inschrijvingsdatum', value: '12 september 2026' }, { value: 'Wordt altijd opgehaald door de grootouders '.repeat(3).trim() }];
    const { container } = render(STFactLine, { props: { facts } });
    container.style.width = '240px';
    const [short, labeled, long] = [...container.querySelectorAll('.fact')].map(fact => fact.getBoundingClientRect());
    const lineHeight = short!.height;

    expect(labeled!.top).toBeCloseTo(short!.bottom);
    expect(labeled!.height).toBeCloseTo(lineHeight);
    expect(long!.height).toBeGreaterThan(lineHeight * 1.5);
    expect(container.scrollWidth).toBeLessThanOrEqual(container.clientWidth);
});
