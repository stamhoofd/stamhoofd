import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { Formatter } from '@stamhoofd/utility';
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';
import { userEvent } from 'vitest/browser';
import { defineComponent, h, nextTick, ref, withModifiers } from 'vue';
import { Validator } from '../errors/Validator';
import TimeInput from './TimeInput.vue';
import TestAppWithModalStackComponent from '../../tests/helpers/TestAppWithModalStackComponent.vue';

// DO NOT COPY THIS PATTERN!
// DO NOT COPY THIS PATTERN!
// We should use vitest-browser-vue instead
// user input / keyboard handling is not realistic in @vue/test-utils
// DO NOT COPY THIS PATTERN!
// DO NOT COPY THIS PATTERN!

describe('TimeInput', async () => {
    const originalTimezone = Formatter.timezone;
    enableAutoUnmount(afterEach);

    afterEach(() => {
        setFormatterTimeZone(originalTimezone);
    });

    const setFormatterTimeZone = (timezone: string) => {
        // https://en.wikipedia.org/wiki/List_of_tz_database_time_zones
        Formatter.timezone = timezone;
    };

    test('Model should not update without user input', async () => {
        setFormatterTimeZone('Asia/Shanghai');

        const date = new Date(2023, 0, 1, 12, 0, 0);

        const wrapper = mount(TimeInput, {
            props: {
                modelValue: date,
            },
        });

        await wrapper.vm.$nextTick();
        expect(wrapper.emitted()).not.toHaveProperty('update:modelValue');
        expect(wrapper.vm.modelValue).toBe(date);
    });

    test('Text should change if model changes from parent', async () => {
        setFormatterTimeZone('Europe/Brussels');

        const date = new Date(2023, 0, 1, 12, 0, 0);

        const wrapper = mount(TimeInput, {
            props: {
                modelValue: date,
            },
        });

        const inputWrapper = wrapper.find('input');

        await wrapper.setProps({ modelValue: new Date(2023, 0, 1, 12, 0, 0) });
        expect(inputWrapper.element).toHaveValue('13:00');
    });

    test('Model should not update if invalid input', async () => {
        const invalidInputs = ['invalid input', '24:00', '12:60'];

        for (const invalidInput of invalidInputs) {
            setFormatterTimeZone('Europe/Brussels');
            const date = new Date(2023, 0, 1, 12, 0, 0);

            const wrapper = mount(TimeInput, {
                props: {
                    'modelValue': date,
                    'onUpdate:modelValue': async (e) => {
                        await wrapper.setProps({ modelValue: e });
                    },
                },
            });

            if (!wrapper) {
                throw new Error('Wrapper is undefined');
            }

            const inputWrapper = wrapper.find('input');

            await inputWrapper.setValue(invalidInput);

            // model should not update
            expect(wrapper.props('modelValue')!.getTime()).toEqual(date.getTime());
        }
    });

    test('Error should be shown if invalid input', async () => {
        const invalidInputs = ['invalid input', '24:00', '12:60'];

        for (const invalidInput of invalidInputs) {
            setFormatterTimeZone('Europe/Brussels');
            const date = new Date(2023, 0, 1, 12, 0, 0);

            const wrapper = mount(TimeInput, {
                props: {
                    'modelValue': date,
                    'onUpdate:modelValue': async (e) => {
                        await wrapper.setProps({ modelValue: e });
                    },
                },
            });

            const inputWrapper = wrapper.find('input');

            await inputWrapper.setValue(invalidInput);

            // error should be shown
            const errorBox = wrapper.find('.error-box');
            expect(errorBox.exists()).toBe(true);
            expect(inputWrapper.classes()).toContain('error');
        }
    });

    describe('Timezones', async () => {
        test('Model should output correct Date after user input', async () => {
            const date = new Date(2023, 0, 1, 12, 0, 0);

            const testCases: { timezone: string; input: string; output: Date }[] = [

                { // +11:00
                    timezone: 'Asia/Sakhalin',
                    input: '20:30',
                    // 20:30 in Sakhalin -> 09:30 in UTC
                    output: new Date(2023, 0, 1, 9, 30, 0),
                },
                { // +12:00 (SDT), +13:00 (DST)
                    timezone: 'Antarctica/South_Pole',
                    input: '05:00',
                    // 05:00 on South_Pole -> 16:00 in UTC
                    // the date will be shown as 2023-01-02
                    output: new Date(2023, 0, 1, 16, 0, 0),
                },
                { // +08:00
                    timezone: 'Asia/Shanghai',
                    input: '20:30',
                    // 20:30 in Shangai -> 12:30 in UTC
                    output: new Date(2023, 0, 1, 12, 30, 0),
                },
                {
                    // +01:00 (SDT)
                    timezone: 'Europe/Brussels',
                    input: '20:15',
                    // 19:15 in Brussels -> 19:15 in UTC
                    output: new Date(2023, 0, 1, 19, 15, 0),
                },
                {
                    // -11:00
                    timezone: 'Pacific/Pago_Pago',
                    input: '20:30',
                    // 20:30 in Pago_Pago -> 7:30 (+ 1 day) in UTC
                    output: new Date(2023, 0, 2, 7, 30, 0),
                },
            ];

            for (const { timezone, input, output } of testCases) {
                setFormatterTimeZone(timezone);

                const wrapper = mount(TimeInput, {
                    props: {
                        'modelValue': new Date(date),
                        'onUpdate:modelValue': async (e) => {
                            await wrapper.setProps({ modelValue: e });
                        },
                    },
                });

                const inputWrapper = wrapper.find('input');

                await inputWrapper.setValue(input);

                expect(wrapper.props('modelValue')!.getTime()).toEqual(output.getTime());
            }
        });

        // is reverse of previous test
        test('Date should be shown in formatter timezone', async () => {
            const testCases: { timezone: string; expected: string; modelValue: Date }[] = [

                { // +11:00
                    timezone: 'Asia/Sakhalin',
                    expected: '20:30',
                    // 20:30 in Sakhalin -> 09:30 in UTC
                    modelValue: new Date(2023, 0, 1, 9, 30, 0),
                },
                { // +12:00 (SDT), +13:00 (DST)
                    timezone: 'Antarctica/South_Pole',
                    expected: '05:00',
                    // 05:00 on South_Pole -> 16:00 in UTC
                    // the date will be shown as 2023-01-02
                    modelValue: new Date(2023, 0, 1, 16, 0, 0),
                },
                { // +08:00
                    timezone: 'Asia/Shanghai',
                    expected: '20:30',
                    // 20:30 in Shangai -> 12:30 in UTC
                    modelValue: new Date(2023, 0, 1, 12, 30, 0),
                },
                {
                    // +01:00 (SDT)
                    timezone: 'Europe/Brussels',
                    expected: '20:15',
                    // 19:15 in Brussels -> 19:15 in UTC
                    modelValue: new Date(2023, 0, 1, 19, 15, 0),
                },
                {
                    // -11:00
                    timezone: 'Pacific/Pago_Pago',
                    expected: '20:30',
                    // 20:30 in Pago_Pago -> 7:30 (+ 1 day) in UTC
                    modelValue: new Date(2023, 0, 2, 7, 30, 0),
                },
            ];

            for (const { timezone, expected, modelValue } of testCases) {
                setFormatterTimeZone(timezone);

                const wrapper = mount(TimeInput, {
                    props: {
                        modelValue,
                        'onUpdate:modelValue': async (e) => {
                            await wrapper.setProps({ modelValue: e });
                        },
                    },
                });

                const inputWrapper = wrapper.find('input');
                expect(inputWrapper.element).toHaveValue(expected);
            }
        });
    });

    test('Component should remember state when removed and added to DOM again', async () => {
        setFormatterTimeZone('Europe/Brussels');

        const app = mount(TestAppWithModalStackComponent, {
            attachTo: document.body,
            props: {
                root: new ComponentWithProperties(TimeInput, {
                    'modelValue': new Date(2023, 2, 14, 22, 0, 0, 0),
                    'onUpdate:modelValue': async () => {
                    },
                }),
            },
        });

        const wrapperBefore = app.findComponent(TimeInput);

        const inputWrapperBefore = wrapperBefore.find('input');
        await inputWrapperBefore.setValue('15:00');

        await app.setProps({ keepAlive: false });
        await app.setProps({ keepAlive: true });

        const wrapperAfter = app.findComponent(TimeInput);

        const inputWrapperAfter = wrapperAfter.find('input');
        expect(inputWrapperAfter.element).toHaveValue('15:00');
    });
});

