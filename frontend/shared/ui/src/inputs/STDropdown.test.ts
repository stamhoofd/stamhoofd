import { ComponentWithProperties, ModalStackComponent } from '@stamhoofd/browser-navigation';
import { expect, onTestFinished, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, h, reactive, ref } from 'vue';
import STListItem from '../layout/STListItem.vue';
import STBottomSheet from '../overlays/STBottomSheet.vue';
import STDropdown from './STDropdown.vue';
import STInputBox from './STInputBox.vue';

function renderDropdown(props: Record<string, unknown> = {}) {
    const value = ref('everyone');
    const screen = render(() => h(STDropdown, {
        ...props,
        'modelValue': value.value,
        'onUpdate:modelValue': (newValue: string) => {
            value.value = newValue;
        },
    }, () => [
        h('option', { value: 'everyone' }, 'Voor iedereen'),
        h('option', { value: 'some' }, 'Voor sommige leden'),
    ]));
    return { screen, value };
}

test('uses the label as the accessible name and updates the model', () => {
    const { screen, value } = renderDropdown({ label: 'Voor wie optioneel?' });
    const select = screen.getByRole('combobox', { name: 'Voor wie optioneel?' });
    const element = select.element() as HTMLSelectElement;
    element.value = 'some';
    element.dispatchEvent(new Event('change'));
    expect(value.value).toBe('some');
});

test('can be disabled', () => {
    const { screen } = renderDropdown({ disabled: true, label: 'Voor wie optioneel?' });
    expect((screen.getByRole('combobox').element() as HTMLSelectElement).disabled).toBe(true);
});

test.each([['medium', 38], ['small', 28], ['large', 40]] as const)('renders a %s dropdown of %i px high, with a font of at least 16 px on a phone', async (size, height) => {
    // Only inputs.scss: in the apps, body.scss raises the medium height to 43 px on phones
    await import('@stamhoofd/scss/components/inputs.scss');
    // The browser tests run at 414 px, the width of a phone
    expect(window.innerWidth).toBeLessThanOrEqual(600);
    const { screen } = renderDropdown({ size, label: 'Voor wie optioneel?' });
    const select = screen.getByRole('combobox').element();
    expect(select.getBoundingClientRect().height).toBe(height);
    expect(parseFloat(getComputedStyle(select).fontSize)).toBeGreaterThanOrEqual(16);
});

test.each([['default', false], ['full', true]] as const)('with width %s, fills a flex row: %s', async (width, fills) => {
    await import('@stamhoofd/scss/components/inputs.scss');
    const screen = render(() => h('div', { 'style': 'display: flex; width: 300px', 'data-testid': 'row' }, [
        h(STDropdown, { width, label: 'En of of' }, () => [h('option', 'en'), h('option', 'of')]),
    ]));
    const row = screen.getByTestId('row').element().getBoundingClientRect();
    const select = screen.getByRole('combobox').element().getBoundingClientRect();
    expect(select.width === row.width).toBe(fills);
});

test('fits the right slot of a list row with a title and description without making it taller', async () => {
    await import('@stamhoofd/scss/components/inputs.scss');
    await import('@stamhoofd/scss/base/text-styles-output.scss');
    const text = () => [h('h3', { class: 'style-title-list' }, 'E-mailadres'), h('p', { class: 'style-description-small' }, 'De kolom met het e-mailadres')];
    // A third row, so neither measured row is the last one without a divider
    const screen = render(() => h('div', [
        h(STListItem, { 'data-testid': 'with' }, {
            default: text,
            right: () => h(STDropdown, { size: 'small', label: 'Kolom' }, () => [h('option', 'Kolom A')]),
        }),
        h(STListItem, { 'data-testid': 'without' }, { default: text }),
        h(STListItem, null, { default: text }),
    ]));
    const withDropdown = screen.getByTestId('with').element().getBoundingClientRect().height;
    const without = screen.getByTestId('without').element().getBoundingClientRect().height;
    expect(withDropdown).toBe(without);
});

