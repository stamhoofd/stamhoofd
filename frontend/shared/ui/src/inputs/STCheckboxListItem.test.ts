import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h, ref } from 'vue';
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
test('on a phone, shows the right slot below the text and the content below both', () => {
    expect(window.innerWidth).toBeLessThanOrEqual(450);
    const { screen } = renderItem({}, true);
    const text = screen.getByText('Andere leden krijgen deze vragenlijst niet te zien.').element().getBoundingClientRect();
    const select = screen.getByRole('combobox', { name: 'Voor wie' }).element().getBoundingClientRect();
    const content = screen.getByTestId('content').element().getBoundingClientRect();

    expect(select.top).toBeGreaterThanOrEqual(text.bottom);
    expect(select.left).toBe(text.left);
    expect(content.top).toBeGreaterThanOrEqual(select.bottom);
    expect(content.left).toBe(text.left);
});

test('on a phone, keeps the bottom padding of the text without a right slot', () => {
    expect(window.innerWidth).toBeLessThanOrEqual(450);
    const { container } = render(STCheckboxListItem, { props: { title: 'Enkel voor sommige leden' } });
    expect(parseFloat(getComputedStyle(container.querySelector('.middle')!).paddingBottom)).toBeGreaterThan(0);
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
