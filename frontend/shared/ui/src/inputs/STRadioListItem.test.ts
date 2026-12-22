import { expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { h, nextTick, ref } from 'vue';
import STRadioListItem from './STRadioListItem.vue';

// Native clicks: Playwright pointer actions hang while another test file resizes the viewport
function click(element: Element) {
    (element as HTMLElement).click();
}

const rightAction = vi.fn();

function renderItems(props: Record<string, unknown> = {}, initial = 'closed') {
    const selected = ref(initial);
    const item = (value: string, title: string, description?: string) => h(STRadioListItem<string>, {
        value,
        title,
        description,
        'name': 'status',
        ...props,
        'modelValue': selected.value,
        'onUpdate:modelValue': (value: string | undefined) => {
            selected.value = value!;
        },
    }, {
        default: () => h('div', { 'data-testid': `content-${value}` }, [h('input', { 'aria-label': 'Datum' })]),
        right: () => h('button', { 'data-testid': `right-${value}`, 'onClick': rightAction }, 'Meer info'),
        footer: () => h('div', { 'data-testid': `footer-${value}` }, 'Leeftijd ≥ 18'),
    });
    const screen = render(() => h('div', [
        item('closed', 'Gesloten', 'Niemand kan inschrijven.'),
        item('date', 'Openen op een datum', 'De inschrijvingen gaan automatisch open.'),
        item('open', 'Open'),
    ]));
    const radio = (name: string) => screen.getByRole('radio', { name, exact: true }).element() as HTMLInputElement;
    return { screen, selected, radio };
}

test('names the radio after the title and description, and selects when either is clicked', async () => {
    const { screen, selected, radio } = renderItems();
    expect(radio('Gesloten Niemand kan inschrijven.').checked).toBe(true);
    expect(radio('Open').checked).toBe(false);

    click(screen.getByText('Openen op een datum').element());
    expect(selected.value).toBe('date');
    await expect.poll(() => radio('Gesloten Niemand kan inschrijven.').checked).toBe(false);

    click(screen.getByText('Niemand kan inschrijven.').element());
    expect(selected.value).toBe('closed');
    await expect.poll(() => radio('Open').checked).toBe(false);
});

test('selects when the row is clicked next to the text, but not through the controls in its slots', async () => {
    const { screen, selected } = renderItems();
    const rows = screen.container.querySelectorAll('.st-radio-list-item');

    click(screen.getByTestId('right-date').element());
    expect(rightAction).toHaveBeenCalledTimes(1);
    expect(selected.value).toBe('closed');

    click(rows[1].querySelector('.middle')!);
    expect(selected.value).toBe('date');
    expect(document.activeElement).toBe(rows[1].querySelector('input[type="radio"]'));

    click(screen.getByTestId('footer-open').element());
    expect(selected.value).toBe('open');

    await nextTick();
    click(screen.getByRole('textbox', { name: 'Datum' }).element());
    expect(selected.value).toBe('open');
});

test('only shows the content of the selected row, and always the footer below it', async () => {
    const { screen, selected } = renderItems();
    await expect.element(screen.getByTestId('content-closed')).toBeVisible();
    expect(screen.container.querySelector('[data-testid="content-date"]')).toBeNull();
    await expect.element(screen.getByTestId('footer-date')).toBeVisible();

    selected.value = 'date';
    await expect.element(screen.getByTestId('content-date')).toBeVisible();
    expect(screen.container.querySelector('[data-testid="content-closed"]')).toBeNull();

    const content = screen.getByTestId('content-date').element().getBoundingClientRect();
    expect(screen.getByTestId('footer-date').element().getBoundingClientRect().top).toBeGreaterThanOrEqual(content.bottom);
});

test('keeps the selection and its content when the parent refuses a click on another row', async () => {
    const item = (value: string, title: string) => h(STRadioListItem<string>, { value, title, 'name': 'status', 'modelValue': 'closed', 'onUpdate:modelValue': () => {} }, {
        default: () => h('div', { 'data-testid': `content-${value}` }, 'Voorwaarden'),
    });
    // Inside a link, which is no control of the rows themselves
    const screen = render(() => h('a', [item('closed', 'Gesloten'), item('open', 'Open')]));
    const radio = (name: string) => screen.getByRole('radio', { name, exact: true }).element() as HTMLInputElement;

    click(screen.container.querySelectorAll('.st-radio-list-item .middle')[1]);
    await expect.poll(() => radio('Open').checked).toBe(false);
    await expect.poll(() => radio('Gesloten').checked).toBe(true);
    await expect.element(screen.getByTestId('content-closed')).toBeVisible();
    expect(screen.container.querySelector('[data-testid="content-open"]')).toBeNull();
});

test('moves the selection with the arrow keys between rows with the same name', async () => {
    const { selected, radio } = renderItems();
    radio('Gesloten Niemand kan inschrijven.').focus();
    await userEvent.keyboard('[ArrowDown]');
    expect(selected.value).toBe('date');
    await userEvent.keyboard('[ArrowDown]');
    expect(selected.value).toBe('open');
});

test('does not select when disabled', () => {
    const { screen, selected, radio } = renderItems({ disabled: true });
    expect(radio('Open').disabled).toBe(true);
    click(screen.getByText('Open', { exact: true }).element());
    click(screen.container.querySelectorAll('.st-radio-list-item .middle')[2]);
    expect(selected.value).toBe('closed');
});

function pointer(target: Element, type: string) {
    target.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', bubbles: true, isPrimary: true }));
}

const pressed = ['1', 'matrix(0.8, 0, 0, 0.8, 0, 0)'];
const released = ['0', 'none'];

/** The opacity of the click layer of the last row and the transform of its circle, once their transitions have finished. */
async function pressedStyles(screen: ReturnType<typeof render>) {
    await nextTick();
    const row = [...screen.container.querySelectorAll('.st-radio-list-item')].pop()!;
    const circle = row.querySelector('.radio > div > div:first-child')!;
    const read = () => [getComputedStyle(row, '::before').opacity, getComputedStyle(circle).transform];
    // Reading the styles starts the transitions
    read();
    document.getAnimations().forEach(animation => animation.finish());
    return read();
}

test.each(['pointerup', 'pointercancel'])('shows a pressed row and circle while a finger is on the row, until %s', async (end) => {
    const { screen, radio } = renderItems();
    expect(await pressedStyles(screen)).toEqual(released);

    const row = [...screen.container.querySelectorAll('.st-radio-list-item')].pop()!;
    for (const target of [row.querySelector('label.text')!, radio('Open'), row.querySelector('.middle')!]) {
        pointer(target, 'pointerdown');
        expect(await pressedStyles(screen)).toEqual(pressed);

        pointer(target, end);
        expect(await pressedStyles(screen)).toEqual(released);
    }
});

test('shows no pressed state for the controls in its slots, or when disabled', async () => {
    const { screen } = renderItems();
    pointer(screen.getByTestId('right-open').element(), 'pointerdown');
    expect(await pressedStyles(screen)).toEqual(released);

    const disabled = renderItems({ disabled: true });
    pointer([...disabled.screen.container.querySelectorAll('label.text')].pop()!, 'pointerdown');
    expect(await pressedStyles(disabled.screen)).toEqual(released);
});
