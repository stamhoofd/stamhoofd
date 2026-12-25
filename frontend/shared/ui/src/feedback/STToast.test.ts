import '@stamhoofd/scss/base/reset.scss';
import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import { expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h } from 'vue';
import STButton from '../actions/STButton.vue';
import { drawnColor } from '../../tests/color.ts';
import STToast from './STToast.vue';

test.each([
    [undefined, 'status'],
    ['success', 'status'],
    ['warning', 'status'],
    ['error', 'alert'],
] as const)('announces a %s toast with role %s', (variant, role) => {
    const screen = render(STToast, { props: { label: 'De wijzigingen zijn opgeslagen', variant } });

    expect(screen.getByRole(role).element().textContent?.trim()).toBe('De wijzigingen zijn opgeslagen');
});

test.each([
    ['success', '--color-success'],
    ['error', '--color-error'],
    ['warning', '--color-warning'],
] as const)('colors the icon of a %s toast and hides it from assistive technology', (variant, token) => {
    const screen = render(STToast, { props: { label: 'Bericht', icon: 'info', variant } });
    screen.container.style.setProperty(token, 'rgb(67, 45, 205)');
    // The toast is a colored surface, so the icon keeps its own color
    screen.container.style.setProperty('--on-background-darken', '1');
    screen.container.style.setProperty('--on-background-lighten', '0.75');
    const icon = screen.container.querySelector('.icon.info')!;

    expect(drawnColor(getComputedStyle(icon).color)).toBe('rgb(67, 45, 205)');
    expect(icon.getAttribute('aria-hidden')).toBe('true');
});

test('a neutral toast has an icon in the primary color', () => {
    const screen = render(STToast, { props: { label: 'Bericht', icon: 'info' } });
    screen.container.style.setProperty('--color-primary', 'rgb(1, 2, 3)');

    expect(getComputedStyle(screen.container.querySelector('.icon.info')!).color).toBe('rgb(1, 2, 3)');
});

test('shows a spinner instead of the icon while loading', () => {
    const screen = render(STToast, { props: { label: 'Bezig met exporteren…', icon: 'info', loading: true } });

    expect(screen.container.querySelector('.spinner-container')).not.toBeNull();
    expect(screen.container.querySelector('.icon.info')).toBeNull();
});

test('describes the progress and limits it to the width of the toast', async () => {
    const screen = render(STToast, { props: { label: 'Bezig met uploaden', progress: 0.4 } });
    const bar = screen.getByRole('progressbar', { name: 'Bezig met uploaden' });

    expect(bar.element().getAttribute('aria-valuenow')).toBe('40');
    expect((bar.element() as HTMLElement).style.width).toBe('40%');

    await screen.rerender({ progress: 1.5 });
    expect(bar.element().getAttribute('aria-valuenow')).toBe('100');
    expect((bar.element() as HTMLElement).style.width).toBe('100%');
    expect(bar.element().classList.contains('complete')).toBe(true);

    await screen.rerender({ progress: undefined });
    expect(screen.container.querySelector('[role="progressbar"]')).toBeNull();
});

test('emits click for a click on the toast and on a button that does not stop it', async () => {
    const click = vi.fn();
    const action = vi.fn();
    const screen = render(STToast, {
        props: { label: 'Je bestand is klaar', selectable: true, onClick: click },
        slots: { actions: () => h(STButton, { variant: 'text', onClick: action }, () => 'Downloaden') },
    });

    await screen.getByText('Je bestand is klaar').click();
    expect(click).toHaveBeenCalledTimes(1);
    expect(action).not.toHaveBeenCalled();

    await screen.getByRole('button', { name: 'Downloaden' }).click();
    expect(action).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(2);
});

test('has no close button without a label for it', () => {
    const screen = render(STToast, { props: { label: 'Opgeslagen' } });

    expect(screen.container.querySelector('button')).toBeNull();
});

test('the close button only shows on keyboard focus and emits close without a click', async () => {
    const click = vi.fn();
    const close = vi.fn();
    const screen = render(STToast, { props: { label: 'Opgeslagen', closeLabel: 'Sluiten', onClick: click, onClose: close } });
    const button = screen.getByRole('button', { name: 'Sluiten' }).element();
    const wrapper = button.parentElement!;

    expect(getComputedStyle(wrapper).clipPath).toBe('inset(50%)');

    await userEvent.keyboard('{Tab}');
    expect(document.activeElement).toBe(button);
    expect(getComputedStyle(wrapper).clipPath).toBe('none');

    await userEvent.keyboard('{Enter}');
    expect(close).toHaveBeenCalledTimes(1);
    expect(click).not.toHaveBeenCalled();
});

test('breaks a long word instead of cutting it off', () => {
    const screen = render(() => h('div', { style: 'width: 300px' }, [
        h(STToast, { label: 'lotte.peeters.met.een.heel.lang.adres.dat.nergens.kan.afbreken@voorbeeld-vereniging.be', icon: 'error', variant: 'error' }),
    ]));
    const toast = screen.container.querySelector<HTMLElement>('.st-toast')!;

    expect(toast.scrollWidth).toBeLessThanOrEqual(toast.clientWidth);
});
