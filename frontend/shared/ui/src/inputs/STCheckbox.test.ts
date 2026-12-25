import { expect, test, vi } from 'vitest';
import { cdp, page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h, nextTick, ref } from 'vue';
import { drawnColor } from '../../tests/color.ts';
import STCheckbox from './STCheckbox.vue';

test('toggles with the visible label and space', async () => {
    const selected = ref(false);
    const screen = render(() => h(STCheckbox, {
        'modelValue': selected.value,
        'onUpdate:modelValue': (value: boolean) => {
            selected.value = value;
        },
    }, () => 'Telefoonnummer'));

    const input = screen.getByRole('checkbox', { name: 'Telefoonnummer' }).element() as HTMLInputElement;
    await screen.getByTestId('checkbox').click();
    expect(selected.value).toBe(true);
    input.focus();
    await userEvent.keyboard('[Space]');
    expect(selected.value).toBe(false);
    expect(input.checked).toBe(false);
});

test('restores a mixed selection when the parent refuses a change', async () => {
    const update = vi.fn();
    const screen = render(STCheckbox, {
        props: { 'ariaLabel': 'Alle rijen', 'indeterminate': true, 'modelValue': false, 'onUpdate:modelValue': update },
    });
    const input = screen.getByRole('checkbox', { name: 'Alle rijen' }).element() as HTMLInputElement;
    expect(input.indeterminate).toBe(true);
    input.click();
    await nextTick();
    expect(update).toHaveBeenCalledWith(true);
    expect(input.checked).toBe(false);
    expect(input.indeterminate).toBe(true);
});

test.each([{ disabled: true, manual: false }, { disabled: false, manual: true }])('prevents direct activation with %o', (props) => {
    const screen = render(STCheckbox, { props });
    const input = screen.getByRole('checkbox', { name: 'Selecteer' }).element() as HTMLInputElement;
    if (props.manual) {
        expect(input.getAttribute('aria-disabled')).toBe('true');
    }
    input.click();
    expect(input.checked).toBe(false);
    expect(input.disabled || input.tabIndex === -1).toBe(true);
});

test('preserves line markup, custom test ids and modified clicks', () => {
    const screen = render(STCheckbox, { props: { onlyLine: true, dataTestid: 'row' } });
    const label = screen.getByTestId('row').element();
    expect(label.matches('label.checkbox-line')).toBe(true);
    const input = label.querySelector('input')!;
    for (const modifier of ['shiftKey', 'metaKey', 'ctrlKey']) {
        input.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, [modifier]: true }));
        expect(input.checked).toBe(false);
    }
});

test('keeps the accessible names of enclosing list labels', async () => {
    const screen = render(() => h('div', ['Naam', 'E-mailadres'].map(text =>
        h('label', [h(STCheckbox), h('span', text)]),
    )));
    await nextTick();
    expect(screen.getByRole('checkbox', { name: 'Naam' }).query()).not.toBeNull();
    expect(screen.getByRole('checkbox', { name: 'E-mailadres' }).query()).not.toBeNull();
});

test('skips manual indicators and lets space toggle a standalone check mark', async () => {
    const screen = render(() => h('div', [
        h('button', 'Sorteren'),
        h(STCheckbox, { onlyLine: true, manual: true, ariaLabel: 'Volgt sortering' }),
        h(STCheckbox, { onlyLine: true, ariaLabel: 'Selecteer rij' }),
    ]));
    const button = screen.container.querySelector('button')!;
    button.focus();
    await userEvent.keyboard('[Tab]');
    const input = screen.getByRole('checkbox', { name: 'Selecteer rij' }).element() as HTMLInputElement;
    expect(document.activeElement).toBe(input);
    await userEvent.keyboard('[Space]');
    expect(input.checked).toBe(true);
});

test('keeps the fallback name inside an empty row label', async () => {
    const screen = render(() => h('label', [h(STCheckbox)]));
    await nextTick();
    expect(screen.getByRole('checkbox', { name: 'Selecteer' }).query()).not.toBeNull();
});

