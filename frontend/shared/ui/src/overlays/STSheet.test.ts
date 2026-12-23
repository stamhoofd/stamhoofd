import { expect, onTestFinished, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h, nextTick, ref } from 'vue';
import { setTestDevice } from '../../tests/environment.ts';
import STSheet from './STSheet.vue';

test.each([true, false])('restores focus on Escape and button dismissal (conditional mount: %s)', async (conditional) => {
    const open = ref(false);
    const screen = render(() => [
        h('button', { onClick: () => { open.value = true; } }, 'Open'),
        conditional && !open.value
            ? null
            : h(STSheet, {
                    'open': open.value,
                    'title': 'Keuze',
                    'closeLabel': 'Sluiten',
                    'onUpdate:open': (value: boolean) => {
                        open.value = value;
                    },
                }, () => 'Inhoud'),
    ]);
    const trigger = screen.getByRole('button', { name: 'Open' });
    await trigger.click();
    const dialog = screen.getByRole('dialog', { name: 'Keuze' });
    await expect.element(dialog).toBeVisible();
    await expect.element(screen.getByRole('button', { name: 'Sluiten' })).toHaveFocus();
    await userEvent.keyboard('[Escape]');
    await expect.poll(() => open.value).toBe(false);
    await expect.element(trigger).toHaveFocus();
    await trigger.click();
    await screen.getByRole('button', { name: 'Sluiten' }).click();
    expect(open.value).toBe(false);
    await expect.element(trigger).toHaveFocus();
});

test('follows parent dismissal and reopening without emitting another update', async () => {
    const open = ref(false);
    const update = vi.fn();
    const screen = render(() => [
        h('button', { onClick: () => { open.value = true; } }, 'Open'),
        h(STSheet, { 'open': open.value, 'title': 'Keuze', 'closeLabel': 'Sluiten', 'onUpdate:open': update }, () => 'Inhoud'),
    ]);
    const trigger = screen.getByRole('button', { name: 'Open' });
    await trigger.click();
    const dialog = screen.getByRole('dialog').element();
    expect(dialog.matches(':modal')).toBe(true);
    const closed = new Promise(resolve => dialog.addEventListener('close', resolve, { once: true }));
    open.value = false;
    await closed;
    expect(dialog.matches(':modal')).toBe(false);
    await expect.element(trigger).toHaveFocus();
    await trigger.click();
    expect(dialog.matches(':modal')).toBe(true);
    const queuedClose = new Promise(resolve => dialog.addEventListener('close', resolve, { once: true }));
    open.value = false;
    await nextTick();
    expect(dialog.matches(':modal')).toBe(false);
    open.value = true;
    await nextTick();
    expect(dialog.matches(':modal')).toBe(true);
    await queuedClose;
    expect(dialog.matches(':modal')).toBe(true);
    expect(update).not.toHaveBeenCalled();
});

