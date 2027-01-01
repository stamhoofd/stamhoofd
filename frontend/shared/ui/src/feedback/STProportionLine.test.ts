import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import STProportionLine from './STProportionLine.vue';

test('has a part in proportion for every value above zero, and is hidden for screen readers', () => {
    const { container } = render(STProportionLine, { props: { items: [
        { key: 'present', value: 6, variant: 'success' },
        { key: 'excused', value: 0, variant: 'gray' },
        { key: 'absent', value: 3, variant: 'error' },
    ] } });
    const widths = [...container.querySelectorAll('.segment')].map(segment => segment.getBoundingClientRect().width);
    expect(widths).toHaveLength(2);
    expect(widths[0] / widths[1]).toBeCloseTo(2, 1);
    expect(container.querySelector('.st-proportion-line')!.getAttribute('aria-hidden')).toBe('true');
});
