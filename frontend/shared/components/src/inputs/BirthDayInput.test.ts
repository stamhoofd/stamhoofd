import { afterEach, describe, expect, test } from 'vitest';
import { cleanup, render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import { Validator } from '../errors/Validator';
import BirthDayInput from './BirthDayInput.vue';

describe('BirthDayInput', () => {
    afterEach(() => {
        cleanup();
    });

    function renderBirthDayInput(modelValue: Date | null, required = true, options: { validator?: Validator; updateModel?: boolean } = {}) {
        const updates: (Date | null)[] = [];

        const screen = render(BirthDayInput, {
            props: {
                'title': 'Geboortedatum',
                'validator': options.validator ?? null,
                'modelValue': modelValue,
                'required': required,
                'onUpdate:modelValue': (value: Date | null) => {
                    updates.push(value);
                    if (options.updateModel !== false) {
                        void screen.rerender({ modelValue: value });
                    }
                },
            },
            global: {
                mocks: {
                    $t: (key: string) => key,
                },
            },
        });

        const getSelect = (testId: string) => screen.container.querySelector<HTMLSelectElement>(`[data-testid="${testId}"]`)!;

        const select = async (testId: string, index: number) => {
            const element = getSelect(testId);
            await userEvent.selectOptions(element, element.options[index]);
        };

        return {
            updates,
            setModelValue: (value: Date | null) => screen.rerender({ modelValue: value }),
            selectDay: (day: number) => select('day-select', day),
            selectMonth: (month: number) => select('month-select', month),
            selectYear: async (year: number) => {
                const element = getSelect('year-select');
                const option = Array.from(element.options).find(o => o.textContent?.trim() === year.toString())!;
                await userEvent.selectOptions(element, option);
            },
            selected: () => ['day-select', 'month-select', 'year-select'].map(testId => getSelect(testId).selectedOptions[0].textContent?.trim()),
            lastDate: () => {
                const date = updates[updates.length - 1];
                return date ? [date.getDate(), date.getMonth() + 1, date.getFullYear()] : null;
            },
        };
    }

    test('Mounting with a valid date does not change the model', async () => {
        const input = renderBirthDayInput(new Date(2023, 0, 30, 12));

        await expect.poll(() => input.selected()).toEqual(['30', 'januari', '2023']);
        expect(input.updates).toEqual([]);
    });

    test('Changing the month keeps the month and moves to its last day in a non-leap year', async () => {
        const input = renderBirthDayInput(new Date(2023, 0, 30, 12));

        await input.selectMonth(2);

        await expect.poll(() => input.selected()).toEqual(['28', 'februari', '2023']);
        expect(input.lastDate()).toEqual([28, 2, 2023]);
    });

    test('Changing the month keeps the month and moves to its last day in a leap year', async () => {
        const input = renderBirthDayInput(new Date(2024, 0, 30, 12));

        await input.selectMonth(2);

        await expect.poll(() => input.selected()).toEqual(['29', 'februari', '2024']);
        expect(input.lastDate()).toEqual([29, 2, 2024]);
    });

    test('Changing to a month with 30 days moves day 31 to day 30', async () => {
        const input = renderBirthDayInput(new Date(2023, 2, 31, 12));

        await input.selectMonth(4);

        await expect.poll(() => input.selected()).toEqual(['30', 'april', '2023']);
        expect(input.lastDate()).toEqual([30, 4, 2023]);
    });

    test('Changing the year of 29 February to a non-leap year moves to 28 February', async () => {
        const input = renderBirthDayInput(new Date(2024, 1, 29, 12));

        await input.selectYear(2023);

        await expect.poll(() => input.selected()).toEqual(['28', 'februari', '2023']);
        expect(input.lastDate()).toEqual([28, 2, 2023]);
    });

    test('Selecting a day that does not exist in the month keeps the month', async () => {
        const input = renderBirthDayInput(new Date(2023, 1, 10, 12));

        await input.selectDay(31);

        await expect.poll(() => input.selected()).toEqual(['28', 'februari', '2023']);
        expect(input.lastDate()).toEqual([28, 2, 2023]);
    });

    test('Changing the month first and the day afterwards saves the chosen month', async () => {
        const input = renderBirthDayInput(new Date(2023, 0, 30, 12));

        await input.selectMonth(2);
        await input.selectDay(28);

        await expect.poll(() => input.selected()).toEqual(['28', 'februari', '2023']);
        expect(input.lastDate()).toEqual([28, 2, 2023]);
    });

    test('A partial selection clears the model', async () => {
        const input = renderBirthDayInput(new Date(2023, 0, 30, 12), false);

        await input.selectMonth(0);

        await expect.poll(() => input.updates).toEqual([null]);
    });

    test('Picking the year last on an empty input moves to the last day of the month', async () => {
        const input = renderBirthDayInput(null);

        await input.selectDay(31);
        await input.selectMonth(2);
        expect(input.selected()).toEqual(['31', 'februari', '%17g']);
        expect(input.updates).toEqual([]);

        await input.selectYear(2023);

        await expect.poll(() => input.selected()).toEqual(['28', 'februari', '2023']);
        expect(input.lastDate()).toEqual([28, 2, 2023]);
    });

    test('The chosen day returns when a longer month is chosen afterwards', async () => {
        const input = renderBirthDayInput(new Date(2023, 0, 31, 12));

        await input.selectMonth(2);
        await expect.poll(() => input.selected()).toEqual(['28', 'februari', '2023']);

        await input.selectMonth(3);
        await expect.poll(() => input.selected()).toEqual(['31', 'maart', '2023']);
        expect(input.lastDate()).toEqual([31, 3, 2023]);
    });

    test('A day that was chosen first returns when a longer month is chosen afterwards', async () => {
        const input = renderBirthDayInput(new Date(2023, 1, 10, 12));

        await input.selectDay(31);
        await expect.poll(() => input.selected()).toEqual(['28', 'februari', '2023']);

        await input.selectMonth(3);
        await expect.poll(() => input.selected()).toEqual(['31', 'maart', '2023']);
        expect(input.lastDate()).toEqual([31, 3, 2023]);
    });

    test('Stepping through a non-leap year keeps 29 February', async () => {
        const input = renderBirthDayInput(new Date(2024, 1, 29, 12));

        await input.selectYear(2023);
        await expect.poll(() => input.selected()).toEqual(['28', 'februari', '2023']);

        await input.selectYear(2020);
        await expect.poll(() => input.selected()).toEqual(['29', 'februari', '2020']);
    });

    test('Picking a day in a shorter month replaces the remembered day', async () => {
        const input = renderBirthDayInput(new Date(2023, 0, 31, 12));

        await input.selectMonth(2);
        await input.selectDay(15);
        await input.selectMonth(3);

        await expect.poll(() => input.selected()).toEqual(['15', 'maart', '2023']);
        expect(input.lastDate()).toEqual([15, 3, 2023]);
    });

    test('Picking the remembered day again in a shorter month still shows the last day', async () => {
        const input = renderBirthDayInput(new Date(2023, 0, 31, 12));

        await input.selectMonth(2);
        await input.selectDay(31);

        await expect.poll(() => input.selected()).toEqual(['28', 'februari', '2023']);
        expect(input.lastDate()).toEqual([28, 2, 2023]);
    });

    test('A new value from outside replaces the remembered day', async () => {
        const input = renderBirthDayInput(new Date(2023, 0, 31, 12));

        await input.selectMonth(2);
        await input.setModelValue(new Date(2023, 1, 20, 12));
        await input.selectMonth(3);

        await expect.poll(() => input.selected()).toEqual(['20', 'maart', '2023']);
        expect(input.lastDate()).toEqual([20, 3, 2023]);
    });

    test('Validating a model that was not updated shows and saves the last day of the month', async () => {
        const validator = new Validator();
        const input = renderBirthDayInput(null, true, { validator, updateModel: false });

        await input.selectDay(31);
        await input.selectMonth(2);
        await input.selectYear(2023);

        expect(await validator.validate()).toBe(true);
        expect(input.selected()).toEqual(['28', 'februari', '2023']);
        expect(input.lastDate()).toEqual([28, 2, 2023]);
    });
});
