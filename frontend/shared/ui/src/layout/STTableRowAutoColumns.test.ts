import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import STTableRowAutoColumns from './STTableRowAutoColumns.vue';

test('preserves the mobile table typography and spacing as visible columns change', async () => {
    const { container, rerender } = render(STTableRowAutoColumns, { props: { columns: ['Lotte', '', '8 jaar', '€ 0,00'] } });
    const lines = () => Array.from(container.querySelectorAll('.st-table-row-auto-columns > div'));
    expect(lines().map(line => line.textContent)).toEqual(['Lotte', '', '8 jaar', '€ 0,00']);
    const top = lines()[0]!.getBoundingClientRect().top;
    expect(lines().map(line => line.getBoundingClientRect().top - top)).toEqual([0, 22, 42, 62]);
    expect(lines().map(line => getComputedStyle(line).fontSize)).toEqual(['16px', '14px', '14px', '14px']);

    await rerender({ columns: ['8 jaar'] });
    expect(lines()).toHaveLength(1);
    expect(lines()[0]!.textContent).toBe('8 jaar');
    expect(getComputedStyle(lines()[0]!).fontSize).toBe('16px');
    await rerender({ columns: [] });
    expect(container.children).toHaveLength(0);
});

test('truncates each column independently at narrow widths and retains the full value', () => {
    const value = 'Familie Janssens-Verbruggen met een bijzonder lange naam';
    const { container } = render(STTableRowAutoColumns, { props: { columns: [value, value] } });
    container.style.width = '200px';
    const lines = container.querySelectorAll('.st-table-row-auto-columns > div');
    expect(lines).toHaveLength(2);
    for (const line of lines) {
        expect(line.clientWidth).toBe(200);
        expect(line.scrollWidth).toBeGreaterThan(line.clientWidth);
        expect(getComputedStyle(line).textOverflow).toBe('ellipsis');
        expect(line.getAttribute('title')).toBe(value);
    }
});