test('keeps a regular checkbox clickable without activating the row button', async () => {
    const rowAction = vi.fn();
    const update = vi.fn();
    const screen = render(() => h('div', [
        h('button', { onClick: rowAction }, 'Bewerken'),
        h(STCheckbox, {
            'modelValue': true,
            'onUpdate:modelValue': update,
            'ariaLabel': 'Ingeschakeld',
        }),
    ]));
    const row = screen.container.querySelector('button')!;
    row.focus();
    await userEvent.keyboard('[Space]');
    expect(rowAction).toHaveBeenCalledTimes(1);
    rowAction.mockClear();
    await userEvent.keyboard('[Tab]');
    expect(document.activeElement).toBe(screen.getByRole('checkbox').element());
    await userEvent.keyboard('[Space]');
    expect(update).toHaveBeenCalledWith(false);
    update.mockClear();
    await screen.getByTestId('checkbox').click();
    expect(update).toHaveBeenCalledWith(false);
    expect(rowAction).not.toHaveBeenCalled();
});

test('uses the enclosing label when its text arrives later', async () => {
    const text = ref('');
    const screen = render(() => h('label', [h(STCheckbox), h('span', text.value)]));
    await nextTick();
    expect(screen.getByRole('checkbox', { name: 'Selecteer' }).query()).not.toBeNull();
    text.value = 'E-mailadres';
    await expect.element(screen.getByRole('checkbox', { name: 'E-mailadres' })).toBeInTheDocument();
    text.value = '';
    await expect.element(screen.getByRole('checkbox', { name: 'Selecteer' })).toBeInTheDocument();
});

test('reflects parent updates when a row cancels native activation', async () => {
    const selected = ref(false);
    const screen = render(() => h(STCheckbox, {
        modelValue: selected.value,
        onClick: (event: MouseEvent) => {
            event.stopPropagation();
            event.preventDefault();
            selected.value = !selected.value;
        },
    }));
    const input = screen.container.querySelector('input')!;
    await screen.getByTestId('checkbox').click();
    expect(selected.value).toBe(true);
    await expect.poll(() => input.checked).toBe(true);
    input.focus();
    await userEvent.keyboard('[Space]');
    expect(selected.value).toBe(false);
    await expect.poll(() => input.checked).toBe(false);
});

test('lets clicks on a disabled preview reach the row once', async () => {
    const rowAction = vi.fn();
    const update = vi.fn();
    const screen = render(() => h('div', { onClick: rowAction }, [
        h(STCheckbox, { 'disabled': true, 'onUpdate:modelValue': update }),
    ]));
    await screen.getByTestId('checkbox').click({ force: true });
    expect(rowAction).toHaveBeenCalledTimes(1);
    expect(update).not.toHaveBeenCalled();
});

test('updates the accessible name and spacing when the label slot changes', async () => {
    const visible = ref(true);
    const screen = render(() => h(STCheckbox, {}, visible.value ? { default: () => 'Telefoonnummer' } : {}));
    const label = screen.getByTestId('checkbox').element();
    expect(label.classList.contains('with-text')).toBe(true);
    visible.value = false;
    await nextTick();
    expect(label.classList.contains('with-text')).toBe(false);
    await expect.element(screen.getByRole('checkbox', { name: 'Selecteer' })).toBeInTheDocument();
    visible.value = true;
    await nextTick();
    expect(label.classList.contains('with-text')).toBe(true);
    await expect.element(screen.getByRole('checkbox', { name: 'Telefoonnummer' })).toBeInTheDocument();
});

test('keeps a name when the mounted slot renders no text', async () => {
    const text = ref('');
    const screen = render(() => h(STCheckbox, {}, () => h('span', text.value)));
    await nextTick();
    expect(screen.getByRole('checkbox', { name: 'Selecteer' }).query()).not.toBeNull();
    text.value = 'Naam';
    await expect.element(screen.getByRole('checkbox', { name: 'Naam' })).toBeInTheDocument();
    text.value = '';
    await expect.element(screen.getByRole('checkbox', { name: 'Selecteer' })).toBeInTheDocument();
});

test('falls back to a name when the slot label is hidden', async () => {
    const visible = ref(false);
    const screen = render(() => h(STCheckbox, {}, () => h('span', {
        style: { display: visible.value ? '' : 'none' },
    }, 'Naam')));
    await nextTick();
    expect(screen.getByRole('checkbox', { name: 'Selecteer' }).query()).not.toBeNull();
    visible.value = true;
    await expect.element(screen.getByRole('checkbox', { name: 'Naam' })).toBeInTheDocument();
    visible.value = false;
    await expect.element(screen.getByRole('checkbox', { name: 'Selecteer' })).toBeInTheDocument();
});

