import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import STDiff from './STDiff.vue';

function renderDiff(before: string, after: string) {
    return render(STDiff, { props: { label: 'Adres', before, after, beforeLabel: 'Ingevuld', afterLabel: 'In de KBO' } });
}

test('marks the words that are only on one side', async () => {
    const screen = renderDiff('Demostraat 12, Gent', 'Demostraat 14, Gent');
    await expect.element(screen.getByRole('heading', { name: 'Adres' })).toBeVisible();
    await expect.element(screen.getByText('Ingevuld')).toBeVisible();
    await expect.element(screen.getByText('In de KBO')).toBeVisible();
    await expect.element(screen.getByRole('deletion')).toHaveTextContent('12,');
    await expect.element(screen.getByRole('insertion')).toHaveTextContent('14,');
});

test('shows that a side is empty', () => {
    const { container } = renderDiff('', 'Demostraat');
    expect(container.querySelector('[data-side="del"] .text')?.textContent?.trim()).toBe('/');
    expect(container.querySelector('del')).toBeNull();
});
