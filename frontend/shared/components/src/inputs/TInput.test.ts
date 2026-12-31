import { I18nController } from '@stamhoofd/frontend-i18n/I18nController';
import { TranslatedString } from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';
import { Language } from '@stamhoofd/types/Language';
import { userEvent } from 'vitest/browser';
import { beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import type { Component } from 'vue';
import { defineComponent, h } from 'vue';

import STInputBox from './STInputBox.vue';
import TInput from './TInput.vue';
import TTextarea from './TTextarea.vue';

function renderInput(component: Component, modelValue: TranslatedString, props: object = {}) {
    return render(component, {
        props: {
            title: 'Naam',
            modelValue,
            ...props,
        },
        global: {
            components: {
                STInputBox,
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                    $isMobile: false,
                } as any,
            },
            directives: {
                tooltip: {},
                autofocus: {},
            },
        },
    });
}

function lastModelValue(result: ReturnType<typeof renderInput>) {
    return result.emitted<[TranslatedString]>('update:modelValue')?.at(-1)?.[0];
}

function fields() {
    return Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('.style-input-list input, .style-input-list textarea'));
}

/**
 * The language label next to each field: a suffix for TInput, an overlay span for TTextarea.
 */
function languageLabels() {
    return Array.from(document.querySelectorAll('.style-input-list .suffix, .textarea-overlay > span'))
        .map(el => el.textContent?.trim() ?? '')
        .filter(text => text.length > 0);
}

beforeEach(async () => {
    await I18nController.loadDefault({
        defaultCountry: Country.Belgium,
        defaultLanguage: Language.Dutch,
        preferredLanguage: Language.Dutch,
        country: Country.Belgium,
        locales: {
            [Country.Belgium]: [Language.Dutch, Language.English],
        },
    });
});

for (const [name, component] of [['TInput', TInput], ['TTextarea', TTextarea]] as const) {
    test(`${name} keeps an emptied field until it loses focus`, async () => {
        const result = renderInput(component, new TranslatedString({
            [Language.Dutch]: 'Hallo',
            [Language.English]: 'Hello',
        }));

        await vi.waitFor(() => expect(fields().map(f => f.value)).toEqual(['Hallo', 'Hello']));
        await userEvent.fill(fields()[1], '');

        await vi.waitFor(() => {
            expect(lastModelValue(result)?.getIfExists(Language.English)).toBe('');
        });

        await result.rerender({ modelValue: lastModelValue(result) });
        expect(fields().map(f => f.value)).toEqual(['Hallo', '']);
        expect(languageLabels()).toEqual(['NL', 'EN']);

        await userEvent.fill(fields()[1], 'Hello again');
        await vi.waitFor(() => {
            expect(lastModelValue(result)?.getIfExists(Language.English)).toBe('Hello again');
        });
    });

    test(`${name} removes a cleared language on blur while another one remains`, async () => {
        const result = renderInput(component, new TranslatedString({
            [Language.Dutch]: 'Hallo',
            [Language.English]: 'Hello',
        }));

        await vi.waitFor(() => expect(fields().map(f => f.value)).toEqual(['Hallo', 'Hello']));
        await userEvent.fill(fields()[1], '');
        fields()[1].blur();

        await vi.waitFor(() => {
            expect(lastModelValue(result)?.languages).toEqual([Language.Dutch]);
        });

        await result.rerender({ modelValue: lastModelValue(result) });
        expect(fields().map(f => f.value)).toEqual(['Hallo']);
        expect(languageLabels()).toEqual(['NL']);
    });

    test(`${name} keeps one untranslated field when the last language is cleared on blur`, async () => {
        const result = renderInput(component, new TranslatedString({
            [Language.Dutch]: 'Hallo',
        }));

        await vi.waitFor(() => expect(fields().map(f => f.value)).toEqual(['Hallo']));
        await userEvent.fill(fields()[0], '');
        fields()[0].blur();

        await vi.waitFor(() => {
            const value = lastModelValue(result);
            expect(value?.isDefault).toBe(true);
            expect(value?.toString()).toBe('');
        });

        await result.rerender({ modelValue: lastModelValue(result) });
        expect(fields().map(f => f.value)).toEqual(['']);
        expect(languageLabels()).toEqual([]);
    });

    test(`${name} keeps a language that was added but never typed in`, async () => {
        const result = renderInput(component, new TranslatedString({
            [Language.Dutch]: 'Hallo',
            [Language.English]: '',
        }));

        await vi.waitFor(() => expect(fields().map(f => f.value)).toEqual(['Hallo', '']));
        fields()[1].focus();
        fields()[1].blur();

        expect(lastModelValue(result)).toBeUndefined();
        expect(languageLabels()).toEqual(['NL', 'EN']);
    });

    test(`${name} keeps the only language when it was added but never typed in`, async () => {
        const result = renderInput(component, new TranslatedString({
            [Language.Dutch]: '',
        }));

        await vi.waitFor(() => expect(languageLabels()).toEqual(['NL']));
        fields()[0].focus();
        fields()[0].blur();

        expect(lastModelValue(result)).toBeUndefined();
        expect(languageLabels()).toEqual(['NL']);
    });

    test(`${name} shows and changes a language that is not available`, async () => {
        const result = renderInput(component, new TranslatedString({
            [Language.French]: 'Bonjour',
            [Language.Dutch]: 'Hallo',
        }));

        await vi.waitFor(() => expect(fields().map(f => f.value)).toEqual(['Hallo', 'Bonjour']));
        expect(languageLabels()).toEqual(['NL', 'FR']);

        await userEvent.fill(fields()[1], 'Salut');
        await vi.waitFor(() => expect(lastModelValue(result)?.getIfExists(Language.French)).toBe('Salut'));
        expect(lastModelValue(result)?.getIfExists(Language.Dutch)).toBe('Hallo');
    });
}