test('ignores decorative text when the slot is hidden from assistive technology', async () => {
    const hidden = ref(true);
    const screen = render(() => h(STCheckbox, {}, () => h('span', {
        'aria-hidden': hidden.value,
    }, [h('span', 'Naam')])));
    await nextTick();
    expect(screen.getByRole('checkbox', { name: 'Selecteer' }).query()).not.toBeNull();
    hidden.value = false;
    await expect.element(screen.getByRole('checkbox', { name: 'Naam' })).toBeInTheDocument();
    hidden.value = true;
    await expect.element(screen.getByRole('checkbox', { name: 'Selecteer' })).toBeInTheDocument();
});

test.each([{ display: 'none' }, { visibility: 'hidden' }])('uses the visible name after opening a container hidden with %o', async (style) => {
    const open = ref(false);
    const screen = render(() => h('div', { style: open.value ? {} : style }, [
        h(STCheckbox, {}, () => 'E-mailadres'),
    ]));
    await nextTick();
    open.value = true;
    await expect.element(screen.getByRole('checkbox', { name: 'E-mailadres' })).toBeInTheDocument();
});

test('updates the accessible name when a responsive label disappears and returns', async () => {
    await import('@stamhoofd/scss/base/responsive-helpers.scss');
    const { innerWidth, innerHeight } = window;
    try {
        await page.viewport(1280, 800);
        const screen = render(() => h(STCheckbox, {}, () => h('span', { class: 'hide-small' }, 'Naam')));
        await expect.element(screen.getByText('Naam')).toBeVisible();
        await expect.element(screen.getByRole('checkbox', { name: 'Naam' })).toBeInTheDocument();
        await page.viewport(390, 844);
        await expect.element(screen.getByText('Naam')).not.toBeVisible();
        await expect.element(screen.getByRole('checkbox', { name: 'Selecteer' })).toBeInTheDocument();
        await page.viewport(1280, 800);
        await expect.element(screen.getByText('Naam')).toBeVisible();
        await expect.element(screen.getByRole('checkbox', { name: 'Naam' })).toBeInTheDocument();
    } finally {
        await page.viewport(innerWidth, innerHeight);
    }
});

test('keeps a fallback after opening a container with separately hidden text', async () => {
    const open = ref(false);
    const showText = ref(false);
    const screen = render(() => h('div', { style: { visibility: open.value ? 'visible' : 'hidden' } }, [
        h(STCheckbox, {}, () => h('span', { style: { visibility: showText.value ? 'visible' : 'hidden' } }, 'Naam')),
    ]));
    await nextTick();
    open.value = true;
    await expect.element(screen.getByRole('checkbox', { name: 'Selecteer' })).toBeInTheDocument();
    showText.value = true;
    await expect.element(screen.getByRole('checkbox', { name: 'Naam' })).toBeInTheDocument();
});

test('updates the accessible name when a parent switches to icon-only mode', async () => {
    await import('@stamhoofd/scss/base/responsive-helpers.scss');
    const { innerWidth, innerHeight } = window;
    try {
        await page.viewport(390, 844);
        const compact = ref(false);
        const screen = render(() => h('div', { class: { 'only-icon-smartphone': compact.value } }, [
            h(STCheckbox, {}, () => h('span', 'Naam')),
        ]));
        await expect.element(screen.getByRole('checkbox', { name: 'Naam' })).toBeInTheDocument();
        compact.value = true;
        await expect.element(screen.getByText('Naam')).not.toBeVisible();
        await expect.element(screen.getByRole('checkbox', { name: 'Selecteer' })).toBeInTheDocument();
        compact.value = false;
        await expect.element(screen.getByText('Naam')).toBeVisible();
        await expect.element(screen.getByRole('checkbox', { name: 'Naam' })).toBeInTheDocument();
    } finally {
        await page.viewport(innerWidth, innerHeight);
    }
});

test.each([['medium', 18], ['small', 16]] as const)('renders a %s box and click area of %i px', async (size, pixels) => {
    await import('@stamhoofd/scss/components/checkbox.scss');
    const screen = render(STCheckbox, { props: { size, ariaLabel: 'Kapoenen' } });
    const box = screen.container.querySelector('label > div > div:first-child')!.getBoundingClientRect();
    const input = screen.getByRole('checkbox', { name: 'Kapoenen' }).element().getBoundingClientRect();
    expect([box.width, box.height, input.width, input.height]).toEqual([pixels, pixels, pixels, pixels]);
});

