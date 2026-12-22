import '@stamhoofd/scss/components/icons.scss';
import { Toast, ToastButton } from '@stamhoofd/frontend-notifications/Toast';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import ToastView from './ToastView.vue';

function renderToast(toast: Toast) {
    const pop = vi.fn().mockResolvedValue(undefined);
    const screen = render(ToastView, {
        props: { toast },
        global: {
            provide: { reactive_navigation_pop: pop },
            config: { globalProperties: { $t: (value: string) => value === '%9b' ? 'Sluiten' : value } as any },
        },
    });
    return { screen, pop, element: screen.container.querySelector<HTMLElement>('.toast-view')! };
}

test.each([
    ['success green', 'success', 'success', 'status'],
    ['error red', 'error', 'error', 'alert'],
    ['red error', 'error', 'error', 'alert'],
    ['warning yellow', 'warning', 'warning', 'status'],
    ['unlock green', 'success', 'unlock', 'status'],
    ['yellow download', 'warning', 'download', 'status'],
    ['info', null, 'info', 'status'],
    ['success', null, 'success', 'status'],
    ['success primary', null, 'success', 'status'],
    ['info gray', null, 'info', 'status'],
] as const)('shows the legacy icon classes %s as variant %s with icon %s', (classes, variant, icon, role) => {
    const { element } = renderToast(new Toast('Bericht', classes).setHide(null));

    expect(element.getAttribute('data-variant')).toBe(variant);
    expect(element.getAttribute('role')).toBe(role);
    expect([...element.querySelector('.st-toast-icon')!.classList].filter(name => !['icon', 'st-icon', 'st-toast-icon'].includes(name))).toEqual([icon]);
});

test('shows a toast without icon', () => {
    const { element } = renderToast(new Toast('Geen bestellingen geselecteerd').setHide(null));

    expect(element.querySelector('.st-toast-icon')).toBeNull();
    expect(element.textContent?.trim()).toBe('Geen bestellingen geselecteerd');
});

test('shows a spinner and the progress of a loading toast', async () => {
    const toast = new Toast('Bezig met exporteren', 'spinner').setHide(null);
    const { element, screen } = renderToast(toast);

    expect(element.querySelector('.spinner-container')).not.toBeNull();
    expect(element.querySelector('.st-toast-icon')).toBeNull();
    expect(element.querySelector('[role="progressbar"]')).toBeNull();

    toast.setProgress(0.5);
    await expect.element(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50');
});

test('puts a theme class around the toast, so the toast gets the colors of that theme', () => {
    const { element } = renderToast(new Toast('Automatisch verdeeld', 'wand theme-secundary').setHide(null));

    expect(element.parentElement!.classList.contains('theme-secundary')).toBe(true);
    expect(element.getAttribute('data-variant')).toBeNull();
    expect(element.querySelector('.icon.wand')).not.toBeNull();
});

test('passes the test id of the toast', () => {
    const { element } = renderToast(new Toast('Toegevoegd').setTestId('cart-added-toast').setHide(null));

    expect(element.getAttribute('data-testid')).toBe('cart-added-toast');
});

test('a click next to the button only closes the toast', async () => {
    const action = vi.fn();
    const { screen, pop } = renderToast(Toast.success('Toegevoegd aan je winkelmandje').setButton(new ToastButton('Winkelmandje openen', action)).setHide(null));

    await screen.getByText('Toegevoegd aan je winkelmandje').click();

    expect(action).not.toHaveBeenCalled();
    expect(pop).toHaveBeenCalledTimes(1);
});

test('with forceButtonClick, a click anywhere on the toast uses the button once', async () => {
    const action = vi.fn();
    const { screen, pop, element } = renderToast(new Toast('Je bestand is klaar', 'download').setButton(new ToastButton('Downloaden', action)).setForceButtonClick().setHide(null));

    expect(element.hasAttribute('data-selectable')).toBe(true);
    await screen.getByText('Je bestand is klaar').click();
    expect(action).toHaveBeenCalledTimes(1);
    expect(pop).toHaveBeenCalledTimes(1);

    await screen.getByRole('button', { name: 'Downloaden' }).click();
    expect(action).toHaveBeenCalledTimes(2);
});

test('a button with a link is a link that downloads', () => {
    const { screen } = renderToast(new Toast('Je bestand is klaar', 'download').setButton(new ToastButton('Downloaden').setHref('#bestand').setDownload('leden.xlsx')).setHide(null));
    const link = screen.getByRole('link', { name: 'Downloaden' }).element();

    expect(link.getAttribute('href')).toBe('#bestand');
    expect(link.getAttribute('download')).toBe('leden.xlsx');
});

test('with forceButtonClick, a click anywhere on the toast follows the link of the button once', async () => {
    const action = vi.fn();
    const { screen, pop } = renderToast(new Toast('Je bestand is klaar', 'download').setButton(new ToastButton('Downloaden', action).setHref('#bestand')).setForceButtonClick().setHide(null));
    const followed = vi.fn();
    screen.getByRole('link', { name: 'Downloaden' }).element().addEventListener('click', followed);

    await screen.getByText('Je bestand is klaar').click();

    expect(followed).toHaveBeenCalledTimes(1);
    expect(action).toHaveBeenCalledTimes(1);
    expect(pop).toHaveBeenCalledTimes(1);
    expect(location.hash).toBe('#bestand');
    history.replaceState(null, '', location.pathname + location.search);
});

test('the keyboard reaches the button and a close button that closes without the action of the toast', async () => {
    const action = vi.fn();
    const buttonAction = vi.fn();
    const { screen, pop } = renderToast(Toast.success('Toegevoegd').setAction(action).setButton(new ToastButton('Openen', buttonAction)).setHide(null));

    await userEvent.keyboard('{Tab}');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Openen' }).element());
    await userEvent.keyboard('{Tab}');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Sluiten' }).element());

    await userEvent.keyboard('{Enter}');
    expect(pop).toHaveBeenCalledTimes(1);
    expect(action).not.toHaveBeenCalled();
    expect(buttonAction).not.toHaveBeenCalled();
});

test('hides after its delay, but not while the keyboard focus is in the toast', async () => {
    const { pop } = renderToast(Toast.success('Opgeslagen').setHide(300));

    await userEvent.keyboard('{Tab}');
    await new Promise(resolve => setTimeout(resolve, 600));
    expect(pop).not.toHaveBeenCalled();

    (document.activeElement as HTMLElement).blur();
    await vi.waitFor(() => expect(pop).toHaveBeenCalledTimes(1), { timeout: 2000 });
});