/**
 * Mirrors the option pattern in edit views: a label with a checkbox, containing inputs wrapped in an element
 * that prevents clicks from toggling that checkbox
 */
const OptionWithTimeInput = defineComponent({
    setup() {
        const date = ref<Date | null>(new Date(2026, 0, 1, 12, 30));
        return () => h('label', [
            h('input', { 'type': 'checkbox', 'data-testid': 'checkbox' }),
            h('div', { onClick: withModifiers(() => {}, ['stop', 'prevent']) }, [
                h(TimeInput, { 'modelValue': date.value, 'onUpdate:modelValue': (v: Date | null) => { date.value = v; } }),
            ]),
        ]);
    },
});

test('clicking the time input inside a click-preventing option keeps its default action', () => {
    render(OptionWithTimeInput);

    const input = document.querySelector<HTMLInputElement>('input[type="time"]')!;
    const checkbox = document.querySelector<HTMLInputElement>('[data-testid="checkbox"]')!;

    // Android opens the native time picker as the default action of the click
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    input.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);
    expect(checkbox.checked).toBe(false);
});

function renderWithParentValidator(modelValue: Date | null) {
    const validator = new Validator();
    const model = ref<Date | null>(modelValue);
    const show = ref(true);
    const updates: (Date | null)[] = [];
    render(defineComponent({
        setup() {
            return () => show.value
                ? h(TimeInput, {
                        validator,
                        'modelValue': model.value,
                        'onUpdate:modelValue': (v: Date | null) => {
                            updates.push(v);
                            model.value = v;
                        },
                    })
                : null;
        },
    }));
    return { validator, model, show, updates, input: document.querySelector<HTMLInputElement>('input[type="time"]')! };
}

