import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { Checkout, PropertyFilter, RecordCategory, RecordSettings, RecordType, TranslatedString } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import TestAppWithModalStackComponent from '../../tests/helpers/TestAppWithModalStackComponent.vue';
import STErrorsDefault from '../errors/STErrorsDefault.vue';
import TInput from '../inputs/TInput.vue';
import TTextarea from '../inputs/TTextarea.vue';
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

function renderView(props: Record<string, unknown>) {
    render(TestAppWithModalStackComponent, {
        props: {
            // A test renders the view right away, without loading it asynchronously
            // eslint-disable-next-line stamhoofd/async-component-with-properties
            root: new ComponentWithProperties(EditRecordView, { saveHandler: () => {}, isNew: false, ...props }),
        },
        global: {
            config: { globalProperties: { $t: (key: string, replacements?: Record<string, string>) => $t(key, replacements), capitalizeFirstLetter: (text: string) => Formatter.capitalizeFirstLetter(text), $domains: { getDocs: () => '#' }, $isMobile: false, $isPhone: false, $isIOS: false, $isAndroid: false } as any },
            components: { STErrorsDefault, STNavigationBar, TInput, TTextarea },
            directives: { 'autofocus': {}, 'tooltip': {}, 'long-press': {} },
        },
    });
}

describe('EditRecordView', () => {
    test('does not offer the question itself in its conditions', async () => {
        const record = RecordSettings.create({ name: TranslatedString.create('Allergieën'), type: RecordType.Checkbox });
        const other = RecordSettings.create({ name: TranslatedString.create('Dieet'), type: RecordType.Checkbox });
        const category = RecordCategory.create({ name: TranslatedString.create('Medische fiche'), records: [record, other] });
        const offered: string[][] = [];
        const capturingSettings = new RecordEditorSettings({
            type: RecordEditorType.Webshop,
            filterBuilder: (categories: RecordCategory[]) => {
                offered.push(categories.flatMap(c => c.getAllRecords()).map(r => r.id));
                return new GroupUIFilterBuilder({ builders: [age] });
            },
            exampleValue: Checkout.create({}),
        });

        renderView({ record, category, rootCategories: [category], settings: capturingSettings });

        await expect.element(page.getByRole('checkbox', { name: /^Enkel voor sommige bestellingen/ })).toBeVisible();
        expect(offered.length).toBeGreaterThan(0);
        expect(offered.every(ids => !ids.includes(record.id) && ids.includes(other.id))).toBe(true);
    });

    test('shows when the question is asked as a checkbox with its conditions, without a title or the default above it', async () => {
        const record = RecordSettings.create({ name: TranslatedString.create('Welke allergieën?'), type: RecordType.Text, filter: new PropertyFilter({ age: { $gte: 18 } }, {}) });
        const category = RecordCategory.create({ name: TranslatedString.create('Medische fiche'), records: [record] });

        renderView({ record, category, rootCategories: [category], settings });

        await expect.element(page.getByRole('checkbox', { name: /^Enkel voor sommige bestellingen/ })).toBeChecked();
        expect(document.querySelector('[data-testid="condition-pill"]')?.textContent).toContain('Leeftijd');
        expect(page.getByText('Wanneer vragen we dit?').query()).toBeNull();
        expect(page.getByText(/^Standaard krijgt/).query()).toBeNull();
    });

    test('does not save “Enkel voor sommige bestellingen” without conditions', async () => {
        const record = RecordSettings.create({ name: TranslatedString.create('Welke allergieën?'), type: RecordType.Text });
        const category = RecordCategory.create({ name: TranslatedString.create('Medische fiche'), records: [record] });
        const saved: unknown[] = [];

        renderView({ record, category, rootCategories: [category], settings, saveHandler: (patch: unknown) => saved.push(patch) });

        await page.getByRole('checkbox', { name: /^Enkel voor sommige bestellingen/ }).click();
        await page.getByRole('button', { name: 'Opslaan' }).click();

        await expect.element(page.getByText('Voeg minstens één voorwaarde toe of vink dit uit.')).toBeVisible();
        expect(saved).toEqual([]);
    });
});