/**
 * SaveView wraps its content in a form with submit buttons, so Enter in a field submits
 * without that field losing focus.
 */
const SubmitOnEnterForm = defineComponent({
    props: {
        title: { type: String, required: true },
        modelValue: { type: TranslatedString, required: true },
    },
    emits: ['update:modelValue', 'submit'],
    setup(props, { emit }) {
        return () => h('form', {
            novalidate: true,
            onSubmit: (event: Event) => {
                event.preventDefault();
                emit('submit');
            },
        }, [
            h(TInput, {
                'title': props.title,
                'modelValue': props.modelValue,
                'onUpdate:modelValue': (value: TranslatedString) => emit('update:modelValue', value),
            }),
            h('button', { type: 'submit' }),
        ]);
    },
});

test('TInput drops a cleared language before Enter submits the surrounding form', async () => {
    const result = renderInput(SubmitOnEnterForm, new TranslatedString({
        [Language.Dutch]: 'Hallo',
        [Language.English]: 'Hello',
    }));

    await vi.waitFor(() => expect(fields().map(f => f.value)).toEqual(['Hallo', 'Hello']));
    await userEvent.fill(fields()[1], '');
    await result.rerender({ modelValue: lastModelValue(result) });

    fields()[1].focus();
    await userEvent.keyboard('{Enter}');

    await vi.waitFor(() => expect(result.emitted('submit')).toHaveLength(1));
    expect(lastModelValue(result)?.languages).toEqual([Language.Dutch]);
});

test('TInput behaves like a field for a name on a phone', async () => {
    renderInput(TInput, new TranslatedString('Hallo'), { enterkeyhint: 'next' });
    await vi.waitFor(() => expect(fields()).toHaveLength(1));

    const field = fields()[0];
    expect(field.getAttribute('enterkeyhint')).toBe('next');
    expect(field.getAttribute('autocapitalize')).toBe('sentences');
    expect(field.getAttribute('autocorrect')).toBe('on');
    expect(field.spellcheck).toBe(true);
});
