import '@stamhoofd/scss/base/text-styles-output.scss';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import { defineComponent, h } from 'vue';
import STCopyable from './STCopyable.vue';

afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    window.getSelection()?.removeAllRanges();
});

function renderCopyable(props: { value?: string | null } = {}) {
    const onCopy = vi.fn();
    const screen = render(defineComponent({
        setup: () => () => h('p', [h(STCopyable, { ...props, onCopy }, () => ['  Kerkstraat 12', h('br'), '9000 Gent ']), ' (thuis)']),
    }));
    return { screen, onCopy, button: screen.container.querySelector('button')! };
}

test('copies the visible text with its line breaks on click and reports it', async () => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const { button, onCopy } = renderCopyable();

    await userEvent.click(button);

    expect(writeText).toHaveBeenCalledExactlyOnceWith('Kerkstraat 12\n9000 Gent');
    await vi.waitFor(() => expect(onCopy).toHaveBeenCalledExactlyOnceWith('Kerkstraat 12\n9000 Gent'));
});

test('copies the value instead of the visible text', async () => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const { button } = renderCopyable({ value: 'BE68539007547034' });

    await userEvent.click(button);

    expect(writeText).toHaveBeenCalledExactlyOnceWith('BE68539007547034');
});

test('is a button that copies with the keyboard and names what it does', async () => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const { screen, button } = renderCopyable({ value: 'adres' });

    await userEvent.tab();
    expect(document.activeElement).toBe(button);
    await userEvent.keyboard('{Enter}');

    expect(writeText).toHaveBeenCalledExactlyOnceWith('adres');
    expect(button.getAttribute('type')).toBe('button');
    await expect.element(screen.getByRole('button', { name: /Kerkstraat 12.*Klik om te kopiëren/ })).toBeInTheDocument();
});

test('shows and announces that the text was copied, for one second', async () => {
    vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const { button } = renderCopyable();
    const status = button.querySelector('[aria-live]')!;
    expect(status.textContent).toBe('');

    vi.useFakeTimers();
    button.click();
    await vi.waitFor(() => expect(button.classList.contains('copied')).toBe(true));
    expect(status.textContent).toBe('Gekopieerd naar klembord');

    await vi.advanceTimersByTimeAsync(1000);
    expect(button.classList.contains('copied')).toBe(false);
    expect(status.textContent).toBe('');
});

test('falls back to a selection when the clipboard refuses, and keeps the focus', async () => {
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    const execCommand = vi.spyOn(document, 'execCommand').mockImplementation(() => {
        const textarea = document.activeElement as HTMLTextAreaElement;
        return textarea.value.slice(textarea.selectionStart, textarea.selectionEnd) === 'adres';
    });
    const { button, onCopy } = renderCopyable({ value: 'adres' });

    await userEvent.tab();
    await userEvent.keyboard('{Enter}');

    await vi.waitFor(() => expect(onCopy).toHaveBeenCalledExactlyOnceWith('adres'));
    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(document.querySelector('textarea')).toBeNull();
    expect(document.activeElement).toBe(button);
});

test('gives no feedback when nothing could be copied', async () => {
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    const execCommand = vi.spyOn(document, 'execCommand').mockReturnValue(false);
    const { button, onCopy } = renderCopyable();

    await userEvent.click(button);
    await vi.waitFor(() => expect(execCommand).toHaveBeenCalled());
    await Promise.resolve();

    expect(onCopy).not.toHaveBeenCalled();
    expect(button.classList.contains('copied')).toBe(false);
});

test('copies nothing without text', async () => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const onCopy = vi.fn();
    const screen = render(STCopyable, { props: { value: '', onCopy }, slots: { default: () => 'Leeg' } });
    const button = screen.container.querySelector('button')!;

    button.click();
    await Promise.resolve();

    expect(writeText).not.toHaveBeenCalled();
    expect(onCopy).not.toHaveBeenCalled();
    expect(button.classList.contains('copied')).toBe(false);
});

test('copies while other text on the page is selected', async () => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const { screen, button } = renderCopyable();
    const range = document.createRange();
    range.selectNodeContents(screen.container.querySelector('p')!.lastChild!);
    window.getSelection()!.addRange(range);

    await userEvent.tab();
    expect(document.activeElement).toBe(button);
    await userEvent.keyboard('{Enter}');

    expect(writeText).toHaveBeenCalledExactlyOnceWith('Kerkstraat 12\n9000 Gent');
});

test('copies the text as written inside uppercase text, and keeps the line breaks of preformatted text', async () => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const screen = render(STCopyable, { slots: { default: () => 'Na 18 uur.\n\nBel aan.' } });
    screen.container.style.cssText = 'text-transform: uppercase; white-space: pre-wrap';

    await userEvent.click(screen.container.querySelector('button')!);

    expect(writeText).toHaveBeenCalledExactlyOnceWith('Na 18 uur.\n\nBel aan.');
});

test('looks like the text around it', () => {
    const { screen, button } = renderCopyable();
    const paragraph = screen.container.querySelector('p')!;
    paragraph.style.cssText = 'font: italic 17px/1.4 serif; color: rgb(1, 2, 3); text-align: right; white-space: pre-wrap';
    const style = getComputedStyle(button);

    expect(style.fontSize).toBe('17px');
    expect(style.fontStyle).toBe('italic');
    expect(style.color).toBe('rgb(1, 2, 3)');
    expect(style.whiteSpace).toBe('pre-wrap');
    expect(style.textAlign).toBe('right');
    expect(style.padding).toBe('0px');
    expect(style.cursor).toBe('copy');
});

test('shows a decorative icon after the text that is not copied', async () => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const { container } = render(STCopyable, { props: { showIcon: true }, slots: { default: () => 'BE68 5390 0754 7034' } });
    const button = container.querySelector('button')!;

    expect(button.querySelector('.icon.copy')?.getAttribute('aria-hidden')).toBe('true');
    await userEvent.click(button);

    expect(writeText).toHaveBeenCalledExactlyOnceWith('BE68 5390 0754 7034');
    await vi.waitFor(() => expect(button.querySelector('.icon.success')).not.toBeNull());
});
