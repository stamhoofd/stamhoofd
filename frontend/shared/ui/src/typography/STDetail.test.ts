import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import STDetail from './STDetail.vue';

test('wraps the full label separately from its optional decorative icon', async () => {
    const label = 'Eerste lijn\nTweede lijn';
    const screen = render(STDetail, { props: { label } });
    const detail = screen.container.querySelector('.st-detail')!;
    expect(detail.childElementCount).toBe(1);

    await screen.rerender({ label, icon: 'warning', variant: 'warning' });
    expect(detail.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
    expect(detail.firstElementChild?.getAttribute('data-variant')).toBe('warning');
    expect(detail.lastElementChild?.textContent).toBe(label);
});
