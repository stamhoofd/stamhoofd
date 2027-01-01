import '@stamhoofd/scss/components/icons.scss';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import STStatusIcon from './STStatusIcon.vue';

test('is an image with a name, and decorative without one', async () => {
    const screen = render(STStatusIcon, { props: { icon: 'success', variant: 'success', label: 'Aanwezig' } });
    expect(screen.getByRole('img', { name: 'Aanwezig' }).query()).not.toBeNull();

    await screen.rerender({ icon: 'success', variant: 'success', label: undefined });
    expect(screen.getByRole('img').query()).toBeNull();
    expect(screen.container.querySelector('.icon.success')!.getAttribute('aria-hidden')).toBe('true');
});

test('has a color per status, gray by default, and only a dark sign in yellow round icons', async () => {
    const props: InstanceType<typeof STStatusIcon>['$props'] = { icon: 'help' };
    const screen = render(STStatusIcon, { props });
    const icon = screen.container.querySelector('.icon')!;
    const colors = new Set([getComputedStyle(icon).color]);
    expect(getComputedStyle(icon).color).toBe('rgb(134, 134, 134)');

    for (const variant of ['success', 'warning', 'error'] as const) {
        await screen.rerender({ icon: 'help', variant });
        colors.add(getComputedStyle(icon).color);
        expect(getComputedStyle(icon).backgroundImage !== 'none').toBe(variant === 'warning');
    }
    expect(colors.size).toBe(4);

    // The circle would stick out of a triangle
    await screen.rerender({ icon: 'warning', variant: 'warning' });
    expect(getComputedStyle(icon).backgroundImage).toBe('none');
});

test.each([['small', 16], ['medium', 20], ['large', 24]] as const)('is %s: %i px', (size, pixels) => {
    const { container } = render(STStatusIcon, { props: { icon: 'success', size } });
    expect(container.querySelector('.icon')!.getBoundingClientRect().width).toBe(pixels);
});