test('an invalid time fails the validator of the parent', async () => {
    const { validator, input } = renderWithParentValidator(new Date(2026, 0, 1, 12, 30));

    await userEvent.clear(input);

    expect(await validator.validate()).toBe(false);
});

test('a valid time passes the validator of the parent', async () => {
    const { validator, input } = renderWithParentValidator(new Date(2026, 0, 1, 12, 30));

    await userEvent.fill(input, '15:00');

    expect(await validator.validate()).toBe(true);
});

test('an empty time without a date passes the validator of the parent', async () => {
    const { validator } = renderWithParentValidator(null);

    expect(await validator.validate()).toBe(true);
});

test('an untouched time is not written when the parent validates', async () => {
    const date = new Date(2026, 0, 1, 8, 59, 12, 345);
    const { validator, model, updates } = renderWithParentValidator(date);

    expect(await validator.validate()).toBe(true);

    expect(updates).toEqual([]);
    expect(model.value).toBe(date);
});

test('a typed time without a date passes the validator of the parent and writes nothing', async () => {
    const { validator, model, updates, input } = renderWithParentValidator(null);

    await userEvent.fill(input, '15:00');

    expect(await validator.validate()).toBe(true);
    expect(updates).toEqual([]);
    expect(model.value).toBeNull();
});

test('an invalid time that is no longer shown does not fail the validator of the parent', async () => {
    const { validator, show, input } = renderWithParentValidator(new Date(2026, 0, 1, 12, 30));

    await userEvent.clear(input);
    expect(await validator.validate()).toBe(false);

    show.value = false;
    await nextTick();

    expect(await validator.validate()).toBe(true);
});
