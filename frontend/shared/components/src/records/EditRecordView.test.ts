import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { Checkout, PropertyFilter, RecordCategory, RecordSettings, RecordType, TranslatedString } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import TestAppWithModalStackComponent from '../../tests/helpers/TestAppWithModalStackComponent.vue';
import STErrorsDefault from '../errors/STErrorsDefault.vue';
import { GroupUIFilterBuilder } from '../filters/GroupUIFilter';
import { NumberFilterBuilder } from '../filters/NumberUIFilter';
import STNavigationBar from '../navigation/STNavigationBar.vue';
import EditRecordView from './EditRecordView.vue';
import { RecordEditorSettings, RecordEditorType } from './RecordEditorSettings';

const age = new NumberFilterBuilder({ key: 'age', name: 'Leeftijd', icon: 'history' });
const settings = new RecordEditorSettings({
    type: RecordEditorType.Webshop,
    filterBuilder: () => new GroupUIFilterBuilder({ builders: [age] }),
    exampleValue: Checkout.create({}),
});

describe('EditRecordView', () => {
    test('shows when the question is asked as a checkbox with its conditions, without a title or the default above it', async () => {
        const record = RecordSettings.create({ name: TranslatedString.create('Welke allergieën?'), type: RecordType.Text, filter: new PropertyFilter({ age: { $gte: 18 } }, {}) });
        const category = RecordCategory.create({ name: TranslatedString.create('Medische fiche'), records: [record] });

        render(TestAppWithModalStackComponent, {
            props: {
                // A test renders the view right away, without loading it asynchronously
                // eslint-disable-next-line stamhoofd/async-component-with-properties
                root: new ComponentWithProperties(EditRecordView, { record, category, rootCategories: [category], saveHandler: () => {}, settings, isNew: false }),
            },
            global: {
                config: { globalProperties: { $t: (key: string, replacements?: Record<string, string>) => $t(key, replacements), capitalizeFirstLetter: (text: string) => Formatter.capitalizeFirstLetter(text), $domains: { getDocs: () => '#' } } as any },
                components: { STErrorsDefault, STNavigationBar },
                directives: { 'autofocus': {}, 'tooltip': {}, 'long-press': {} },
            },
        });

        await expect.element(page.getByRole('checkbox', { name: /^Enkel voor sommige bestellingen/ })).toBeChecked();
        expect(document.querySelector('[data-testid="condition-pill"]')?.textContent).toContain('Leeftijd');
        expect(page.getByText('Wanneer vragen we dit?').query()).toBeNull();
        expect(page.getByText(/^Standaard krijgt/).query()).toBeNull();
    });
});