test('anchors to the trigger and only dismisses outside the sheet', async () => {
    const { innerWidth, innerHeight } = window;
    await page.viewport(900, 1080);
    const anchor = document.createElement('button');
    anchor.style.cssText = 'position:fixed; right:40px; top:10px; height:24px';
    document.body.append(anchor);
    const open = ref(false);
    anchor.onclick = () => {
        open.value = true;
    };
    try {
        // Simulate a classic scrollbar even in browsers with overlay scrollbars.
        vi.stubGlobal('innerWidth', document.documentElement.clientWidth + 16);
        const screen = render(() => h(STSheet, {
            'open': open.value,
            'anchor': anchor,
            'title': 'Keuze',
            'closeLabel': 'Sluiten',
            'onUpdate:open': (value: boolean) => {
                open.value = value;
            },
        }, () => 'Inhoud'));
        await userEvent.click(anchor);
        const dialog = screen.getByRole('dialog').element();
        expect(dialog.matches(':modal')).toBe(true);
        expect(dialog.getBoundingClientRect().right).toBeCloseTo(anchor.getBoundingClientRect().right);
        anchor.style.right = 'auto';
        anchor.style.left = '0';
        await new Promise(resolve => requestAnimationFrame(resolve));
        expect(dialog.getBoundingClientRect().left).toBeCloseTo(12);
        anchor.style.left = 'auto';
        anchor.style.right = '65px';
        anchor.style.top = '795px';
        await new Promise(resolve => requestAnimationFrame(resolve));
        expect(dialog.getBoundingClientRect().right).toBeCloseTo(anchor.getBoundingClientRect().right);
        expect(dialog.getBoundingClientRect().top).toBeCloseTo(anchor.getBoundingClientRect().bottom + 6);
        const naturalHeight = dialog.getBoundingClientRect().height;
        anchor.style.top = '1040px';
        await new Promise(resolve => requestAnimationFrame(resolve));
        expect(dialog.getBoundingClientRect().height).toBeCloseTo(naturalHeight);
        expect(dialog.getBoundingClientRect().bottom).toBeCloseTo(window.innerHeight - 12);
        await userEvent.dragAndDrop(screen.getByText('Inhoud'), screen.getByRole('dialog'), { targetPosition: { x: -20, y: 10 } });
        expect(open.value).toBe(true);
        await userEvent.dragAndDrop(screen.getByRole('dialog'), screen.getByText('Inhoud'), { sourcePosition: { x: -20, y: 10 } });
        expect(open.value).toBe(true);
        await screen.getByText('Inhoud').click();
        expect(open.value).toBe(true);
        // The intended target is the backdrop outside the dialog box.
        await userEvent.click(dialog, { position: { x: -20, y: 10 } });
        expect(open.value).toBe(false);
        expect(document.activeElement).toBe(anchor);
    } finally {
        vi.unstubAllGlobals();
        anchor.remove();
        await page.viewport(innerWidth, innerHeight);
    }
});

test('stops tracking a cleared anchor while the sheet stays open', async () => {
    const { innerWidth, innerHeight } = window;
    await page.viewport(900, 1080);
    const anchor = document.createElement('button');
    anchor.style.cssText = 'position:fixed; right:80px; top:100px';
    document.body.append(anchor);
    try {
        const props: InstanceType<typeof STSheet>['$props'] = { open: true, anchor, title: 'Keuze', closeLabel: 'Sluiten' };
        const screen = render(STSheet, { props });
        const dialog = screen.getByRole('dialog').element();
        expect(dialog.getBoundingClientRect().right).toBeCloseTo(anchor.getBoundingClientRect().right);
        await screen.rerender({ anchor: null });
        anchor.style.right = '120px';
        await new Promise(resolve => requestAnimationFrame(resolve));
        const rect = dialog.getBoundingClientRect();
        expect(rect.right).toBeCloseTo(document.documentElement.clientWidth - 16);
        expect(rect.top).toBeCloseTo(16);
        await page.viewport(390, 844);
        const narrow = dialog.getBoundingClientRect();
        expect(narrow.left).toBeCloseTo(12);
        expect(narrow.right).toBeCloseTo(document.documentElement.clientWidth - 12);
    } finally {
        anchor.remove();
        await page.viewport(innerWidth, innerHeight);
    }
});

test('fills the phone even in landscape with short content', async () => {
    const { innerWidth, innerHeight } = window;
    try {
        await page.viewport(844, 390);
        setTestDevice({ platform: 'iOS', phone: true });
        const screen = render(STSheet, { props: { open: true, title: 'Keuze', closeLabel: 'Sluiten' } });
        const dialog = screen.getByRole('dialog').element();
        const rect = dialog.getBoundingClientRect();
        expect(rect.width).toBe(844);
        expect(rect.height).toBe(346);
        expect(rect.bottom).toBe(390);
        const content = dialog.querySelector<HTMLElement>('.content')!;
        for (const side of ['left', 'right']) {
            content.style.setProperty('--safe-' + side, '48px');
            expect(getComputedStyle(content).getPropertyValue('padding-' + side)).toBe('48px');
            content.style.removeProperty('--safe-' + side);
        }
        expect(getComputedStyle(dialog, '::backdrop').backgroundColor).toBe('rgba(0, 0, 0, 0.25)');
    } finally {
        await page.viewport(innerWidth, innerHeight);
    }
});