const options = [
    { value: 'main', label: 'Demovereniging', description: 'www.demovereniging.be', icon: 'success' },
    { value: 'webshop', label: 'Webshop', description: 'webshop.demovereniging.be', icon: 'clock' },
];

/** The dropdown presents its `options` in the navigation around it. */
function renderInNavigation(props: Record<string, unknown>, getValue: () => string) {
    const View = defineComponent({ setup: () => () => h(STDropdown, { ...props, modelValue: getValue() }) });
    return render(ModalStackComponent, {
        props: { root: new ComponentWithProperties(View) },
        global: { provide: { navigation_bottomSheetSurface: STBottomSheet } },
    });
}

const getMenu = () => page.getByRole('listbox', { name: 'Profiel' });

function renderOptions(props: Record<string, unknown> = {}) {
    const value = ref('main');
    const screen = renderInNavigation({
        'label': 'Profiel',
        options,
        ...props,
        'onUpdate:modelValue': (newValue: string) => {
            value.value = newValue;
        },
    }, () => value.value);
    return { screen, value, trigger: screen.getByRole('button', { name: 'Profiel: Demovereniging' }) };
}

test('options open in a menu with their description, and choosing one closes it', async () => {
    const { screen, value, trigger } = renderOptions();
    expect(trigger.element().getAttribute('aria-expanded')).toBe('false');
    await trigger.click();

    const menu = getMenu();
    await expect.element(menu.getByText('www.demovereniging.be')).toBeVisible();
    await menu.getByText('Webshop').first().click();

    expect(value.value).toBe('webshop');
    await expect.element(menu).not.toBeInTheDocument();
    await expect.element(screen.getByRole('button', { name: 'Profiel: Webshop' })).toHaveFocus();
});

test('options open in a bottom sheet on a phone, without the safe area of the screen above them', async () => {
    document.documentElement.style.setProperty('--st-safe-area-top', '62px');
    onTestFinished(() => {
        document.documentElement.style.removeProperty('--st-safe-area-top');
    });
    const { trigger } = renderOptions();
    await trigger.click();
    await expect.element(getMenu()).toBeVisible();

    const sheet = page.getByRole('dialog').element();
    expect(sheet.closest('.st-bottom-sheet')).not.toBeNull();
    const handle = page.getByTestId('sheet-handle').element().parentElement!.getBoundingClientRect();
    const title = page.getByRole('heading', { name: 'Profiel' }).element().parentElement!.getBoundingClientRect();
    expect(title.top).toBe(handle.bottom);
});

test('options open in a positionable sheet below the dropdown on a wide screen', async () => {
    const { innerWidth, innerHeight } = window;
    await page.viewport(1000, 700);
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    const { value, trigger } = renderOptions();
    await trigger.click();
    await expect.element(getMenu()).toBeVisible();
    expect(document.querySelector('.st-bottom-sheet')).toBeNull();
    const sheet = getMenu().element().closest<HTMLElement>('.positionable-sheet')!;
    const button = trigger.element().getBoundingClientRect();
    expect(parseFloat(sheet.style.getPropertyValue('--sheet-position-left'))).toBeCloseTo(button.left, 0);
    expect(parseFloat(sheet.style.getPropertyValue('--sheet-position-top'))).toBeCloseTo(button.bottom + 6, 0);

    await getMenu().getByText('Webshop').first().click();
    expect(value.value).toBe('webshop');
    await expect.element(getMenu()).not.toBeInTheDocument();
});

test('the menu of an icon-only dropdown ends below the right edge of the dropdown', async () => {
    const { innerWidth, innerHeight } = window;
    await page.viewport(1000, 700);
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    const { trigger } = renderOptions({ iconOnly: true, style: 'position: fixed; left: 600px; width: 60px' });
    await trigger.click();
    await expect.element(getMenu()).toBeVisible();
    const sheet = getMenu().element().closest<HTMLElement>('.positionable-sheet')!;
    expect(parseFloat(sheet.style.getPropertyValue('--sheet-position-left'))).toBeCloseTo(trigger.element().getBoundingClientRect().right - 320, 0);
});

