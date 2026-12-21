import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h, nextTick, ref } from 'vue';
import STCheckboxListItem from './STCheckboxListItem.vue';

// Native clicks: Playwright pointer actions hang while another test file resizes the viewport
function click(element: Element) {
    (element as HTMLElement).click();
}

function renderItem(props: Record<string, unknown> = {}, initial = false) {
    const checked = ref(initial);
    const screen = render(() => h(STCheckboxListItem, {
        'title': 'Enkel voor sommige leden',
        'description': 'Andere leden krijgen deze vragenlijst niet te zien.',
        ...props,
        'modelValue': checked.value,
        'onUpdate:modelValue': (value: boolean) => {
            checked.value = value;
        },
    }, {
        default: () => h('div', { 'data-testid': 'content' }, 'Voorwaarden'),
        right: () => h('select', { 'aria-label': 'Voor wie' }),
    }));
    return { screen, checked };
}

test('clicking the title or description toggles the checkbox', () => {
    const { screen, checked } = renderItem();
    const checkbox = screen.getByRole('checkbox', { name: 'Enkel voor sommige leden Andere leden krijgen deze vragenlijst niet te zien.' });
    expect((checkbox.element() as HTMLInputElement).checked).toBe(false);

    click(screen.getByText('Enkel voor sommige leden').element());
    expect(checked.value).toBe(true);

    click(screen.getByText('Andere leden krijgen deze vragenlijst niet te zien.').element());
    expect(checked.value).toBe(false);
});

test('only shows the content while checked, and clicking it does not toggle', async () => {
    const { screen, checked } = renderItem();
    expect(screen.container.querySelector('[data-testid="content"]')).toBeNull();

    click(screen.getByText('Enkel voor sommige leden').element());
    const content = screen.getByTestId('content');
    await expect.element(content).toBeVisible();

    click(content.element());
    expect(checked.value).toBe(true);
});

test('does not toggle when disabled', () => {
    const { screen, checked } = renderItem({ disabled: true });
    expect((screen.getByRole('checkbox').element() as HTMLInputElement).disabled).toBe(true);
    click(screen.getByText('Enkel voor sommige leden').element());
    expect(checked.value).toBe(false);
});

// Uses the default viewport of the browser tests (414 px): resizing it makes pointer actions in other test files hang
test('on a phone, keeps an arbitrary right slot next to the text, like STListItem', () => {
    expect(window.innerWidth).toBeLessThanOrEqual(450);
    const screen = render(() => h(STCheckboxListItem, { title: 'Leiding', modelValue: true }, {
        right: () => h('span', { 'data-testid': 'right' }, '12'),
        default: () => h('div', { 'data-testid': 'content' }, 'Voorwaarden'),
    }));
    const text = screen.getByText('Leiding').element().getBoundingClientRect();
    const right = screen.getByTestId('right').element().getBoundingClientRect();
    expect(right.left).toBeGreaterThanOrEqual(text.right);
    expect(right.top).toBeLessThan(text.bottom);
    expect(screen.getByTestId('content').element().getBoundingClientRect().top).toBeGreaterThanOrEqual(text.bottom);
    expect(parseFloat(getComputedStyle(screen.container.querySelector('.middle')!).paddingBottom)).toBeGreaterThan(0);
});

test('always shows the footer, below the content that only shows while checked', async () => {
    const checked = ref(false);
    const screen = render(() => h(STCheckboxListItem, {
        'title': 'Afwijken van de standaardinstelling',
        'modelValue': checked.value,
        'onUpdate:modelValue': (value: boolean) => {
            checked.value = value;
        },
    }, {
        default: () => h('div', { 'data-testid': 'content' }, 'Voorwaarden'),
        footer: () => h('div', { 'data-testid': 'footer' }, 'Leeftijd ≥ 18'),
    }));
    expect(screen.container.querySelector('[data-testid="content"]')).toBeNull();
    const footer = screen.getByTestId('footer').element();

    click(footer);
    expect(checked.value).toBe(false);

    click(screen.getByText('Afwijken van de standaardinstelling').element());
    expect(checked.value).toBe(true);
    await expect.element(screen.getByTestId('content')).toBeVisible();
    const content = screen.getByTestId('content').element().getBoundingClientRect();
    expect(screen.getByTestId('footer').element().getBoundingClientRect().top).toBeGreaterThanOrEqual(content.bottom);
});

function pointer(target: Element, type: string) {
    target.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', bubbles: true, isPrimary: true }));
}

const pressed = ['1', 'matrix(0.8, 0, 0, 0.8, 0, 0)'];
const released = ['0', 'none'];

/** The opacity of the click layer of the row and the transform of the checkbox, once their transitions have finished. */
async function pressedStyles(screen: ReturnType<typeof render>) {
    await nextTick();
    const row = screen.container.querySelector('.st-checkbox-list-item')!;
    const box = row.querySelector('.checkbox > div > div:first-child')!;
    const read = () => [getComputedStyle(row, '::before').opacity, getComputedStyle(box).transform];
    // Reading the styles starts the transitions
    read();
    document.getAnimations().forEach(animation => animation.finish());
    return read();
}

test.each(['pointerup', 'pointercancel'])('shows a pressed row and checkbox while a finger is on the text or checkbox, until %s', async (end) => {
    const { screen } = renderItem();
    expect(await pressedStyles(screen)).toEqual(released);

    for (const target of [screen.container.querySelector('label.text')!, screen.getByRole('checkbox').element()]) {
        pointer(target, 'pointerdown');
        expect(await pressedStyles(screen)).toEqual(pressed);

        pointer(target, end);
        expect(await pressedStyles(screen)).toEqual(released);
    }
});

test('shows no pressed state for the controls in its slots, or when disabled', async () => {
    const { screen } = renderItem({}, true);
    pointer(screen.getByRole('combobox', { name: 'Voor wie' }).element(), 'pointerdown');
    pointer(screen.getByTestId('content').element(), 'pointerdown');
    expect(await pressedStyles(screen)).toEqual(released);

    const disabled = renderItem({ disabled: true });
    pointer(disabled.screen.container.querySelector('label.text')!, 'pointerdown');
    expect(await pressedStyles(disabled.screen)).toEqual(released);
});