test('syncs native form dismissal and allows reopening', async () => {
    const open = ref(true);
    const screen = render(() => h(STSheet, {
        'open': open.value,
        'title': 'Keuze',
        'closeLabel': 'Sluiten',
        'onUpdate:open': (value: boolean) => {
            open.value = value;
        },
    }, () => h('form', { method: 'dialog' }, h('button', 'Klaar'))));
    await screen.getByRole('button', { name: 'Klaar' }).click();
    await expect.poll(() => open.value).toBe(false);
    open.value = true;
    await expect.element(screen.getByRole('dialog')).toBeVisible();
});

test.each([false, true])('keeps a tall sheet in the viewport and scrolls to the last control (phone: %s)', async (phone) => {
    const { innerWidth, innerHeight } = window;
    await page.viewport(phone ? 844 : 900, phone ? 390 : 600);
    setTestDevice({ platform: phone ? 'iOS' : 'web', phone });
    const anchor = document.createElement('button');
    anchor.style.cssText = 'position:fixed; right:40px; bottom:20px';
    document.body.append(anchor);
    try {
        const open = ref(false);
        const reached = ref(false);
        const screen = render(() => h(STSheet, {
            open: open.value,
            anchor,
            title: 'Keuze',
            closeLabel: 'Sluiten',
        }, () => [
            h('div', { style: 'height: 900px' }),
            h('button', { onClick: () => { reached.value = true; } }, 'Laatste optie'),
        ]));
        open.value = true;
        const sheet = screen.getByRole('dialog');
        await expect.element(sheet).toBeVisible();
        const dialog = sheet.element() as HTMLDialogElement;
        const rect = dialog.getBoundingClientRect();
        expect(rect.top).toBeCloseTo(phone ? 44 : 12);
        expect(rect.bottom).toBeCloseTo(phone ? 390 : 588);
        const effectiveHeight = phone ? 350 : 550;
        dialog.style.setProperty('--vh', effectiveHeight / 100 + 'px');
        const capped = dialog.getBoundingClientRect();
        expect(capped.top).toBeCloseTo(phone ? 44 : 12);
        expect(capped.bottom).toBeCloseTo(effectiveHeight - (phone ? 0 : 12));
        const close = screen.getByRole('button', { name: 'Sluiten' });
        await expect.element(close).toBeVisible();
        expect(close.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(capped.top);
        await expect.element(close).toHaveTextContent(phone ? 'Sluiten' : /^$/);
        const last = screen.getByRole('button', { name: 'Laatste optie' });
        expect(['auto', 'scroll']).toContain(getComputedStyle(dialog).overflowY);
        expect(last.element().getBoundingClientRect().top).toBeGreaterThan(capped.bottom);
        dialog.scrollTop = dialog.scrollHeight;
        expect(last.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(capped.bottom);
        await last.click();
        expect(reached.value).toBe(true);
    } finally {
        anchor.remove();
        await page.viewport(innerWidth, innerHeight);
    }
});

test('restores the modal when the parent rejects a native form dismissal', async () => {
    const update = vi.fn();
    const screen = render(STSheet, {
        props: { 'open': false, 'title': 'Keuze', 'closeLabel': 'Sluiten', 'onUpdate:open': update },
        slots: { default: () => h('form', { method: 'dialog' }, h('button', 'Klaar')) },
    });
    await screen.rerender({ open: true });
    await screen.getByRole('button', { name: 'Klaar' }).click();
    await expect.poll(() => update.mock.calls).toEqual([[false]]);
    await expect.element(screen.getByRole('dialog')).toBeVisible();
    expect(screen.getByRole('dialog').element().matches(':modal')).toBe(true);
});

test.each([
    { frame: 360, start: 361 },
    { frame: 298, start: 312 },
])('starts a new drag at the visible top after lost capture at $start ms', async ({ frame, start }) => {
    const { innerWidth, innerHeight } = window;
    await page.viewport(390, 844);
    setTestDevice({ platform: 'iOS', phone: true });
    try {
        const screen = render(STSheet, {
            props: { open: true, variant: 'menu', title: 'Weergave', closeLabel: 'Sluiten' },
            slots: { default: 'Zichtbare gegevens' },
        });
        const handle = screen.getByTestId('sheet-handle').element();
        const dialog = screen.getByRole('dialog').element();
        const top = () => dialog.getBoundingClientRect().top;
        const initial = top();
        const touch = (type: string, clientY: number, timeStamp: number) => {
            const event = new PointerEvent(type, {
                bubbles: true, isPrimary: true, pointerId: 1, pointerType: 'touch', clientX: 195, clientY, button: 0,
            });
            Object.defineProperty(event, 'timeStamp', { value: timeStamp });
            handle.dispatchEvent(event);
        };
        let nextFrame = 0;
        const pending = new Map<number, FrameRequestCallback>();
        const frames = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
            pending.set(++nextFrame, callback);
            return nextFrame;
        });
        const cancel = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
            pending.delete(id);
        });
        const draw = (time: number) => {
            expect(pending.size).toBe(1);
            const [callback] = pending.values();
            pending.clear();
            callback(time);
        };
        try {
            touch('pointerdown', 60, 0);
            touch('pointermove', 280, 100);
            draw(100);
            expect(top() - initial).toBeCloseTo(212);
            touch('lostpointercapture', 280, 110);
            draw(frame);
            touch('pointerdown', 60, start);
            expect(pending.size).toBe(0);
            touch('pointermove', 160, start + 30);
            draw(start + 35);
            expect(top() - initial).toBeCloseTo(92);
        } finally {
            cancel.mockRestore();
            frames.mockRestore();
        }
    } finally {
        await page.viewport(innerWidth, innerHeight);
    }
});

