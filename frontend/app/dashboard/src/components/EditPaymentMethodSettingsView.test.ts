import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import Checkbox from '@stamhoofd/components/inputs/Checkbox.vue';
import STInputBox from '@stamhoofd/components/inputs/STInputBox.vue';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import { PaymentConfiguration, PaymentMethod, PaymentMethodSettings, TranslatedString } from '@stamhoofd/structures';
import { Language } from '@stamhoofd/types/Language';
import { expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import EditPaymentMethodSettingsView from './EditPaymentMethodSettingsView.vue';

function renderView(settings: PaymentMethodSettings) {
    const saveHandler = vi.fn().mockResolvedValue(undefined);
    const configuration = PaymentConfiguration.create({
        paymentMethods: [PaymentMethod.PointOfSale],
        paymentMethodSettings: new Map([[PaymentMethod.PointOfSale, settings]]),
    });

    render(EditPaymentMethodSettingsView, {
        props: {
            type: 'webshop',
            paymentMethod: PaymentMethod.PointOfSale,
            configuration,
            saveHandler,
        },
        global: {
            // The dashboard registers these globally
            components: { Checkbox, SaveView, STErrorsDefault, STInputBox, STList, STListItem },
            provide: {
                $context: {
                    organization: null,
                    auth: { hasPlatformFullAccess: () => false },
                },
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_dismiss: vi.fn().mockResolvedValue(undefined),
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                    $isMobile: false,
                    $isPhone: false,
                } as any,
            },
            directives: {
                tooltip: {},
            },
        },
    });

    async function getSavedSettings() {
        await expect.poll(() => saveHandler).toHaveBeenCalledOnce();
        return configuration.patch(saveHandler.mock.calls[0][0]).paymentMethodSettings.get(PaymentMethod.PointOfSale)!;
    }

    return { saveHandler, getSavedSettings };
}

async function typeAmountAndSave(text: string) {
    const input = page.getByRole('textbox').last();
    await userEvent.click(input);
    await userEvent.clear(input);
    if (text) {
        await userEvent.keyboard(text);
    }
    // The amount is stored when the field loses focus
    await userEvent.tab();
    (page.getByTestId('save-view').element() as HTMLFormElement).requestSubmit();
}

test('shows € 0,01 as the lowest minimum amount', async () => {
    const { saveHandler, getSavedSettings } = renderView(PaymentMethodSettings.create({ minimumAmount: 10_0000 }));

    // An amount of 0 turns the minimum off, so only a negative amount is below it
    await typeAmountAndSave('-1');
    await expect.element(page.getByTestId('input-error')).toHaveTextContent('Het minimum is 0,01 euro');
    expect(saveHandler).not.toHaveBeenCalled();

    await typeAmountAndSave('0,01');
    expect((await getSavedSettings()).minimumAmount).toBe(100);
});

test('an empty minimum amount becomes € 0,01', async () => {
    const { getSavedSettings } = renderView(PaymentMethodSettings.create({ minimumAmount: 10_0000 }));

    await typeAmountAndSave('');
    expect((await getSavedSettings()).minimumAmount).toBe(100);
});

test('saves an existing minimum amount of € 0,01 untouched', async () => {
    const { getSavedSettings } = renderView(PaymentMethodSettings.create({ minimumAmount: 100 }));

    (page.getByTestId('save-view').element() as HTMLFormElement).requestSubmit();
    expect((await getSavedSettings()).minimumAmount).toBe(100);
    await expect.element(page.getByTestId('input-error')).not.toBeInTheDocument();
});

test('shows € 0,01 as the lowest minimum amount for the warning', async () => {
    const { saveHandler, getSavedSettings } = renderView(PaymentMethodSettings.create({ warningText: TranslatedString.create('Betaal met gepast geld'), warningAmount: 1_0000 }));

    await typeAmountAndSave('0');
    await expect.element(page.getByTestId('input-error')).toHaveTextContent('Het minimum is 0,01 euro');
    expect(saveHandler).not.toHaveBeenCalled();

    await typeAmountAndSave('0,01');
    expect((await getSavedSettings()).warningAmount).toBe(100);
});

test('[Regression] turning on a minimum amount starts at € 1000', async () => {
    const { getSavedSettings } = renderView(PaymentMethodSettings.create({}));

    await userEvent.click(page.getByText('Maak pas beschikbaar vanaf een minimum bedrag'));
    (page.getByTestId('save-view').element() as HTMLFormElement).requestSubmit();
    expect((await getSavedSettings()).minimumAmount).toBe(1000_0000);
});

test('[Regression] turning on a minimum amount for the warning starts at € 100', async () => {
    const { getSavedSettings } = renderView(PaymentMethodSettings.create({ warningText: TranslatedString.create('Betaal met gepast geld') }));

    await userEvent.click(page.getByText('Waarschuwing enkel tonen vanaf een minimum bedrag'));
    (page.getByTestId('save-view').element() as HTMLFormElement).requestSubmit();
    expect((await getSavedSettings()).warningAmount).toBe(100_0000);
});

test('the warning stays visible while it has no text yet in the language of the dashboard', async () => {
    const warningText = TranslatedString.create({ [Language.Dutch]: '', [Language.French]: 'Payez sur place' });
    renderView(PaymentMethodSettings.create({ warningText }));

    await expect.element(page.getByRole('textbox').nth(1)).toHaveValue('Payez sur place');
});

test('the warning can be translated', async ({ onTestFinished }) => {
    onTestFinished(() => {
        vi.unstubAllGlobals();
    });
    vi.stubGlobal('STAMHOOFD', { ...STAMHOOFD, locales: { BE: [Language.Dutch, Language.French] } });
    renderView(PaymentMethodSettings.create({ warningText: TranslatedString.create('Betaal ter plaatse') }));

    await expect.element(page.getByRole('button', { name: $t('%14d') })).toBeVisible();
});

test('[Regression] an existing warning can be cleared to write another one', async () => {
    const { getSavedSettings } = renderView(PaymentMethodSettings.create({ warningText: TranslatedString.create('Betaal ter plaatse') }));

    const input = page.getByRole('textbox').first();
    await userEvent.clear(input);
    await userEvent.fill(input, 'Betaal aan de kassa');
    (page.getByTestId('save-view').element() as HTMLFormElement).requestSubmit();
    expect((await getSavedSettings()).warningText.toString()).toBe('Betaal aan de kassa');
});