test('options can be chosen with the keyboard, and Escape keeps the value', async () => {
    const { value, trigger } = renderOptions();
    (trigger.element() as HTMLElement).focus();
    await userEvent.keyboard('{Enter}');
    const menu = getMenu();
    await expect.element(menu).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect.element(menu).not.toBeInTheDocument();
    expect(value.value).toBe('main');

    await userEvent.keyboard('{Enter}');
    await expect.element(menu).toBeVisible();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    await expect.poll(() => value.value).toBe('webshop');
});

test('the field only loses the focus when the user leaves it, not when the menu opens', async () => {
    const onFocus = vi.fn();
    const onBlur = vi.fn();
    const { trigger } = renderOptions({ onFocus, onBlur });
    await trigger.click();
    const menu = getMenu();
    await expect.element(menu).toBeVisible();
    await menu.getByText('www.demovereniging.be').click();
    await expect.element(menu).not.toBeInTheDocument();
    expect(onFocus).toHaveBeenCalled();
    expect(onBlur).not.toHaveBeenCalled();

    (trigger.element() as HTMLElement).blur();
    expect(onBlur).toHaveBeenCalledOnce();
});

test('the field loses the focus once when the user moves to another field while the menu is open', async () => {
    const onBlur = vi.fn();
    const { trigger } = renderOptions({ onBlur });
    const other = document.createElement('input');
    document.body.append(other);
    onTestFinished(() => other.remove());
    await trigger.click();
    await expect.element(getMenu()).toBeVisible();

    other.focus();
    expect(onBlur).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');
    await expect.element(getMenu()).not.toBeInTheDocument();
    await expect.poll(() => onBlur.mock.calls.length).toBe(1);
    expect(document.activeElement).toBe(other);
});

test('shows options and a value that change while the menu is open', async () => {
    const live = reactive([...options]);
    const { value, trigger } = renderOptions({ options: live });
    await trigger.click();
    await expect.element(getMenu().getByRole('option')).toHaveLength(2);

    live.push({ value: 'old', label: 'Oude website', description: 'oud.demovereniging.be', icon: 'clock' });
    value.value = 'old';
    await expect.element(getMenu().getByRole('option', { name: 'Oude website' })).toHaveAttribute('aria-checked', 'true');
    await expect.element(getMenu().getByRole('option').first()).toHaveAttribute('aria-checked', 'false');
});

test.each([
    ['combobox', {}],
    ['combobox', { variant: 'pill' as const }],
    ['button', { options }],
])('the visible label of an input box belongs to the %s with %o', (role, props) => {
    const screen = render(() => h(STInputBox, { label: 'Profiel' }, {
        default: ({ id }: { id: string }) => h(STDropdown, { ...props, id, label: 'Profiel', modelValue: 'main' }, () => h('option', { value: 'main' }, 'Demovereniging')),
    }));
    const title = screen.container.querySelector('label')!;
    expect(title.control).toBe(screen.getByRole(role).element());
});

test('a disabled dropdown with options does not open', () => {
    const { trigger } = renderOptions({ disabled: true });
    (trigger.element() as HTMLButtonElement).click();
    expect(getMenu().query()).toBeNull();
});

test('shows the placeholder until one of the options is chosen', async () => {
    const { screen, value } = renderOptions({ placeholder: 'Kies een profiel' });
    expect(screen.container.textContent).not.toContain('Kies een profiel');

    value.value = 'unknown';
    const trigger = screen.getByRole('button', { name: 'Profiel: Kies een profiel' });
    await expect.element(trigger).toHaveTextContent('Kies een profiel');
});

function pillText(select: HTMLSelectElement) {
    return (select.parentElement!.querySelector('.pill-text') as HTMLElement).textContent;
}

