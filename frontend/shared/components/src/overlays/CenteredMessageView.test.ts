import '@stamhoofd/scss/main.scss';
import { SimpleError } from '@stamhoofd/common-errors';
import { expect, onTestFinished, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import { h, KeepAlive } from 'vue';
import Checkbox from '../inputs/Checkbox.vue';
import { CenteredMessage, CenteredMessageButton } from './CenteredMessage';
import CenteredMessageView from './CenteredMessageView.vue';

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
    expect(container.querySelector('h1 + p')!.textContent).toBe('');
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
    return render(CenteredMessageView, {
        props: { centeredMessage: message },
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

test('the dialog on web has no icon and no platform styles', () => {
    const message = new CenteredMessage('Title').addCloseButton('Close');
    message.icon = 'trash';
    const { container } = renderOnPlatform(message, {});

    expect(container.querySelector('.centered-message-container')!.className).toBe('centered-message-container');
    expect(container.querySelector('.centered-message')!.classList.contains('few-buttons')).toBe(true);
    expect(container.querySelector('.icon.trash')).toBeNull();
});