test('clears an interrupted drag when switching away from the phone menu', async () => {
    const { innerWidth, innerHeight } = window;
    await page.viewport(390, 844);
    setTestDevice({ platform: 'iOS', phone: true });
    try {
        const screen = render(STSheet, {
            props: { open: true, variant: 'menu', title: 'Weergave', closeLabel: 'Sluiten' },
            slots: { default: 'Zichtbare gegevens' },
        });
        const handle = screen.getByTestId('sheet-handle');
        const dialog = screen.getByRole('dialog').element() as HTMLDialogElement;
        const touch = (type: string, clientY: number) => handle.element().dispatchEvent(new PointerEvent(type, {
            bubbles: true, isPrimary: true, pointerId: 1, pointerType: 'touch', clientX: 195, clientY, button: 0,
        }));
        touch('pointerdown', 60);
        touch('pointermove', 220);
        await expect.poll(() => dialog.style.transform).toBe('translateY(152px)');
        await screen.rerender({ variant: 'default' });
        expect(dialog.style.transform).toBe('');
        await screen.rerender({ variant: 'menu' });
        await new Promise(resolve => requestAnimationFrame(resolve));
        touch('pointerdown', 60);
        touch('pointermove', 110);
        await expect.poll(() => dialog.style.transform).toBe('translateY(42px)');
        touch('lostpointercapture', 110);
        await expect.poll(() => dialog.style.transform).toBe('');
        expect(dialog.open).toBe(true);
    } finally {
        await page.viewport(innerWidth, innerHeight);
    }
});

test('returns the phone menu to its position when the parent refuses a drag dismissal', async () => {
    const { innerWidth, innerHeight } = window;
    await page.viewport(390, 844);
    setTestDevice({ platform: 'iOS', phone: true });
    try {
        const update = vi.fn();
        const screen = render(STSheet, {
            props: { 'open': true, 'variant': 'menu', 'title': 'Weergave', 'closeLabel': 'Sluiten', 'onUpdate:open': update },
            slots: { default: 'Zichtbare gegevens' },
        });
        const dialog = screen.getByRole('dialog');
        const handle = screen.getByTestId('sheet-handle');
        const top = () => handle.element().getBoundingClientRect().top;
        const initial = top();
        for (const attempt of [1, 2]) {
            await userEvent.dragAndDrop(handle, dialog, { targetPosition: { x: 180, y: 380 } });
            await expect.poll(() => update.mock.calls.length).toBe(attempt);
            await expect.poll(top).toBeCloseTo(initial);
        }
    } finally {
        await page.viewport(innerWidth, innerHeight);
    }
});