test('pill shows the option the parent chose after a change', async () => {
    const { screen, value } = renderDropdown({ variant: 'pill', label: 'Voor wie optioneel?' });
    const element = screen.getByRole('combobox', { name: 'Voor wie optioneel?' }).element() as HTMLSelectElement;
    await expect.poll(() => pillText(element)).toBe('Voor iedereen');
    element.value = 'some';
    element.dispatchEvent(new Event('change'));
    expect(value.value).toBe('some');
    await expect.poll(() => pillText(element)).toBe('Voor sommige leden');
});

test('pill follows a model that changes outside the dropdown', async () => {
    const { screen, value } = renderDropdown({ variant: 'pill', label: 'Voor wie optioneel?' });
    const element = screen.getByRole('combobox').element() as HTMLSelectElement;
    value.value = 'some';
    await expect.poll(() => pillText(element)).toBe('Voor sommige leden');
    expect(element.value).toBe('some');
});

test('pill keeps the old option when the parent does not accept the change', async () => {
    // The parent listens, but keeps the model on everyone (for example when loading the new choice failed)
    const screen = render(() => h(STDropdown, { 'variant': 'pill', 'label': 'Voor wie optioneel?', 'modelValue': 'everyone', 'onUpdate:modelValue': () => {} }, () => [
        h('option', { value: 'everyone' }, 'Voor iedereen'),
        h('option', { value: 'some' }, 'Voor sommige leden'),
    ]));
    const element = screen.getByRole('combobox').element() as HTMLSelectElement;
    element.value = 'some';
    element.dispatchEvent(new Event('change'));
    await expect.poll(() => element.value).toBe('everyone');
    expect(pillText(element)).toBe('Voor iedereen');
});

test.each([['small', 24], ['medium', 28], ['large', 40]] as const)('renders a %s pill of %i px high, as wide as its text, with a select font of at least 16 px on a phone', async (size, height) => {
    await import('@stamhoofd/scss/components/inputs.scss');
    expect(window.innerWidth).toBeLessThanOrEqual(600);
    const screen = render(() => h('div', { 'style': 'display: flex; width: 300px', 'data-testid': 'row' }, [
        h(STDropdown, { variant: 'pill', size, label: 'En of of' }, () => [h('option', 'en'), h('option', 'of')]),
    ]));
    const select = screen.getByRole('combobox').element();
    const pill = select.parentElement!.getBoundingClientRect();
    expect(pill.height).toBe(height);
    expect(pill.width).toBeLessThan(screen.getByTestId('row').element().getBoundingClientRect().width / 2);
    expect(parseFloat(getComputedStyle(select).fontSize)).toBeGreaterThanOrEqual(16);
    // The select covers the pill, so a click or tap anywhere on the pill opens it
    expect(select.getBoundingClientRect().width).toBe(pill.width);
});

test('shows the image of an option in the menu and in the closed dropdown, and the icon of an option without one', async () => {
    const image = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    const { trigger } = renderOptions({ options: [{ ...options[0], image }, options[1]] });
    expect(trigger.element().querySelector('img')?.src).toBe(image);
    expect(trigger.element().querySelector('.icon')).toBeNull();

    await trigger.click();
    const items = getMenu().getByRole('option');
    await expect.element(items.first()).toBeVisible();
    const [withImage, withIcon] = items.elements();
    expect(withImage.querySelector('img')?.src).toBe(image);
    expect(withIcon.querySelector('img')).toBeNull();
    expect(withIcon.querySelector('.icon.clock')).not.toBeNull();
    expect(withIcon.querySelector('.label')!.getBoundingClientRect().left).toBe(withImage.querySelector('.label')!.getBoundingClientRect().left);
});

