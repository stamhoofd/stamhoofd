import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { formatProgress } from './formatProgress.ts';
import STProgressPercentage from './STProgressPercentage.vue';

test('only shows 100% when everything is done', () => {
    expect([0, 0.004, 0.29, 0.915, 0.999, 1].map(formatProgress)).toEqual(['0%', '< 1%', '29%', '91%', '99%', '100%']);
});

test('shows the percentage next to the ring, with a name for screen readers', async () => {
    const screen = render(STProgressPercentage, { props: { progress: 0.89, label: '89% gescand', checkmark: true } });
    const image = screen.getByRole('img', { name: '89% gescand' });
    await expect.element(image).toHaveTextContent('89%');
    expect(image.element().querySelector('svg')).not.toBeNull();
});

test('a checkmark replaces the ring when everything is done', async () => {
    const screen = render(STProgressPercentage, { props: { progress: 1, label: 'Uitverkocht', checkmark: true } });
    const image = screen.getByRole('img', { name: 'Uitverkocht' });
    await expect.element(image).toHaveTextContent('');
    expect(image.element().querySelector('svg')).toBeNull();
    expect(image.element().querySelector('.icon.success')).not.toBeNull();

    await screen.rerender({ checkmark: false });
    await expect.element(image).toHaveTextContent('100%');
});