test.each([['medium', 22], ['small', 20]] as const)('renders a larger %s box and click area of %i px on touch screens', async (size, pixels) => {
    await import('@stamhoofd/scss/components/checkbox.scss');
    await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    try {
        const screen = render(STCheckbox, { props: { size, ariaLabel: 'Kapoenen' } });
        const box = screen.container.querySelector('label > div > div:first-child')!.getBoundingClientRect();
        const input = screen.getByRole('checkbox', { name: 'Kapoenen' }).element().getBoundingClientRect();
        expect([box.width, box.height, input.width, input.height]).toEqual([pixels, pixels, pixels, pixels]);
    } finally {
        await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: false });
    }
});

test('sets the id on the input so a label elsewhere toggles it', async () => {
    const selected = ref(false);
    const screen = render(() => h('div', [
        h(STCheckbox, { 'id': 'consent', 'ariaLabel': 'Toestemming', 'modelValue': selected.value, 'onUpdate:modelValue': (value: boolean) => {
            selected.value = value;
        } }),
        h('label', { for: 'consent' }, 'Ik geef toestemming'),
    ]));
    const input = screen.getByRole('checkbox', { name: 'Toestemming' }).element() as HTMLInputElement;
    expect(input.id).toBe('consent');
    (screen.getByText('Ik geef toestemming').element() as HTMLElement).click();
    await nextTick();
    expect(selected.value).toBe(true);
});

test.each([{ onlyLine: false }, { onlyLine: true }])('shows the primary focus ring when %o is reached with Tab, and toggles with space', async (props) => {
    await import('@stamhoofd/scss/components/checkbox.scss');
    const selected = ref(false);
    const screen = render(() => h('div', { style: { '--color-primary': 'rgb(10, 120, 30)' } }, [
        h('button', 'Vorige'),
        h(STCheckbox, { ...props, 'modelValue': selected.value, 'onUpdate:modelValue': (value: boolean) => {
            selected.value = value;
        } }, () => 'Telefoonnummer'),
    ]));
    const input = screen.getByRole('checkbox', { name: 'Telefoonnummer' }).element() as HTMLInputElement;
    const box = screen.container.querySelector('label > div > div:first-child')!;

    screen.container.querySelector('button')!.focus();
    await userEvent.keyboard('[Tab]');
    expect(document.activeElement).toBe(input);
    const { outlineStyle, outlineWidth, outlineColor } = getComputedStyle(box);
    expect([outlineStyle, outlineWidth, drawnColor(outlineColor)]).toEqual(['solid', '2px', 'rgb(10, 120, 30)']);

    await userEvent.keyboard('[Space]');
    expect(selected.value).toBe(true);
    await userEvent.keyboard('[Space]');
    expect(selected.value).toBe(false);
});

/** The transform of the box, once its transition has finished. */
async function boxTransform(screen: ReturnType<typeof render>) {
    await nextTick();
    const box = screen.container.querySelector('.checkbox > div > div:first-child')!;
    const read = () => getComputedStyle(box).transform;
    // Reading the style starts the transition
    read();
    document.getAnimations().forEach(animation => animation.finish());
    return read();
}

function pointer(target: Element, type: string) {
    target.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', bubbles: true, isPrimary: true }));
}

test.each(['pointerup', 'pointercancel'])('shrinks the box while a finger is down, until %s', async (end) => {
    const screen = render(STCheckbox, { props: { ariaLabel: 'Kapoenen' } });
    const input = screen.getByRole('checkbox', { name: 'Kapoenen' }).element();
    expect(await boxTransform(screen)).toBe('none');

    pointer(input, 'pointerdown');
    expect(await boxTransform(screen)).toBe('matrix(0.8, 0, 0, 0.8, 0, 0)');

    pointer(input, end);
    expect(await boxTransform(screen)).toBe('none');
});

test.each([['disabled'], ['manual']] as const)('does not shrink the box when %s', async (prop) => {
    const screen = render(STCheckbox, { props: { ariaLabel: 'Kapoenen', [prop]: true } });

    pointer(screen.getByRole('checkbox', { name: 'Kapoenen' }).element(), 'pointerdown');
    expect(await boxTransform(screen)).toBe('none');
});
