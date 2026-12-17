import { expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import STGroupHeader from './STGroupHeader.vue';

test('omitting expanded and count gives a static label without an arrow', async () => {
    const { container } = render(STGroupHeader, { props: { label: 'Afhalen' } });
    await expect.element(page.getByRole('heading', { name: 'Afhalen', level: 2 })).toBeVisible();
    expect(container.textContent).toBe('Afhalen');
    expect(container.querySelector('button, .icon, [aria-expanded]')).toBeNull();
});

test('requests a change by pointer and keyboard and keeps the count visible', async () => {
    const update = vi.fn();
    const props = { 'label': 'Nieuw', 'count': 3, 'expanded': true, 'onUpdate:expanded': update };
    const screen = render(STGroupHeader, { props });
    const button = page.getByRole('button', { name: 'Nieuw 3' });
    await button.click();
    expect(update).toHaveBeenCalledExactlyOnceWith(false);
    await expect.element(button).toHaveAttribute('aria-expanded', 'true');
    await screen.rerender({ ...props, expanded: false });
    await expect.element(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.container.querySelector('.arrow-right-small')).toBeTruthy();
    await userEvent.keyboard('{Enter}');
    expect(update).toHaveBeenLastCalledWith(true);
});

test('distinguishes loading from a zero count', async () => {
    const props: InstanceType<typeof STGroupHeader>['$props'] = { label: 'Nieuw', count: null };
    const screen = render(STGroupHeader, { props });
    expect(screen.container.querySelector('[aria-busy]')).toBeTruthy();
    await screen.rerender({ label: 'Nieuw', count: 0 });
    expect(screen.container.querySelector('[aria-busy]')).toBeNull();
    expect(screen.container.textContent).toContain('0');
});

test('keeps the count inside a narrow grid cell with a long label', async () => {
    const label = 'Een lange groepsnaam die nooit helemaal kan passen';
    const { container } = render(STGroupHeader, { props: { expanded: true, icon: 'success', label, count: '1.234.567' } });
    container.style.display = 'grid';
    container.style.width = '240px';
    await expect.element(container.querySelector<HTMLElement>('.icon.success')).toBeVisible();
    const title = page.getByText(label);
    await expect.element(title).toBeVisible();
    const text = title.element();
    expect(text.clientWidth).toBeGreaterThan(0);
    expect(text.scrollWidth).toBeGreaterThan(text.clientWidth);
    expect(getComputedStyle(text).textOverflow).toBe('ellipsis');

    const count = page.getByText('1.234.567');
    await expect.element(count).toBeVisible();
    const element = count.element();
    const header = page.getByRole('button').element().getBoundingClientRect();
    expect(element.getBoundingClientRect().left).toBeGreaterThanOrEqual(header.left);
    expect(element.getBoundingClientRect().right).toBeLessThanOrEqual(header.right);
    expect(element.scrollWidth).toBe(element.clientWidth);
    expect(container.scrollWidth).toBe(240);
});
