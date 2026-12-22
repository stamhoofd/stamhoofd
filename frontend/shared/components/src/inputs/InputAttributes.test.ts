import { userEvent } from 'vitest/browser';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';

import { FormatInputDirective } from '../directives/FormatInputDirective';
import IBANInput from './IBANInput.vue';
import NRNInput from './NRNInput.vue';
import STInputBox from './STInputBox.vue';
import UrlInput from './UrlInput.vue';

function renderInput(component: any, props: Record<string, unknown> = {}) {
    render(component, {
        props,
        global: {
            components: {
                STInputBox,
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                } as any,
            },
            directives: {
                formatInput: FormatInputDirective,
            },
        },
    });
    return document.querySelector<HTMLInputElement>('input')!;
}

test('IBANInput does not ask the browser to autofill an email address', () => {
    const input = renderInput(IBANInput, { modelValue: null });

    expect(input).toHaveAttribute('autocomplete', 'off');
    expect(input).toHaveAttribute('autocapitalize', 'characters');
    expect(input).toHaveAttribute('autocorrect', 'off');
    expect(input).toHaveAttribute('spellcheck', 'false');
});

test('NRNInput shows a numeric keyboard and still inserts the separators', async () => {
    const input = renderInput(NRNInput, { modelValue: null, title: 'Rijksregisternummer', validator: null });

    expect(input).toHaveAttribute('inputmode', 'numeric');

    await userEvent.click(input);
    await userEvent.keyboard('93051822361');
    expect(input).toHaveValue('93.05.18-223.61');
});

test('UrlInput shows a url keyboard without capitalisation or autocorrect', () => {
    const input = renderInput(UrlInput, { modelValue: null });

    expect(input).toHaveAttribute('inputmode', 'url');
    expect(input).toHaveAttribute('autocapitalize', 'off');
    expect(input).toHaveAttribute('autocorrect', 'off');
    expect(input).toHaveAttribute('spellcheck', 'false');
});
