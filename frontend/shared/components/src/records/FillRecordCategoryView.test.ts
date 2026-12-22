import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { Checkout, RecordCategory, RecordSettings, RecordType, TranslatedString } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import TestAppWithModalStackComponent from '../../tests/helpers/TestAppWithModalStackComponent.vue';
import STErrorsDefault from '../errors/STErrorsDefault.vue';
import SaveView from '../navigation/SaveView.vue';
import STNavigationBar from '../navigation/STNavigationBar.vue';
import FillRecordCategoryView from './FillRecordCategoryView.vue';

function renderOnPhone(props: Record<string, unknown>) {
    const category = RecordCategory.create({
        name: TranslatedString.create('Extra vragen'),
        records: [RecordSettings.create({ name: TranslatedString.create('T-shirtmaat'), type: RecordType.Text })],
    });

    render(TestAppWithModalStackComponent, {
        props: {
            // A test renders the view right away, without loading it asynchronously
            // eslint-disable-next-line stamhoofd/async-component-with-properties
            root: new ComponentWithProperties(FillRecordCategoryView, { category, value: Checkout.create({}), saveHandler: () => {}, ...props }),
        },
        global: {
            config: { globalProperties: { $t: (key: string, replacements?: Record<string, string>) => $t(key, replacements), capitalizeFirstLetter: (text: string) => Formatter.capitalizeFirstLetter(text), $isMobile: true, $isPhone: true, $isIOS: false, $isAndroid: false } as any },
            components: { SaveView, STErrorsDefault, STNavigationBar },
            directives: { 'autofocus': {}, 'tooltip': {}, 'long-press': {} },
        },
    });
}

describe('FillRecordCategoryView', () => {
    test('shows the save button in the toolbar at the bottom on a phone when a large button is preferred', async () => {
        renderOnPhone({ preferLargeButton: true });

        await expect.element(page.getByTestId('save-button')).toBeVisible();
        expect(document.querySelector('.st-toolbar [data-testid="save-button"]')).not.toBeNull();
        expect(document.querySelector('.st-navigation-bar [data-testid="save-button"]')).toBeNull();
    });

    test('keeps the save button in the navigation bar on a phone by default', async () => {
        renderOnPhone({});

        await expect.element(page.getByTestId('save-button')).toBeVisible();
        expect(document.querySelector('.st-navigation-bar [data-testid="save-button"]')).not.toBeNull();
        expect(document.querySelector('.st-toolbar [data-testid="save-button"]')).toBeNull();
    });
});
