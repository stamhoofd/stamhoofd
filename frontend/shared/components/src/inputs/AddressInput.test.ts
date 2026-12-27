import '@stamhoofd/scss/components/icons.scss';
import '@stamhoofd/scss/components/inputs.scss';
import { Address, ValidatedAddress } from '@stamhoofd/structures';
import { Country } from '@stamhoofd/types/Country';
import { page, userEvent } from 'vitest/browser';
import { defineComponent, h, nextTick, ref } from 'vue';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import type { RenderResult } from 'vitest-browser-vue';

import { inNavigation } from '../../tests/helpers/inNavigation';
import AddressInput from './AddressInput.vue';

function renderAddressInput(props: Record<string, unknown>) {
    return render(AddressInput, {
        props,
        global: {
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                } as any,
            },
        },
    });
}

function createAddress(overrides: Partial<Address> = {}): Address {
    return Address.create({
        street: 'Kerkstraat',
        number: '12',
        postalCode: '9000',
        city: 'Gent',
        country: Country.Belgium,
        ...overrides,
    });
}

function getInput(name: string): HTMLInputElement {
    return document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
}

function getLastModelValue(result: RenderResult<any>): Address | ValidatedAddress | null | undefined {
    const events = result.emitted<[Address | ValidatedAddress | null]>('update:modelValue');
    return events?.at(-1)?.[0];
}

async function replaceInputValue(input: HTMLInputElement, value: string) {
    await userEvent.click(input);
    await userEvent.clear(input);
    if (value) {
        await userEvent.keyboard(value);
    }
}

test('initializes all fields from the model value', async () => {
    renderAddressInput({
        modelValue: createAddress(),
    });

    expect(getInput('street-address').value).toBe('Kerkstraat 12');
    expect(getInput('postal-code').value).toBe('9000');
    expect(getInput('city').value).toBe('Gent');
    expect(document.querySelector('[data-testid="country-select"]')!.textContent).toBe('België');
});

test('emits a parsed address while typing', async () => {
    const result = renderAddressInput({
        modelValue: null,
    });

    await replaceInputValue(getInput('street-address'), 'Nieuwstraat 5');
    await replaceInputValue(getInput('postal-code'), '1000');
    await replaceInputValue(getInput('city'), 'Brussel');

    await vi.waitFor(() => {
        expect(getLastModelValue(result)?.toString()).toBe(createAddress({
            street: 'Nieuwstraat',
            number: '5',
            postalCode: '1000',
            city: 'Brussel',
        }).toString());
    });
});

test('updates a real parent model while the user completes each address field', async () => {
    const Parent = defineComponent({
        components: { AddressInput },
        setup() {
            const address = ref<Address | null>(null);
            return { address };
        },
        template: `
            <AddressInput v-model="address" />
            <output data-testid="parent-address">{{ address?.toString() ?? 'empty' }}</output>
        `,
    });
    render(inNavigation(() => h(Parent)), {
        global: {
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                } as any,
            },
        },
    });

    await replaceInputValue(getInput('street-address'), 'Nieuwstraat 5');
    await replaceInputValue(getInput('postal-code'), '1000');
    await replaceInputValue(getInput('city'), 'Brussel');
    await page.getByTestId('country-select').click();
    await page.getByRole('option', { name: 'Frankrijk' }).click();

    await vi.waitFor(() => {
        expect(document.querySelector('[data-testid="parent-address"]')?.textContent).toContain('Nieuwstraat 5');
        expect(document.querySelector('[data-testid="parent-address"]')?.textContent).toContain('1000 Brussel');
        expect(document.querySelector('[data-testid="parent-address"]')?.textContent).toContain('Frankrijk');
    });
});

test('supports a city-only address without street or postal code', async () => {
    const result = renderAddressInput({
        cityOnly: true,
        modelValue: null,
    });

    expect(getInput('street-address')).toBeNull();
    expect(getInput('postal-code')).toBeNull();

    await replaceInputValue(getInput('city'), 'Antwerpen');

    await vi.waitFor(() => {
        expect(getLastModelValue(result)).toMatchObject({
            street: '',
            number: '',
            postalCode: '',
            city: 'Antwerpen',
            country: Country.Belgium,
        });
    });
});

test('emits null when an optional address is cleared', async () => {
    const result = renderAddressInput({
        modelValue: createAddress(),
        required: false,
    });

    await replaceInputValue(getInput('street-address'), '');
    await replaceInputValue(getInput('postal-code'), '');
    await replaceInputValue(getInput('city'), '');

    await vi.waitFor(() => {
        expect(getLastModelValue(result)).toBeNull();
    });
});

