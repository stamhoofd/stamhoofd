import '@stamhoofd/scss/components/inputs.scss';
import { beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import { h, nextTick, ref } from 'vue';
import { setTestDevice } from '../../tests/environment.ts';
import type { CalendarDate } from './DateInput.ts';
import STDateInput from './STDateInput.vue';

beforeEach(() => {
    // The test viewport is as narrow as a phone
    setTestDevice({ platform: 'web', phone: false, width: 1280, height: 800 });
});

function renderDateInput(props: Record<string, unknown> = {}, initial: CalendarDate | null = null) {
    const value = ref<CalendarDate | null>(initial);
    const onKeydown = vi.fn((event: KeyboardEvent) => ({ key: event.key, value: value.value, focused: document.activeElement }));
    const screen = render(() => h('div', { onKeydown }, [
        h(STDateInput, {
            'label': 'Geboortedatum',
            ...props,
            'modelValue': value.value,
            'onUpdate:modelValue': (newValue: CalendarDate | null) => {
                value.value = newValue;
            },
        }),
    ]));
    const inputs = [...screen.container.querySelectorAll('input')];
    // An empty field shows its placeholder over the inputs, so a click goes to the field
    const field = screen.container.querySelector('[role=group]')!;
    return { screen, value, onKeydown, field, day: inputs[0], month: inputs[1], year: inputs[2] };
}

/** Lets the focus listeners on the document run. */
async function settle() {
    await nextTick();
    await new Promise(resolve => setTimeout(resolve, 60));
}

test('shows the day, month and year of the model', async () => {
    const { day, month, year, value } = renderDateInput({}, { year: 2024, month: 6, day: 15 });
    expect(day).toHaveValue('15');
    expect(month).toHaveValue('6');
    expect(year).toHaveValue('2024');

    value.value = { year: 2023, month: 3, day: 20 };
    await nextTick();
    expect(day).toHaveValue('20');
    expect(month).toHaveValue('3');
    expect(year).toHaveValue('2023');
});

test('keeps the markup and classes of DateSelection', () => {
    const { screen } = renderDateInput({}, { year: 2024, month: 6, day: 15 });
    const root = screen.container.querySelector('.date-selection-container')!;
    expect(root.classList.contains('input-icon-container')).toBe(true);
    expect(root.querySelector('.input.selectable')).not.toBeNull();
    expect(root.querySelector('[role=group]')?.getAttribute('aria-label')).toBe('Geboortedatum');
    // The long month name shows while the field has no focus
    expect(root.textContent).toContain('juni');
});

test('shows the placeholder without a date', async () => {
    const { screen } = renderDateInput({ placeholder: 'Geen datum' });
    await expect.element(screen.getByText('Geen datum')).toBeVisible();
});

test('moves to the next part while typing and saves the date when it leaves the field', async () => {
    const { field, day, month, year, value } = renderDateInput();
    await userEvent.click(field);
    await userEvent.keyboard('2032023');

    expect(day).toHaveValue('20');
    expect(month).toHaveValue('3');
    expect(year).toHaveValue('2023');
    await settle();

    expect(value.value).toEqual({ year: 2023, month: 3, day: 20 });
    expect(document.activeElement).not.toBe(year);
});

test('limits the day to the last day of the month', async () => {
    const { field, value } = renderDateInput();
    await userEvent.click(field);
    await userEvent.keyboard('31022024');
    await settle();

    expect(value.value).toEqual({ year: 2024, month: 2, day: 29 });
});

test('limits the date to min and max', async () => {
    const { field, day, value } = renderDateInput({ min: { year: 2024, month: 8, day: 1 }, max: { year: 2024, month: 8, day: 5 } });
    await userEvent.click(field);
    await userEvent.keyboard('10082024');
    await settle();
    expect(value.value).toEqual({ year: 2024, month: 8, day: 5 });

    await userEvent.click(day);
    await userEvent.keyboard('01012020');
    await settle();
    expect(value.value).toEqual({ year: 2024, month: 8, day: 1 });
});

test('a stored date outside min and max stays unchanged while the field has no focus', async () => {
    const { value } = renderDateInput({ min: { year: 2024, month: 8, day: 1 }, max: { year: 2024, month: 8, day: 5 } }, { year: 2026, month: 12, day: 21 });

    const outside = document.createElement('button');
    document.body.append(outside);
    await userEvent.click(outside);
    await settle();
    outside.remove();

    expect(value.value).toEqual({ year: 2026, month: 12, day: 21 });
});

test('a stored date outside min and max stays unchanged when the field gets and loses the focus without typing', async () => {
    const { day, value } = renderDateInput({ min: { year: 2024, month: 8, day: 1 }, max: { year: 2024, month: 8, day: 5 } }, { year: 2026, month: 12, day: 21 });

    await userEvent.click(day);
    await settle();
    await userEvent.click(document.body);
    await settle();

    expect(value.value).toEqual({ year: 2026, month: 12, day: 21 });
});

test('arrow up and down change the focused part', async () => {
    const { year } = renderDateInput({ max: { year: 2025, month: 1, day: 1 } }, { year: 2024, month: 6, day: 15 });
    await userEvent.click(year);
    await userEvent.keyboard('[ArrowUp]');
    expect(year).toHaveValue('2025');
    await userEvent.keyboard('[ArrowUp]');
    expect(year).toHaveValue('2025');
    await userEvent.keyboard('[ArrowDown]');
    expect(year).toHaveValue('2024');
});

test('a parent that handles an arrow key first keeps the part unchanged', async () => {
    const value = ref<CalendarDate | null>({ year: 2024, month: 6, day: 15 });
    const screen = render(() => h('div', { onKeydown: (event: KeyboardEvent) => event.preventDefault() }, [
        h(STDateInput, { modelValue: value.value }),
    ]));
    const year = screen.container.querySelectorAll('input')[2];
    await userEvent.click(year);
    await userEvent.keyboard('[ArrowDown]');
    expect(year).toHaveValue('2024');
});

test('emits focus and blur for the whole field', async () => {
    const onFocus = vi.fn();
    const onBlur = vi.fn();
    const { field, month } = renderDateInput({ onFocus, onBlur });

    await userEvent.click(field);
    await settle();
    expect(onFocus).toHaveBeenCalledOnce();

    await userEvent.click(month);
    await settle();
    expect(onFocus).toHaveBeenCalledOnce();
    expect(onBlur).not.toHaveBeenCalled();

    await userEvent.click(document.body);
    await settle();
    expect(onBlur).toHaveBeenCalledOnce();
});

test('focus in an element that the parent owns counts as focus in the field', async () => {
    const onBlur = vi.fn();
    const outside = document.createElement('button');
    document.body.append(outside);
    const { field } = renderDateInput({ onBlur, ownsFocus: (element: Element) => element === outside });

    await userEvent.click(field);
    outside.focus();
    await settle();
    expect(onBlur).not.toHaveBeenCalled();
    outside.remove();
});

test('keepFocus keeps the focus in the year and saves the date right away', async () => {
    const { field, year, value } = renderDateInput({ keepFocus: true });
    await userEvent.click(field);
    await userEvent.keyboard('2032023');

    expect(value.value).toEqual({ year: 2023, month: 3, day: 20 });
    await settle();
    expect(document.activeElement).toBe(year);
});

test('keepFocus selects the year after a complete date, so another digit replaces it', async () => {
    const { field, year, value } = renderDateInput({ keepFocus: true });
    await userEvent.click(field);
    await userEvent.keyboard('200320231');

    expect(value.value).toEqual({ year: 2023, month: 3, day: 20 });
    expect(year).toHaveValue('1');
});

test('without keepFocus, Enter leaves the model until the field loses the focus', async () => {
    const { day, value } = renderDateInput({}, { year: 2024, month: 6, day: 15 });
    await userEvent.click(day);
    await userEvent.keyboard('1{Enter}');

    expect(value.value).toEqual({ year: 2024, month: 6, day: 15 });
});

test('Enter reaches the parent with the typed date', async () => {
    const { day, year, value, onKeydown } = renderDateInput({ keepFocus: true }, { year: 2024, month: 6, day: 15 });
    await userEvent.click(day);
    await userEvent.keyboard('1');
    await userEvent.click(year);
    await userEvent.keyboard('{Enter}');

    expect(onKeydown).toHaveLastReturnedWith({ key: 'Enter', value: { year: 2024, month: 6, day: 1 }, focused: year });
    expect(value.value).toEqual({ year: 2024, month: 6, day: 1 });
});

test('keepFocus: Enter in an erased field clears the date', async () => {
    const { year, value, onKeydown } = renderDateInput({ keepFocus: true }, { year: 2024, month: 6, day: 15 });
    await userEvent.click(year);
    await userEvent.keyboard('{Backspace}{Backspace}{Backspace}{Backspace}{Backspace}');
    await userEvent.keyboard('{Enter}');

    expect(value.value).toBeNull();
    expect(onKeydown).toHaveLastReturnedWith(expect.objectContaining({ key: 'Enter', value: null }));
});

test('keepFocus: Enter with an incomplete date is prevented and keeps the date', async () => {
    const value = ref<CalendarDate | null>({ year: 2024, month: 6, day: 15 });
    let prevented: boolean | null = null;
    const screen = render(() => h('div', { onKeydown: (event: KeyboardEvent) => {
        prevented = event.defaultPrevented;
    } }, [
        h(STDateInput, { 'modelValue': value.value, 'keepFocus': true, 'onUpdate:modelValue': (newValue: CalendarDate | null) => {
            value.value = newValue;
        } }),
    ]));
    const day = screen.container.querySelector('input')!;
    await userEvent.click(day);
    await userEvent.keyboard('{Backspace}{Enter}');

    expect(prevented).toBe(true);
    expect(value.value).toEqual({ year: 2024, month: 6, day: 15 });
});

test('invalid shows the error border', async () => {
    const { screen, day } = renderDateInput({ invalid: true });
    expect(screen.container.querySelector('.input.error')).not.toBeNull();
    expect(day.getAttribute('aria-invalid')).toBe('true');

    setTestDevice({ platform: 'iOS', phone: true, width: 390, height: 844 });
    const phone = renderDateInput({ invalid: true });
    expect(phone.screen.container.querySelector('.input.error')).not.toBeNull();
});

test('on phones the field shows the date as text and emits click', async () => {
    setTestDevice({ platform: 'iOS', phone: true, width: 390, height: 844 });
    const onClick = vi.fn();
    const { screen } = renderDateInput({ onClick }, { year: 2024, month: 6, day: 15 });

    expect(screen.container.querySelector('input')).toBeNull();
    const text = screen.getByTestId('mobile-text');
    await expect.element(text).toHaveTextContent('15 juni 2024');
    await text.click();
    expect(onClick).toHaveBeenCalledOnce();
});
