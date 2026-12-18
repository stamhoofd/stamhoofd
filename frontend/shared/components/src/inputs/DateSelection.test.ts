import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { Formatter } from '@stamhoofd/utility';
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import { defineComponent, h, ref } from 'vue';
import TestAppWithModalStackComponent from '../../tests/helpers/TestAppWithModalStackComponent.vue';
import DateSelection from './DateSelection.vue';

describe('DateSelection', async () => {
    const originalTimezone = Formatter.timezone;
    enableAutoUnmount(afterEach);

    afterEach(() => {
        Formatter.timezone = originalTimezone;
    });

    async function createWrapper(props: Record<string, unknown>) {
        let resolveWrapper!: (w: ReturnType<typeof mount>) => void;
        const getWrapper = new Promise<ReturnType<typeof mount>>(r => (resolveWrapper = r));

        const wrapper = mount(DateSelection, {
            attachTo: document.body,
            props: {
                ...props,
                'onUpdate:modelValue': async (e: Date | null) => {
                    await (await getWrapper).setProps({ modelValue: e });
                },
            },
        });

        resolveWrapper(wrapper);
        return wrapper;
    }

    function getInputs(wrapper: ReturnType<typeof mount>) {
        const all = wrapper.findAll('input');
        return { dayEl: all[0].element, monthEl: all[1].element, yearEl: all[2].element };
    }

    test('model does not update without user input', async () => {
        Formatter.timezone = 'UTC';
        const date = new Date(Date.UTC(2024, 5, 15, 12, 0, 0));

        const wrapper = await createWrapper({ modelValue: date });
        await wrapper.vm.$nextTick();

        expect(wrapper.emitted()).not.toHaveProperty('update:modelValue');
    });

    test('inputs display correct day, month, year from model', async () => {
        Formatter.timezone = 'UTC';
        // June 15, 2024 at noon UTC
        const date = new Date(Date.UTC(2024, 5, 15, 12, 0, 0));

        const wrapper = await createWrapper({ modelValue: date });

        const { dayEl, monthEl, yearEl } = getInputs(wrapper);
        expect(dayEl).toHaveValue('15');
        expect(monthEl).toHaveValue('6');
        expect(yearEl).toHaveValue('2024');
    });

    test('inputs update when model changes from parent', async () => {
        Formatter.timezone = 'UTC';
        const date1 = new Date(Date.UTC(2024, 5, 15, 12, 0, 0)); // June 15, 2024
        const date2 = new Date(Date.UTC(2023, 2, 20, 12, 0, 0)); // March 20, 2023

        const wrapper = await createWrapper({ modelValue: date1 });

        await wrapper.setProps({ modelValue: date2 });
        await wrapper.vm.$nextTick();

        const { dayEl, monthEl, yearEl } = getInputs(wrapper);
        expect(dayEl).toHaveValue('20');
        expect(monthEl).toHaveValue('3');
        expect(yearEl).toHaveValue('2023');
    });

    test('model updates when user types a complete date', async () => {
        Formatter.timezone = 'UTC';
        const initial = new Date(Date.UTC(2024, 5, 15, 12, 0, 0));

        const wrapper = await createWrapper({
            modelValue: initial,
            min: new Date(Date.UTC(2000, 0, 1, 12, 0, 0)),
            max: new Date(Date.UTC(2030, 6, 1, 12, 0, 0)),
        });

        const { dayEl } = getInputs(wrapper);

        // Click day input, clear it and type a new date.
        // Auto-advance: "20" fills day (length 2), "3" fills month ("30" > 12), "2023" fills year (length 4).
        await userEvent.click(dayEl);
        await userEvent.clear(dayEl);
        await userEvent.keyboard('2032023');

        await userEvent.click(document.body);
        await wrapper.vm.$nextTick();

        const emitted = wrapper.props('modelValue') as Date;
        expect(Formatter.year(emitted)).toBe(2023);
        expect(Formatter.monthNumber(emitted)).toBe(3);
        expect(Formatter.day(emitted)).toBe('20');
    });

    async function renderInModalStack(props: Record<string, unknown>) {
        const modelValue = ref<Date | null>(new Date(Date.UTC(2024, 7, 3, 12, 0)));
        const onUpdate = vi.fn((value: Date | null) => {
            modelValue.value = value;
        });
        const screen = await render(TestAppWithModalStackComponent, {
            props: {
                root: new ComponentWithProperties(DateSelection, {
                    modelValue,
                    ...props,
                    'onUpdate:modelValue': onUpdate,
                }),
            },
            global: {
                config: {
                    globalProperties: {
                        $t,
                        STAMHOOFD,
                    } as any,
                },
            },
        });
        return { screen, modelValue, onUpdate };
    }

    test('calendar click opens the calendar on a click, not on focus', async () => {
        Formatter.timezone = 'UTC';
        const { screen } = await renderInModalStack({ calendar: 'click' });

        const day = screen.locator.getByRole('textbox').first();
        (day.element() as HTMLInputElement).focus();
        await new Promise(resolve => setTimeout(resolve, 100));
        expect(document.querySelector('.date-selection-view')).toBeNull();

        await day.click();
        await expect.element(screen.locator.getByRole('complementary')).toBeVisible();
    });

    test('keepFocus saves a typed date right away and returns the focus after picking a day', async () => {
        Formatter.timezone = 'UTC';
        const { screen, modelValue } = await renderInModalStack({ calendar: 'click', keepFocus: true });

        const [day, , year] = screen.locator.getByRole('textbox').all();
        await day.click();
        await userEvent.keyboard('20032023');
        expect(modelValue.value).toEqual(new Date(Date.UTC(2023, 2, 20, 12, 0)));
        expect(document.activeElement).toBe(year.element());

        await screen.locator.getByRole('complementary').getByRole('button', { name: '14', exact: true }).click();
        expect(modelValue.value).toEqual(new Date(Date.UTC(2023, 2, 14, 12, 0)));
        await expect.poll(() => document.activeElement).toBe(day.element());
    });

    test('closes the calendar when the field disappears', async () => {
        Formatter.timezone = 'UTC';
        const show = ref(true);
        const Parent = defineComponent({
            setup: () => () => show.value ? h(DateSelection, { modelValue: new Date(Date.UTC(2024, 7, 3, 12, 0)), calendar: 'click' }) : null,
        });
        const screen = await render(TestAppWithModalStackComponent, {
            props: { root: new ComponentWithProperties(Parent, {}) },
            global: { config: { globalProperties: { $t, STAMHOOFD } as any } },
        });

        await screen.locator.getByRole('textbox').first().click();
        await expect.element(screen.locator.getByRole('complementary')).toBeVisible();

        show.value = false;
        await expect.poll(() => document.querySelector('.date-selection-view')).toBeNull();
    });

    describe('props.time with props.min and props.max', () => {
        // Range: 1 August 2024 14:00 until 5 August 2024 14:00
        const min = new Date(Date.UTC(2024, 7, 1, 14, 0, 0));
        const max = new Date(Date.UTC(2024, 7, 5, 14, 0, 0));
        const startTime = { hours: 0, minutes: 0, seconds: 0 };
        const endTime = { hours: 23, minutes: 59, seconds: 59, millisecond: 999 };

        test.each([
            { day: 1, time: startTime, expected: min },
            { day: 5, time: endTime, expected: max },
            { day: 2, time: endTime, expected: new Date(Date.UTC(2024, 7, 2, 23, 59, 59, 999)) },
            { day: 4, time: null, expected: new Date(Date.UTC(2024, 7, 4, 9, 37)) },
        ])('clicking August $day in the calendar emits $expected', async ({ day, time, expected }) => {
            Formatter.timezone = 'UTC';
            const modelValue = ref<Date | null>(new Date(Date.UTC(2024, 7, 3, 9, 37)));
            const onUpdate = vi.fn((value: Date | null) => {
                modelValue.value = value;
            });
            const { locator } = await render(TestAppWithModalStackComponent, {
                props: {
                    root: new ComponentWithProperties(DateSelection, {
                        modelValue,
                        min,
                        max,
                        time,
                        'onUpdate:modelValue': onUpdate,
                    }),
                },
                global: {
                    config: {
                        globalProperties: {
                            $t,
                            STAMHOOFD,
                        } as any,
                    },
                },
            });

            await locator.getByRole('textbox').first().click();
            await locator.getByRole('complementary').getByRole('button', { name: String(day), exact: true, disabled: false }).click();

            expect(onUpdate).toHaveBeenCalledExactlyOnceWith(expected);
        });

        async function typeDate(time: typeof startTime, text: string) {
            const wrapper = await createWrapper({
                modelValue: new Date(Date.UTC(2024, 7, 3, 12, 0, 0)),
                min,
                max,
                time,
            });

            const { dayEl } = getInputs(wrapper);
            await userEvent.click(dayEl);
            await userEvent.clear(dayEl);
            await userEvent.keyboard(text);

            await userEvent.click(document.body);
            await wrapper.vm.$nextTick();

            return wrapper.props('modelValue') as Date;
        }

        test('selecting the min day as start date uses the min time', async () => {
            Formatter.timezone = 'UTC';
            expect((await typeDate(startTime, '01082024')).toISOString()).toBe('2024-08-01T14:00:00.000Z');
        });

        test('selecting a later day as start date uses the start time', async () => {
            Formatter.timezone = 'UTC';
            expect((await typeDate(startTime, '02082024')).toISOString()).toBe('2024-08-02T00:00:00.000Z');
        });

        test('selecting the min day as end date uses the end time', async () => {
            Formatter.timezone = 'UTC';
            expect((await typeDate(endTime, '01082024')).toISOString()).toBe('2024-08-01T23:59:59.999Z');
        });

        test('selecting the max day as end date uses the max time', async () => {
            Formatter.timezone = 'UTC';
            expect((await typeDate(endTime, '05082024')).toISOString()).toBe('2024-08-05T14:00:00.000Z');
        });

        test('a day after max is clamped to max', async () => {
            Formatter.timezone = 'UTC';
            expect((await typeDate(endTime, '10082024')).toISOString()).toBe('2024-08-05T14:00:00.000Z');
        });
    });

    describe('props.min and props.max year constraints', () => {
        test('year is clamped to props.max year when user types a value beyond max', async () => {
            Formatter.timezone = 'UTC';
            // max year = 2025
            const max = new Date(Date.UTC(2025, 6, 1, 12, 0, 0));

            const wrapper = await createWrapper({
                modelValue: new Date(Date.UTC(2024, 5, 15, 12, 0, 0)),
                max,
            });

            const { yearEl } = getInputs(wrapper);

            await userEvent.click(yearEl);
            await userEvent.clear(yearEl);
            await userEvent.keyboard('2030');

            await userEvent.click(document.body);
            await wrapper.vm.$nextTick();

            const emitted = wrapper.props('modelValue') as Date;
            expect(Formatter.year(emitted)).toBeLessThanOrEqual(2025);
        });

        test('year is clamped to props.min year when user types a value below min', async () => {
            Formatter.timezone = 'UTC';
            // min year = 2020
            const min = new Date(Date.UTC(2020, 0, 1, 12, 0, 0));

            const wrapper = await createWrapper({
                modelValue: new Date(Date.UTC(2024, 5, 15, 12, 0, 0)),
                min,
            });

            const { yearEl } = getInputs(wrapper);

            await userEvent.click(yearEl);
            await userEvent.clear(yearEl);
            await userEvent.keyboard('1990');

            await userEvent.click(document.body);
            await wrapper.vm.$nextTick();

            const emitted = wrapper.props('modelValue') as Date;
            expect(Formatter.year(emitted)).toBeGreaterThanOrEqual(2020);
        });

        describe('ArrowUp / ArrowDown on year input', () => {
            test('ArrowUp increments year and stops at props.max year', async () => {
                Formatter.timezone = 'UTC';
                // model year=2024, max year=2025
                const wrapper = await createWrapper({
                    modelValue: new Date(Date.UTC(2024, 5, 15, 12, 0, 0)),
                    max: new Date(Date.UTC(2025, 6, 1, 12, 0, 0)),
                });

                const { yearEl } = getInputs(wrapper);

                await userEvent.click(yearEl);
                await userEvent.keyboard('[ArrowUp]');
                expect(yearEl).toHaveValue('2025');

                // At max — must not go further
                await userEvent.keyboard('[ArrowUp]');
                expect(yearEl).toHaveValue('2025');
            });

            test('ArrowDown decrements year and stops at props.min year', async () => {
                Formatter.timezone = 'UTC';
                // model year=2024, min year=2023
                const wrapper = await createWrapper({
                    modelValue: new Date(Date.UTC(2024, 5, 15, 12, 0, 0)),
                    min: new Date(Date.UTC(2023, 0, 1, 12, 0, 0)),
                });

                const { yearEl } = getInputs(wrapper);

                await userEvent.click(yearEl);
                await userEvent.keyboard('[ArrowDown]');
                expect(yearEl).toHaveValue('2023');

                // At min — must not go further
                await userEvent.keyboard('[ArrowDown]');
                expect(yearEl).toHaveValue('2023');
            });

            test('ArrowUp respects updated props.max after reactive prop change', async () => {
                Formatter.timezone = 'UTC';
                // Start with max year=2026, model year=2024
                const wrapper = await createWrapper({
                    modelValue: new Date(Date.UTC(2024, 5, 15, 12, 0, 0)),
                    max: new Date(Date.UTC(2026, 6, 1, 12, 0, 0)),
                });

                // Tighten the max to year 2025 after mount
                await wrapper.setProps({ max: new Date(Date.UTC(2025, 6, 1, 12, 0, 0)) });

                const { yearEl } = getInputs(wrapper);

                await userEvent.click(yearEl);
                await userEvent.keyboard('[ArrowUp]');
                expect(yearEl).toHaveValue('2025');

                // Must not exceed the updated max (2025), not the old one (2026)
                await userEvent.keyboard('[ArrowUp]');
                expect(yearEl).toHaveValue('2025');
            });

            test('ArrowDown respects updated props.min after reactive prop change', async () => {
                Formatter.timezone = 'UTC';
                // Start with min year=2022, model year=2024
                const wrapper = await createWrapper({
                    modelValue: new Date(Date.UTC(2024, 5, 15, 12, 0, 0)),
                    min: new Date(Date.UTC(2022, 0, 1, 12, 0, 0)),
                });

                // Raise the min to year 2023 after mount
                await wrapper.setProps({ min: new Date(Date.UTC(2023, 0, 1, 12, 0, 0)) });

                const { yearEl } = getInputs(wrapper);

                await userEvent.click(yearEl);
                await userEvent.keyboard('[ArrowDown]');
                expect(yearEl).toHaveValue('2023');

                // Must not go below the updated min (2023), not the old one (2022)
                await userEvent.keyboard('[ArrowDown]');
                expect(yearEl).toHaveValue('2023');
            });
        });
    });
});