test('does not overwrite the field being edited when the model changes', async () => {
    const result = renderAddressInput({
        modelValue: createAddress(),
    });
    const streetInput = getInput('street-address');

    await replaceInputValue(streetInput, 'Draftstraat 3');
    await result.rerender({
        modelValue: createAddress({
            street: 'Extern',
            number: '99',
        }),
    });

    expect(streetInput.value).toBe('Draftstraat 3');
});

test('does not overwrite an incomplete address when the model changes while the user is in the next field', async () => {
    const result = renderAddressInput({
        modelValue: createAddress(),
    });
    await replaceInputValue(getInput('street-address'), 'Nieuwstraat');
    await userEvent.click(getInput('postal-code'));

    await result.rerender({ modelValue: createAddress({ street: 'Extern', number: '99' }) });
    expect(getInput('street-address').value).toBe('Nieuwstraat');
});

test('takes over the next external model change after an incomplete address was replaced', async () => {
    const result = renderAddressInput({
        modelValue: createAddress(),
    });
    const streetInput = getInput('street-address');
    await replaceInputValue(streetInput, 'Nieuwstraat');
    streetInput.blur();
    await result.rerender({ modelValue: createAddress({ street: 'Extern', number: '99' }) });
    expect(streetInput.value).toBe('Extern 99');

    await userEvent.click(streetInput);
    await result.rerender({ modelValue: createAddress({ street: 'Laatste', number: '1' }) });
    expect(streetInput.value).toBe('Laatste 1');
});

test('takes over an external model change while the user is in a field without typing', async () => {
    const result = renderAddressInput({
        modelValue: createAddress(),
    });
    const streetInput = getInput('street-address');
    await userEvent.click(streetInput);

    const address = createAddress({ street: 'Extern', number: '99' });
    await result.rerender({ modelValue: address });
    expect(streetInput.value).toBe('Extern 99');

    streetInput.blur();
    await nextTick();
    expect(getLastModelValue(result) ?? address).toEqual(address);
});

test('synchronizes fields from an external model change when not focused', async () => {
    const result = renderAddressInput({
        modelValue: createAddress(),
    });

    await result.rerender({
        modelValue: createAddress({
            street: 'Extern',
            number: '99',
            postalCode: '2000',
            city: 'Antwerpen',
        }),
    });

    await vi.waitFor(() => {
        expect(getInput('street-address').value).toBe('Extern 99');
        expect(getInput('postal-code').value).toBe('2000');
        expect(getInput('city').value).toBe('Antwerpen');
    });
});

test('uses the server validated address during final validation', async () => {
    const validatedAddress = ValidatedAddress.create({
        ...createAddress({
            street: 'Nieuwstraat',
            number: '5',
            postalCode: '1000',
            city: 'Brussel',
        }),
    });
    const request = vi.fn().mockResolvedValue({ data: validatedAddress });
    const validator = {
        addValidation: vi.fn(),
        removeValidation: vi.fn(),
    };
    const result = renderAddressInput({
        modelValue: createAddress({
            street: 'Nieuwstraat',
            number: '5',
            postalCode: '1000',
            city: 'Brussel',
        }),
        validateServer: { request } as any,
        validator: validator as any,
    });

    const validation = validator.addValidation.mock.calls[0]?.[1] as (() => Promise<boolean>);
    expect(validation).toBeTypeOf('function');
    await expect(validation()).resolves.toBe(true);

    expect(request).toHaveBeenCalledWith(expect.objectContaining({
        method: 'POST',
        path: '/address/validate',
        shouldRetry: false,
    }));
    expect(getLastModelValue(result)).toBe(validatedAddress);
});

test('translates the placeholders of the street and postal code fields', () => {
    render(AddressInput, {
        props: { modelValue: null },
        global: {
            config: {
                globalProperties: {
                    $t: (text: string) => 'translated: ' + text,
                } as any,
            },
        },
    });

    expect(getInput('street-address').placeholder).toMatch(/^translated: /);
    expect(getInput('postal-code').placeholder).toMatch(/^translated: /);
});

test('the city keeps enough room next to the country on a phone', async () => {
    await page.viewport(393, 800);
    renderAddressInput({ modelValue: null, cityOnly: true });

    const city = getInput('city').getBoundingClientRect();
    const country = document.querySelector('[data-testid="country-select"]')!.getBoundingClientRect();
    expect(city.width).toBeGreaterThan(120);
    expect(country.right).toBeLessThanOrEqual(393);
});