test('keeps menu controls clear of landscape phone insets', async () => {
    const { innerWidth, innerHeight } = window;
    await page.viewport(844, 390);
    setTestDevice({ platform: 'iOS', phone: true });
    try {
        const screen = render(STSheet, {
            props: { open: true, variant: 'menu', title: 'Weergave', closeLabel: 'Sluiten' },
            slots: { default: () => h('div', { style: 'flex: 1', tabindex: 0 }, 'Zichtbare gegevens') },
        });
        const dialog = screen.getByRole('dialog').element() as HTMLElement;
        dialog.style.setProperty('--safe-left', '44px');
        dialog.style.setProperty('--safe-right', '48px');
        dialog.style.setProperty('--safe-bottom', '21px');
        const content = screen.getByText('Zichtbare gegevens').element() as HTMLElement;
        content.focus();
        await userEvent.keyboard('{Tab}');
        const button = screen.getByRole('button', { name: 'Sluiten' });
        await expect.element(button).toHaveFocus();
        const menu = content.getBoundingClientRect();
        const close = button.element().getBoundingClientRect();
        expect(close.top).toBeCloseTo(menu.bottom);
        expect.soft(menu.left).toBeGreaterThanOrEqual(44);
        expect.soft(menu.right).toBeLessThanOrEqual(844 - 48);
        expect.soft(close.right).toBeLessThanOrEqual(844 - 48);
        expect.soft(close.bottom).toBeLessThanOrEqual(390 - 21);
        dialog.style.setProperty('--safe-bottom', '0px');
        expect(button.element().getBoundingClientRect().bottom).toBeCloseTo(close.bottom + 21);
    } finally {
        await page.viewport(innerWidth, innerHeight);
    }
});

test('provides an accessible close button without a header for compact menus', async () => {
    const screen = render(STSheet, {
        props: { open: true, variant: 'menu', title: 'Weergave', closeLabel: 'Sluiten' },
        slots: { default: 'Zichtbare gegevens' },
    });
    const dialog = screen.getByRole('dialog', { name: 'Weergave' }).element();
    expect(dialog.textContent).toBe('Zichtbare gegevens');
    expect(screen.getByRole('button', { name: 'Sluiten' }).element()).toBeInTheDocument();
    expect(dialog.getBoundingClientRect().width).toBeLessThanOrEqual(320);
    await userEvent.keyboard('{Escape}');
});

test.each([['start', 'left'], ['end', 'right']] as const)('align %s lines the sheet up with the %s edge of the anchor', async (align, edge) => {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    await page.viewport(900, 800);
    const anchor = document.createElement('button');
    anchor.style.cssText = 'position: fixed; left: 380px; width: 120px; top: 10px; height: 24px';
    document.body.append(anchor);
    onTestFinished(() => anchor.remove());
    const { container } = render(() => h(STSheet, { open: true, title: 'Profiel', closeLabel: 'Sluiten', variant: 'menu', align, anchor }, () => 'Inhoud'));
    const sheet = container.querySelector('dialog')!;

    await expect.poll(() => Math.round(sheet.getBoundingClientRect()[edge])).toBe(Math.round(anchor.getBoundingClientRect()[edge]));
});

test('height content makes a menu on a phone as high as its content, at the bottom of the screen', async () => {
    setTestDevice({ platform: 'iOS', phone: true });
    const { container } = render(() => (['full', 'content'] as const).map(height => h(STSheet, { open: true, title: height, closeLabel: 'Sluiten', variant: 'menu', height }, () => h('div', { style: 'height: 100px' }))));
    const [full, content] = [...container.querySelectorAll('dialog')].map(sheet => sheet.getBoundingClientRect());

    expect(content!.height).toBeLessThan(200);
    expect(content!.height).toBeLessThan(full!.height);
    expect(content!.bottom).toBeCloseTo(window.innerHeight, 0);
});
