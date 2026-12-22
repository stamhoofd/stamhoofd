import type { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import { h } from 'vue';
import { ModalStackEventBus } from '../overlays/ModalStackEventBus';
import Copyable from './Copyable.vue';

afterEach(() => {
    vi.restoreAllMocks();
});

test('copies the text and shows the tooltip below it', async () => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const sendEvent = vi.spyOn(ModalStackEventBus, 'sendEvent').mockResolvedValue([]);
    const onCopy = vi.fn();
    const screen = render(Copyable, { props: { onCopy }, slots: { default: () => h('span', '0470 12 34 56') } });
    const button = screen.container.querySelector('button')!;

    await userEvent.click(button);

    expect(writeText).toHaveBeenCalledExactlyOnceWith('0470 12 34 56');
    await vi.waitFor(() => expect(onCopy).toHaveBeenCalledExactlyOnceWith('0470 12 34 56'));
    expect(sendEvent).toHaveBeenCalledOnce();
    const [name, options] = sendEvent.mock.calls[0] as [string, { components: ComponentWithProperties[] }];
    const rect = button.getBoundingClientRect();
    expect(name).toBe('present');
    expect(options.components[0].properties).toMatchObject({
        text: 'Gekopieerd naar klembord',
        x: rect.left,
        y: rect.top + button.offsetHeight + 5,
    });
});

test('shows no tooltip when nothing was copied', async () => {
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    const execCommand = vi.spyOn(document, 'execCommand').mockReturnValue(false);
    const sendEvent = vi.spyOn(ModalStackEventBus, 'sendEvent').mockResolvedValue([]);
    const screen = render(Copyable, { props: { value: 'adres' }, slots: { default: () => 'Kerkstraat 12' } });

    await userEvent.click(screen.container.querySelector('button')!);
    await vi.waitFor(() => expect(execCommand).toHaveBeenCalled());
    await Promise.resolve();

    expect(sendEvent).not.toHaveBeenCalled();
});
