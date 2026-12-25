import '@stamhoofd/scss/main.scss';
import '@stamhoofd/scss/base/dark-modus.scss';
import { SimpleError } from '@stamhoofd/common-errors';
import { expect, onTestFinished, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { page, userEvent } from 'vitest/browser';
import { h, KeepAlive } from 'vue';
import Checkbox from '../inputs/Checkbox.vue';
import { CenteredMessage, CenteredMessageButton } from './CenteredMessage';
import CenteredMessageView from './CenteredMessageView.vue';
import { ViewportHelper } from '../ViewportHelper';

test('a link button only works after accepting the checkbox', async () => {
    const action = vi.fn().mockResolvedValue(undefined);
    const message = new CenteredMessage('Title');
    message.checkbox = { text: 'Accept' };
    message.buttons = [new CenteredMessageButton('Open', { href: '#centered-message-link', action, requireAcceptCheckbox: true })];

    const result = render(CenteredMessageView, {
        props: { centeredMessage: message },
        global: {
            provide: { reactive_navigation_pop: vi.fn().mockResolvedValue(undefined) },
            components: { Checkbox },
        },
    });
    const link = result.getByTestId('centered-message-button');

    await expect.element(link).toHaveClass('disabled');
    await userEvent.click(link);
    expect(action).not.toHaveBeenCalled();
    expect(window.location.hash).not.toBe('#centered-message-link');

    await userEvent.click(result.getByText('Accept'));
    await expect.element(link).not.toHaveClass('disabled');
    await expect.element(link).toHaveAttribute('href', '#centered-message-link');
    await userEvent.click(link);
    expect(action).toHaveBeenCalledOnce();
});

function renderPrompt(action: (value: string) => Promise<void>, value?: string) {
    const pop = vi.fn().mockResolvedValue(undefined);
    let result!: ReturnType<typeof render>;
    const listener = {};
    CenteredMessage.addListener(listener, (centeredMessage) => {
        // The view only listens to the keyboard while it is active in the KeepAlive of the navigation
        result = render(() => h(KeepAlive, () => h(CenteredMessageView, { centeredMessage })), {
            global: { provide: { reactive_navigation_pop: pop }, config: { globalProperties: { $t: (key: string) => $t(key) } as any } },
        });
    });
    onTestFinished(() => CenteredMessage.removeListener(listener));
    CenteredMessage.prompt({
        title: 'API-key wijzigen',
        description: 'Vul je API-key in.',
        docs: 'https://www.example.com/docs',
        confirmText: 'Opslaan',
        input: { label: 'API-key', placeholder: '0000', value },
        action,
    });
    return { pop, input: result.getByRole('textbox', { name: 'API-key' }), confirm: result.getByRole('button', { name: 'Opslaan' }), result };
}

test('a prompt passes the trimmed text to its action and closes', async () => {
    const action = vi.fn().mockResolvedValue(undefined);
    const { input, confirm, result, pop } = renderPrompt(action);

    await expect.element(input).toHaveFocus();
    await expect.element(confirm).toBeDisabled();
    expect(result.container.querySelector('a')?.getAttribute('href')).toBe('https://www.example.com/docs');

    await input.fill('   ');
    await expect.element(confirm).toBeDisabled();
    await input.fill(' my-key ');
    await confirm.click();

    expect(action).toHaveBeenCalledExactlyOnceWith('my-key');
    await expect.poll(() => pop.mock.calls.length).toBe(1);
});

test('a prompt starts with the current value', async () => {
    const action = vi.fn().mockResolvedValue(undefined);
    const { input, confirm } = renderPrompt(action, 'my-key');

    await expect.element(input).toHaveValue('my-key');
    await input.fill('new-key');
    await confirm.click();
    expect(action).toHaveBeenCalledExactlyOnceWith('new-key');
});

test('a prompt stays open with the error when its action fails', async () => {
    const { input, confirm, result, pop } = renderPrompt(() => Promise.reject(new SimpleError({ code: 'invalid', message: 'Deze API-key is ongeldig' })));

    await input.fill('wrong');
    await confirm.click();

    await expect.element(result.getByText('Deze API-key is ongeldig')).toBeVisible();
    await expect.element(input).toHaveValue('wrong');
    await expect.element(confirm).toBeEnabled();
    expect(pop).not.toHaveBeenCalled();
});

test('a prompt can not be closed while its action runs', async () => {
    let finish!: () => void;
    const { input, confirm, result, pop } = renderPrompt(() => new Promise<void>(resolve => finish = resolve));
    const close = result.getByRole('button', { name: $t('%1Lh') });

    await input.fill('my-key');
    await expect.element(close).toBeEnabled();
    await confirm.click();

    await expect.element(close).toBeDisabled();
    await userEvent.keyboard('{Escape}');
    result.container.querySelector('form')!.dispatchEvent(new MouseEvent('mousedown'));
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(pop).not.toHaveBeenCalled();

    finish();
    await expect.poll(() => pop.mock.calls.length).toBe(1);
});

test('Tab moves from the buttons to the documentation and the input', async () => {
    const { input, result } = renderPrompt(() => Promise.resolve());
    await expect.element(input).toHaveFocus();
    await input.fill('my-key');

    const focused: (string | undefined)[] = [];
    for (let i = 0; i < 4; i++) {
        await userEvent.keyboard('{Tab}');
        focused.push(document.activeElement?.tagName);
    }
    expect(focused).toEqual(['BUTTON', 'BUTTON', 'A', 'INPUT']);
    expect(result.container.contains(document.activeElement)).toBe(true);
});

test('Tab skips the disabled button of an empty input', async () => {
    const { input, result } = renderPrompt(() => Promise.resolve());
    await expect.element(input).toHaveFocus();

    await userEvent.keyboard('{Tab}');
    expect(document.activeElement).toBe(result.getByTestId('centered-message-button').elements()[1]);
});

test('a message without a description has no empty line', () => {
    const { container } = render(CenteredMessageView, {
        props: { centeredMessage: new CenteredMessage('Title').addCloseButton() },
        global: { provide: { reactive_navigation_pop: vi.fn().mockResolvedValue(undefined) } },
    });
    expect(container.querySelector('.message-content > p')!.textContent).toBe('');
});

test('a confirmation shows the differences to check', async () => {
    const message = new CenteredMessage('Ben je zeker?');
    message.diff = { beforeLabel: 'Ingevuld', afterLabel: 'In de KBO', items: [{ label: 'Naam', before: 'Ruimtereis', after: 'Maanreis' }] };
    const result = render(CenteredMessageView, {
        props: { centeredMessage: message },
        global: {
            provide: { reactive_navigation_pop: vi.fn().mockResolvedValue(undefined) },
            config: { globalProperties: { $t: (key: string) => $t(key) } as any },
        },
    });

    await expect.element(result.getByRole('heading', { name: 'Naam' })).toBeVisible();
    await expect.element(result.getByText('In de KBO')).toBeVisible();
    await expect.element(result.getByRole('deletion')).toHaveTextContent('Ruimtereis');
    await expect.element(result.getByRole('insertion')).toHaveTextContent('Maanreis');
});

function renderOnPlatform(message: CenteredMessage, platform: { $isAndroid?: boolean; $isIOS?: boolean }) {
    // The dialog only listens to the keyboard in a KeepAlive, as in the app
    return render({ render: () => h(KeepAlive, () => h(CenteredMessageView, { centeredMessage: message })) }, {
        global: {
            provide: { reactive_navigation_pop: vi.fn().mockResolvedValue(undefined) },
            config: { globalProperties: platform as any },
        },
    });
}

test.each([
    { platform: { $isAndroid: true }, containerClass: 'android' },
    { platform: { $isIOS: true }, containerClass: 'ios' },
])('the $containerClass dialog shows the icon, equally high link buttons, and stays above the keyboard', ({ platform, containerClass }) => {
    document.documentElement.style.setProperty('--keyboard-height', '300px');
    onTestFinished(() => {
        document.documentElement.style.removeProperty('--keyboard-height');
    });
    const message = new CenteredMessage('Title')
        .addButton(new CenteredMessageButton('Open', { href: '#link' }))
        .addCloseButton('Close');
    message.icon = 'trash';
    const result = renderOnPlatform(message, platform);

    expect(result.container.querySelector('.centered-message-container')!.classList.contains(containerClass)).toBe(true);
    expect(result.container.querySelector('.icon.trash')).not.toBeNull();

    const [link, button] = result.getByTestId('centered-message-button').elements().map(e => e.getBoundingClientRect());
    expect(link.height).toBe(button.height);
    // Centered in the room above the keyboard
    const dialog = result.getByTestId('centered-message').element().getBoundingClientRect();
    expect(dialog.y + dialog.height / 2).toBeCloseTo((window.innerHeight - 300) / 2, 0);
});

test.each([{ $isAndroid: true }, { $isIOS: true }])('the colors of the buttons, which are already lighter in dark mode, do not become lighter again: %o', (platform) => {
    document.body.classList.add('dark');
    onTestFinished(() => document.body.classList.remove('dark'));
    const message = new CenteredMessage('Title')
        .addButton(new CenteredMessageButton('Open', { type: 'primary' }))
        .addButton(new CenteredMessageButton('Delete', { type: 'destructive' }));
    const { container } = renderOnPlatform(message, platform);
    const colors = () => [...container.querySelectorAll('.centered-message button')].map(button => getComputedStyle(button).color);
    const original = colors();
    const buttons = container.querySelector<HTMLElement>('.buttons')!;

    expect(original).toHaveLength(2);
    buttons.style.setProperty('--on-background-lighten', '1');
    expect(colors()).not.toEqual(original);
    buttons.style.setProperty('--on-background-lighten', '0');
    expect(colors()).toEqual(original);
});

test.each([{ $isAndroid: true }, { $isIOS: true }, {}])('the focused input of a dialog has the same color as on a page: %o', async (platform) => {
    document.body.classList.add('dark');
    onTestFinished(() => document.body.classList.remove('dark'));
    const message = new CenteredMessage('Title').addButton(new CenteredMessageButton('Opslaan'));
    message.input = { label: 'API-key', value: '' };
    const { container } = renderOnPlatform(message, platform);
    const dialogInput = container.querySelector<HTMLInputElement>('.input-container input')!;
    // The dialog gives the input the focus itself, a moment after it opens
    await expect.poll(() => document.activeElement).toBe(dialogInput);
    const dialogOutline = getComputedStyle(dialogInput).outlineColor;

    const pageInput = document.createElement('input');
    pageInput.className = 'input';
    document.body.append(pageInput);
    onTestFinished(() => pageInput.remove());
    pageInput.focus();

    expect(dialogOutline).toBe(getComputedStyle(pageInput).outlineColor);
});

test('the dialog on web has no icon and no platform styles', () => {
    const message = new CenteredMessage('Title').addCloseButton('Close');
    message.icon = 'trash';
    const { container } = renderOnPlatform(message, {});

    expect(container.querySelector('.centered-message-container')!.className).toBe('centered-message-container');
    expect(container.querySelector('.centered-message')!.classList.contains('few-buttons')).toBe(true);
    expect(container.querySelector('.icon.trash')).toBeNull();
});

test.each([{ $isAndroid: true }, { $isIOS: true }])('only the content scrolls when a prompt does not fit above the keyboard: %o', async (platform) => {
    const { innerWidth, innerHeight } = window;
    await page.viewport(375, 667);
    onTestFinished(async () => {
        document.documentElement.style.removeProperty('--keyboard-height');
        await page.viewport(innerWidth, innerHeight);
    });
    const message = new CenteredMessage('API-key wijzigen', 'Vul je API-key in om betalingen te ontvangen. '.repeat(12))
        .addButton(new CenteredMessageButton('Opslaan'))
        .addCloseButton('Annuleren');
    message.input = { label: 'API-key', value: '' };
    const result = renderOnPlatform(message, platform);
    const input = result.getByRole('textbox', { name: 'API-key' });
    await expect.element(input).toHaveFocus();
    document.documentElement.style.setProperty('--keyboard-height', '300px');

    const title = result.getByRole('heading', { name: 'API-key wijzigen' });
    const visible = [title, input, ...result.getByTestId('centered-message-button').all()];
    const bounds = () => visible.map(l => l.element().getBoundingClientRect());
    await expect.poll(() => Math.max(...bounds().map(b => b.bottom))).toBeLessThanOrEqual(667 - 300);
    expect(Math.min(...bounds().map(b => b.top))).toBeGreaterThanOrEqual(0);

    const dialog = result.getByTestId('centered-message').element();
    expect(dialog.scrollHeight).toBe(dialog.clientHeight);
    const content = result.container.querySelector('.message-content')!;
    await expect.poll(() => input.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(content.getBoundingClientRect().bottom);
    expect(input.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(content.getBoundingClientRect().top);

    // The buttons are not in the scroll area, so the browser does not scroll it with the keyboard
    (result.getByTestId('centered-message-button').elements()[1] as HTMLElement).focus();
    content.scrollTop = 0;
    await userEvent.keyboard('{PageDown}');
    expect(content.scrollTop).toBeGreaterThan(0);
});

test.each([{ $isAndroid: true }, { $isIOS: true }])('the whole dialog scrolls to the input on a phone in landscape with a keyboard: %o', async (platform) => {
    const { innerWidth, innerHeight } = window;
    await page.viewport(667, 375);
    onTestFinished(async () => {
        document.documentElement.style.removeProperty('--keyboard-height');
        await page.viewport(innerWidth, innerHeight);
    });
    const message = new CenteredMessage('API-key wijzigen', 'Vul je API-key in om betalingen te ontvangen. '.repeat(4))
        .addButton(new CenteredMessageButton('Opslaan'))
        .addCloseButton('Annuleren');
    message.input = { label: 'API-key', value: '' };
    const result = renderOnPlatform(message, platform);
    const input = result.getByRole('textbox', { name: 'API-key' });
    await expect.element(input).toHaveFocus();
    document.documentElement.style.setProperty('--keyboard-height', '190px');

    const dialog = result.getByTestId('centered-message').element();
    await expect.poll(() => dialog.getBoundingClientRect().bottom).toBeLessThanOrEqual(375 - 190);
    await expect.poll(() => {
        const { top, bottom } = input.element().getBoundingClientRect();
        const bounds = dialog.getBoundingClientRect();
        return top >= bounds.top && bottom <= bounds.bottom;
    }).toBe(true);

    // One scroll area, that also reaches the buttons
    const content = result.container.querySelector('.message-content')!;
    expect(content.scrollHeight).toBe(content.clientHeight);
    dialog.scrollTop = dialog.scrollHeight;
    for (const button of result.getByTestId('centered-message-button').elements()) {
        expect(button.getBoundingClientRect().bottom).toBeLessThanOrEqual(dialog.getBoundingClientRect().bottom);
    }
});

test.each([{ $isAndroid: true }, { $isIOS: true }])('the checkbox of a dialog with many buttons is reachable on a phone in landscape: %o', async (platform) => {
    const { innerWidth, innerHeight } = window;
    await page.viewport(667, 320);
    onTestFinished(async () => {
        await page.viewport(innerWidth, innerHeight);
    });
    const message = new CenteredMessage('Ben je zeker dat je deze gegevens van alle leden wilt verwijderen?', 'Je kan dit niet ongedaan maken.')
        .addButton(new CenteredMessageButton('Verwijderen', { type: 'destructive' }))
        .addButton(new CenteredMessageButton('Bewaren'))
        .addCloseButton('Annuleren');
    message.checkbox = { text: 'Ik begrijp het' };
    const result = renderOnPlatform(message, platform);

    const content = result.container.querySelector('.message-content')!;
    await expect.poll(() => content.clientHeight).toBe(content.scrollHeight);
    // Errors are scrolled into view with this element
    expect(ViewportHelper.getScrollElement(content as HTMLElement)).toBe(result.getByTestId('centered-message').element());
});

test('a dialog on web does not scroll when its size changes', async () => {
    const { innerWidth, innerHeight } = window;
    await page.viewport(900, 400);
    onTestFinished(async () => {
        await page.viewport(innerWidth, innerHeight);
    });
    const message = new CenteredMessage('API-key wijzigen', 'Vul je API-key in om betalingen te ontvangen. '.repeat(30))
        .addButton(new CenteredMessageButton('Opslaan'));
    message.input = { label: 'API-key', value: '' };
    const result = renderOnPlatform(message, {});
    await expect.element(result.getByRole('textbox', { name: 'API-key' })).toHaveFocus();
    const dialog = result.getByTestId('centered-message').element();
    dialog.scrollTop = 0;
    await page.viewport(900, 350);
    await new Promise(resolve => setTimeout(resolve, 400));
    expect(dialog.scrollTop).toBe(0);
});