test('the detail of an option shows in the closed dropdown and in the menu, and is part of the accessible name', async () => {
    const { screen, value } = renderOptions({ options: [{ ...options[0], detail: 'Hoofdprofiel' }, options[1]] });
    const trigger = screen.getByRole('button', { name: 'Profiel: Demovereniging, Hoofdprofiel' });
    await expect.element(trigger.getByText('Hoofdprofiel')).toBeVisible();

    await trigger.click();
    await expect.element(getMenu().getByText('www.demovereniging.be')).toBeVisible();
    await expect.element(getMenu().getByText('Hoofdprofiel')).toBeVisible();

    value.value = 'webshop';
    await expect.element(screen.getByRole('button', { name: 'Profiel: Webshop', exact: true })).toBeInTheDocument();
    expect(screen.container.querySelector('.trigger-detail')).toBeNull();
});

test('options with a section are grouped below its title, and the keyboard follows the order on the screen', async () => {
    const { value, trigger } = renderOptions({ options: [
        { value: 'main', label: 'Demovereniging', section: 'Actief' },
        { value: 'old', label: 'Oude website', section: 'Geblokkeerd' },
        { value: 'webshop', label: 'Webshop', section: 'Actief' },
    ] });
    await trigger.click();
    await expect.element(getMenu().getByRole('group', { name: 'Actief' }).getByRole('option')).toHaveLength(2);
    await expect.element(getMenu().getByRole('group', { name: 'Geblokkeerd' }).getByRole('option')).toHaveLength(1);
    await userEvent.keyboard('{ArrowDown}{Enter}');
    await expect.poll(() => value.value).toBe('webshop');
});

test('the label is cut off before the detail', async () => {
    await import('@stamhoofd/scss/components/inputs.scss');
    const { screen } = renderOptions({ options: [{ ...options[0], label: 'Een label dat nooit in het veld past', detail: '8-10 jaar' }], style: 'display: block; width: 220px' });
    const trigger = screen.getByRole('button', { name: 'Profiel: Een label dat nooit in het veld past, 8-10 jaar' });
    const isCutOff = (selector: string) => {
        const element = trigger.element().querySelector<HTMLElement>(selector)!;
        return element.scrollWidth > element.clientWidth;
    };
    await expect.poll(() => isCutOff('.trigger-label')).toBe(true);
    expect(isCutOff('.trigger-detail')).toBe(false);
    expect(trigger.element().getBoundingClientRect().height).toBe(38);
});

const optionsWithDetails = [options[0], options[1], { value: 'old', label: 'Oude website' }];

test('descriptionInDetails hides the description in the menu, and only options with one have an info button', async () => {
    const { value, trigger } = renderOptions({ descriptionInDetails: true, options: optionsWithDetails });
    await trigger.click();
    const items = getMenu().getByRole('option');
    await expect.element(items).toHaveLength(3);
    expect(getMenu().getByText('webshop.demovereniging.be').query()).toBeNull();
    expect(items.nth(1).element().getAttribute('aria-description')).toBe('webshop.demovereniging.be');
    expect(items.nth(1).element().querySelector('button')).not.toBeNull();
    expect(items.nth(2).element().querySelector('button')).toBeNull();

    // The item itself still chooses the option
    await getMenu().getByText('Webshop').click();
    expect(value.value).toBe('webshop');
    await expect.element(getMenu()).not.toBeInTheDocument();
});

test('the info button opens the details without choosing the option, and the button in the details chooses it', async () => {
    const { value, trigger } = renderOptions({ descriptionInDetails: true, options: optionsWithDetails });
    await trigger.click();
    await expect.element(getMenu().getByRole('option')).toHaveLength(3);
    (getMenu().getByRole('option').nth(1).element().querySelector('button') as HTMLButtonElement).click();

    await expect.element(page.getByText('webshop.demovereniging.be')).toBeVisible();
    expect(value.value).toBe('main');
    await page.getByRole('button', { name: 'Toepassen' }).click();
    await expect.poll(() => value.value).toBe('webshop');
    await expect.element(page.getByText('webshop.demovereniging.be')).not.toBeInTheDocument();
    await expect.element(page.getByRole('button', { name: 'Profiel: Webshop' })).toHaveAttribute('aria-expanded', 'false');
});

