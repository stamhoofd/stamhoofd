import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { h, nextTick, ref } from 'vue';
import { setTestDevice } from '../../tests/environment.ts';
import STCheckboxListItemDropdown from './STCheckboxListItemDropdown.vue';

// Native clicks: Playwright pointer actions hang while another test file resizes the viewport
function click(element: Element) {
    (element as HTMLElement).click();
}

const options = [
    { value: 'everyone', label: 'Voor iedereen' },
    { value: 'some', label: 'Voor sommige leden' },
    { value: 'nobody', label: 'Voor niemand' },
];

function renderRow(initial: boolean, props: Record<string, unknown> = {}) {
    const checked = ref(initial);
    const choice = ref('some');
    const screen = render(() => h(STCheckboxListItemDropdown, {
        'title': 'Optioneel',
        'description': 'Leden kunnen verder zonder deze vragenlijst in te vullen.',
        'dropdownLabel': 'Voor wie is deze vragenlijst optioneel?',
        options,
        ...props,
        'modelValue': checked.value,
        'onUpdate:modelValue': (value: boolean) => {
            checked.value = value;
        },
        'choice': choice.value,
        'onUpdate:choice': (value: unknown) => {
            choice.value = value as string;
        },
    }, {
        default: () => h('div', { 'data-testid': 'content' }, 'Voorwaarden'),
    }));
    return { screen, checked, choice };
}

test('only shows the dropdown while checked, and updates the choice', async () => {
    const { screen, checked, choice } = renderRow(false);
    expect(screen.container.querySelector('select')).toBeNull();

    click(screen.getByText('Optioneel').element());
    expect(checked.value).toBe(true);
    await nextTick();

    const select = screen.getByRole('combobox', { name: 'Voor wie is deze vragenlijst optioneel?' }).element() as HTMLSelectElement;
    expect([...select.options].map(option => option.text)).toEqual(['Voor iedereen', 'Voor sommige leden', 'Voor niemand']);
    expect(select.value).toBe('some');
    select.value = 'nobody';
    select.dispatchEvent(new Event('change'));
    expect(choice.value).toBe('nobody');
});

test('disables the dropdown with the row', () => {
    const { screen } = renderRow(true, { disabled: true });
    expect((screen.getByRole('combobox').element() as HTMLSelectElement).disabled).toBe(true);
});

// Uses the default viewport of the browser tests (414 px): resizing it makes pointer actions in other test files hang
test('on a phone, shows the dropdown below the text at full width and the content below it', async () => {
    await import('@stamhoofd/scss/components/inputs.scss');
    expect(window.innerWidth).toBeLessThanOrEqual(450);
    const { screen } = renderRow(true);
    const text = screen.getByText('Leden kunnen verder zonder deze vragenlijst in te vullen.').element().getBoundingClientRect();
    const select = screen.getByRole('combobox').element().getBoundingClientRect();
    const content = screen.getByTestId('content').element().getBoundingClientRect();

    expect(select.top).toBeGreaterThanOrEqual(text.bottom);
    expect(select.left).toBe(text.left);
    expect(select.right).toBe(content.right);
    expect(content.top).toBeGreaterThanOrEqual(select.bottom);
});

test('on a phone, keeps the bottom padding of the text while unchecked', () => {
    expect(window.innerWidth).toBeLessThanOrEqual(450);
    const { screen } = renderRow(false);
    expect(parseFloat(getComputedStyle(screen.container.querySelector('.middle')!).paddingBottom)).toBeGreaterThan(0);
});

test.each([
    ['desktop', 'small', 28, { platform: 'web', phone: false, width: 1280, height: 800 }],
    ['phone', 'large', 40, { platform: 'iOS', phone: true, width: 390, height: 844 }],
] as const)('on %s, uses a %s dropdown of %i px', async (_name, size, height, device) => {
    await import('@stamhoofd/scss/components/inputs.scss');
    setTestDevice(device);
    const { screen } = renderRow(true);
    const select = screen.getByRole('combobox').element();
    expect(select.closest('[data-size]')?.getAttribute('data-size')).toBe(size);
    expect(select.getBoundingClientRect().height).toBe(height);
});