test('the details show the detail next to the label, without a separator', async () => {
    const { trigger } = renderOptions({ descriptionInDetails: true, options: [options[0], { ...options[1], detail: '8-10 jaar' }] });
    await trigger.click();
    await expect.element(getMenu().getByRole('option').nth(1)).toHaveTextContent(/^Webshop 8-10 jaar$/);
    await userEvent.keyboard('{ArrowDown}{ArrowRight}');
    const label = page.getByRole('group', { name: 'Webshop' }).getByText('Webshop', { exact: false }).first();
    await expect.element(label).toHaveTextContent(/^Webshop 8-10 jaar$/);
});

test('arrow right opens the details, arrow left goes back to the same option, and Enter in the details chooses it', async () => {
    const { value, trigger } = renderOptions({ descriptionInDetails: true, options: optionsWithDetails });
    await trigger.click();
    await expect.element(getMenu().getByRole('option')).toHaveLength(3);
    await userEvent.keyboard('{ArrowDown}{ArrowRight}');
    const details = page.getByRole('group', { name: 'Webshop' });
    await expect.element(details).toHaveFocus();

    await userEvent.keyboard('{ArrowLeft}');
    await expect.element(getMenu().getByRole('option', { name: 'Webshop' })).toHaveAttribute('aria-selected', 'true');
    await expect.element(details).not.toBeInTheDocument();
    expect(value.value).toBe('main');

    await userEvent.keyboard('{ArrowRight}');
    await expect.element(details).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => value.value).toBe('webshop');
    await expect.element(details).not.toBeInTheDocument();
});

test('an icon-only dropdown shows its text in the menu and keeps it as its accessible name', async () => {
    const { screen, trigger } = renderOptions({ iconOnly: true, options: [{ ...options[0], icon: 'success' }, options[1]] });
    await expect.element(trigger).toHaveTextContent('');
    expect(trigger.element().querySelector('.icon')).not.toBeNull();
    await trigger.click();
    await expect.element(screen.getByRole('option').first()).toHaveTextContent('Demovereniging');
});

test('a searchable dropdown filters its options, and Escape first clears the search', async () => {
    const { screen } = renderOptions({ searchable: true, options: [{ value: 'main', label: 'België' }, { value: 'webshop', label: 'Nederland' }] });
    await screen.getByRole('button', { name: 'Profiel: België' }).click();
    const menu = getMenu();
    const search = page.getByTestId('menu-search');
    await expect.element(menu.getByRole('option')).toHaveLength(2);

    await search.fill('belgie');
    await expect.element(menu.getByRole('option')).toHaveLength(1);
    await expect.element(menu.getByText('België')).toBeVisible();
    await search.fill('Demoland');
    await expect.element(menu.getByRole('option')).toHaveLength(0);

    await userEvent.keyboard('{Escape}');
    await expect.element(menu.getByRole('option')).toHaveLength(2);
    await userEvent.keyboard('{Escape}');
    await expect.element(menu).not.toBeInTheDocument();
});

test('a browser can fill in a dropdown with options', async () => {
    const { screen, value } = renderDropdown({ label: 'Land', autocomplete: 'country', options: [{ value: 'everyone', label: 'België' }, { value: 'some', label: 'Frankrijk' }] });
    const select = screen.container.querySelector<HTMLSelectElement>('select[autocomplete="country"]')!;
    expect(select.value).toBe('everyone');
    // Browsers skip fields that are not displayed
    expect(select.checkVisibility({ visibilityProperty: true })).toBe(true);

    select.value = 'some';
    select.dispatchEvent(new Event('change'));
    expect(value.value).toBe('some');
    await expect.element(screen.getByRole('button', { name: 'Land: Frankrijk' })).toBeVisible();
    expect(screen.getByRole('combobox').query()).toBeNull();
});
