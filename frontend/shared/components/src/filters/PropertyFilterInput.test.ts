import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { FilterWrapperMarker, PropertyFilter, RecordCategory, RecordSettings, RecordType, TranslatedString } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { describe, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, h, shallowRef } from 'vue';
import TestAppWithModalStackComponent from '../../tests/helpers/TestAppWithModalStackComponent.vue';
import STErrorsDefault from '../errors/STErrorsDefault.vue';
import { Validator } from '../errors/Validator';
import STNavigationBar from '../navigation/STNavigationBar.vue';
import { getFilterBuildersForRecordCategories } from './filter-builders/record-categories';
import { GroupUIFilterBuilder } from './GroupUIFilter';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from './MultipleChoiceUIFilter';
import { NumberFilterBuilder } from './NumberUIFilter';
import PropertyFilterInput from './PropertyFilterInput.vue';

const ageGroups = new MultipleChoiceFilterBuilder({
    name: 'Leeftijdsgroep',
    icon: 'group',
    options: ['Kapoenen', 'Welpen', 'Givers'].map(name => new MultipleChoiceUIFilterOption(name, name.toLowerCase())),
    wrapper: { groupId: { $in: FilterWrapperMarker } },
});
const age = new NumberFilterBuilder({ key: 'age', name: 'Leeftijd', icon: 'history' });

const allergies = RecordSettings.create({ name: TranslatedString.create('Allergieën'), type: RecordType.Checkbox });
const medical = RecordCategory.create({ name: TranslatedString.create('Medische fiche'), records: [allergies] });

const kapoenen = { groupId: { $in: ['kapoenen'] } };
const adult = { age: { $gte: 18 } };

function createBuilder() {
    // Created in each test: the questionnaire builders translate their option names when they are created
    return new GroupUIFilterBuilder({
        builderGroups: [
            { title: 'Lid', builders: [ageGroups, age] },
            { title: 'Vragenlijsten', builders: getFilterBuildersForRecordCategories([medical]) },
        ],
    });
}

async function renderInput(initial: PropertyFilter | null, props: { allowOptional?: boolean; defaultConfiguration?: PropertyFilter | null; validator?: Validator } = {}) {
    // On a desktop, the filter sheet opens next to the button instead of as a bottom sheet
    await page.viewport(1000, 800);
    const model = shallowRef<PropertyFilter | null>(initial);
    const builder = createBuilder();
    const Wrapper = defineComponent({
        setup() {
            return () => h('div', { style: 'width: 800px' }, [
                h(PropertyFilterInput, {
                    'modelValue': model.value,
                    'onUpdate:modelValue': (value: PropertyFilter | null) => {
                        model.value = value;
                    },
                    builder,
                    ...props,
                }),
            ]);
        },
    });

    render(TestAppWithModalStackComponent, {
        props: { root: new ComponentWithProperties(Wrapper) },
        // The editor views use globals that the app registers in VueGlobalHelper
        global: {
            config: { globalProperties: { $t: (key: string, replacements?: Record<string, string>) => $t(key, replacements), capitalizeFirstLetter: (text: string) => Formatter.capitalizeFirstLetter(text) } as any },
            components: { STErrorsDefault, STNavigationBar },
            directives: { autofocus: {}, tooltip: {} },
        },
    });
    return model;
}

function checkbox(title: string) {
    return page.getByRole('checkbox', { name: new RegExp('^' + title) });
}

function pills() {
    return [...document.querySelectorAll('[data-testid="condition-pill"]')].map(pill => [...pill.querySelectorAll('.text')].map(part => part.textContent!.replace(/\s+/g, ' ').trim()).join(' '));
}

/** Escape goes back one view in the filter sheet, and closes it on the first view. */
async function closeSheet() {
    for (let i = 0; i < 5 && document.querySelector('.st-menu'); i++) {
        await userEvent.keyboard('{Escape}');
        // Wait for the view to slide back or the sheet to close
        await new Promise(resolve => setTimeout(resolve, 400));
    }
    await expect.poll(() => document.querySelector('.st-menu')).toBeNull();
}

async function addCondition(index: number, filterName: string) {
    await page.getByRole('button', { name: 'Voorwaarde' }).nth(index).click();
    await page.getByRole('option', { name: filterName, exact: true }).click();
}

describe('PropertyFilterInput', () => {
    test('shows the conditions of a stored filter as pills and saves nothing before a change', async () => {
        const stored = new PropertyFilter({ $and: [kapoenen, adult] }, { $not: { groupId: { $in: ['givers'] } } });
        const model = await renderInput(stored);

        await expect.element(checkbox('Enkel voor sommige leden')).toBeChecked();
        await expect.element(checkbox('Optioneel')).toBeChecked();
        await expect.element(page.getByRole('combobox', { name: 'Voor wie is dit optioneel?' })).toHaveValue('Some');
        expect(pills()).toEqual(['Leeftijdsgroep is Kapoenen', 'Leeftijd ≥ 18', 'Leeftijdsgroep is Givers']);
        expect(model.value).toBe(stored);
    });

    test('shows a stored “verplicht als” as the opposite conditions of “Voor sommige leden”', async () => {
        await renderInput(new PropertyFilter(null, kapoenen));

        await expect.element(checkbox('Optioneel')).toBeChecked();
        expect(pills()).toEqual(['Leeftijdsgroep is niet Kapoenen']);
    });

    test('adds a condition with the compact filter sheet', async () => {
        const model = await renderInput(PropertyFilter.createDefault());

        await checkbox('Enkel voor sommige leden').click();
        await addCondition(0, 'Leeftijdsgroep');
        await page.getByRole('option', { name: 'Kapoenen' }).click();

        await expect.poll(() => model.value?.enabledWhen).toEqual(kapoenen);
        await expect.poll(pills).toEqual(['Leeftijdsgroep is Kapoenen']);
    });

    test('adds a question of a questionnaire through the questionnaire', async () => {
        const model = await renderInput(PropertyFilter.createDefault());

        await checkbox('Enkel voor sommige leden').click();
        await addCondition(0, 'Medische fiche');
        await expect.element(page.getByRole('heading', { name: 'Medische fiche' }), { timeout: 5000 }).toBeVisible();
        await page.getByRole('option', { name: 'Allergieën', exact: true }).click();
        await page.getByRole('option', { name: 'Selecteer Aangevinkt', exact: true }).click();

        await expect.poll(() => model.value?.enabledWhen).toEqual({ recordAnswers: { [allergies.id]: { selected: { $in: [true] } } } });
        await expect.poll(() => document.querySelector('[data-testid="condition-pill"] .muted')?.textContent?.trim()).toBe('Medische fiche ›');
    });

    test('combines the conditions with “of” and removes a condition', async () => {
        const model = await renderInput(new PropertyFilter({ $and: [kapoenen, adult] }, {}));

        await page.getByRole('combobox', { name: 'Combineer de voorwaarden met' }).selectOptions('or');
        await expect.poll(() => model.value?.enabledWhen).toEqual({ $or: [kapoenen, adult] });

        await page.getByRole('button', { name: 'Leeftijd verwijderen' }).click();
        await expect.poll(() => model.value?.enabledWhen).toEqual(kapoenen);

        // Without conditions, it is asked for everyone again
        await page.getByRole('button', { name: 'Leeftijdsgroep verwijderen' }).click();
        await expect.poll(() => model.value?.enabledWhen).toBeNull();
        await expect.element(checkbox('Enkel voor sommige leden')).toBeChecked();
    });

    test('keeps a filter group with one condition once its popover closes, and adds a condition next to it', async () => {
        const welpen = { groupId: { $in: ['welpen'] } };
        const model = await renderInput(new PropertyFilter({ $and: [adult, { $or: [kapoenen, welpen] }] }, {}));
        expect(pills()).toEqual(['Leeftijd ≥ 18', 'of Leeftijdsgroep is Kapoenen of Leeftijdsgroep is Welpen']);

        await page.getByRole('button', { name: 'Leeftijdsgroep is Kapoenen of Leeftijdsgroep is Welpen' }).click();
        await page.getByTestId('condition-pill').nth(3).getByRole('button', { name: 'Leeftijdsgroep verwijderen' }).click();
        await userEvent.keyboard('{Escape}');
        // With one condition, the group pill shows no en/of
        await expect.poll(pills).toEqual(['Leeftijd ≥ 18', 'Leeftijdsgroep is Kapoenen']);

        await addCondition(0, 'Leeftijdsgroep');
        await page.getByRole('option', { name: 'Givers' }).click();
        await closeSheet();

        await expect.poll(pills).toEqual(['Leeftijd ≥ 18', 'Leeftijdsgroep is Kapoenen', 'Leeftijdsgroep is Givers']);
        expect(model.value?.enabledWhen).toEqual({ $and: [adult, kapoenen, { groupId: { $in: ['givers'] } }] });
    });

    test('edits a condition in the compact filter sheet when its pill is clicked', async () => {
        const model = await renderInput(new PropertyFilter(adult, {}));

        await page.getByRole('button', { name: '18' }).click();
        const field = page.getByRole('textbox', { name: 'Leeftijd' });
        await field.clear();
        await field.fill('16');
        await page.getByRole('button', { name: 'Toepassen' }).click();

        await expect.poll(() => model.value?.enabledWhen).toEqual({ age: { $gte: 16 } });
    });

    test('makes it optional for everyone, for some members, or required again with “Voor niemand”', async () => {
        const model = await renderInput(PropertyFilter.createDefault());

        await checkbox('Optioneel').click();
        await expect.poll(() => model.value?.requiredWhen).toBeNull();

        const dropdown = page.getByRole('combobox', { name: 'Voor wie is dit optioneel?' });
        await dropdown.selectOptions('Some');
        await addCondition(0, 'Leeftijdsgroep');
        await page.getByRole('option', { name: 'Kapoenen' }).click();
        await expect.poll(() => model.value?.requiredWhen).toEqual({ $not: kapoenen });

        await closeSheet();
        await dropdown.selectOptions('Nobody');
        await expect.poll(() => model.value?.requiredWhen).toEqual({});
        await expect.element(checkbox('Optioneel')).not.toBeChecked();
    });

    test('does not show Optioneel without allowOptional and keeps requiredWhen', async () => {
        const model = await renderInput(new PropertyFilter(null, null), { allowOptional: false });

        await expect.element(checkbox('Enkel voor sommige leden')).toBeVisible();
        expect(checkbox('Optioneel').query()).toBeNull();

        await checkbox('Enkel voor sommige leden').click();
        await addCondition(0, 'Leeftijdsgroep');
        await page.getByRole('option', { name: 'Kapoenen' }).click();
        await expect.poll(() => model.value).toEqual(new PropertyFilter(kapoenen, null));
    });

    test('only changes the standard setting after “Afwijken van de standaardinstelling”', async () => {
        const standard = new PropertyFilter(adult, null);
        const model = await renderInput(null, { defaultConfiguration: standard });

        await expect.element(checkbox('Enkel voor sommige leden')).toBeDisabled();
        await expect.element(checkbox('Enkel voor sommige leden')).toBeChecked();
        await expect.element(checkbox('Optioneel')).toBeDisabled();
        await expect.element(page.getByTestId('property-filter-pills')).toBeVisible();

        await checkbox('Afwijken van de standaardinstelling').click();
        await expect.poll(() => model.value).toEqual(standard);
        await expect.element(checkbox('Optioneel')).toBeEnabled();

        await checkbox('Afwijken van de standaardinstelling').click();
        await expect.poll(() => model.value).toBeNull();
    });

    test('shows the standard setting once: the read-only pills hide while deviating, because the conditions start from it', async () => {
        await renderInput(null, { defaultConfiguration: new PropertyFilter(adult, null) });
        expect(pills()).toEqual([]);

        await checkbox('Afwijken van de standaardinstelling').click();
        await expect.poll(pills).toEqual(['Leeftijd ≥ 18']);
        expect(page.getByTestId('property-filter-pills').query()).toBeNull();
    });

    test('keeps showing the standard setting for a stored deviation with other conditions, because the standard still applies', async () => {
        await renderInput(new PropertyFilter(kapoenen, null), { defaultConfiguration: new PropertyFilter(adult, null) });

        expect(pills()).toEqual(['Leeftijdsgroep is Kapoenen']);
        await expect.element(page.getByTestId('property-filter-pills')).toBeVisible();
    });

    test('refuses to save “Enkel voor sommige leden” without conditions, with the error at the checkbox', async () => {
        const validator = new Validator();
        await renderInput(PropertyFilter.createDefault(), { validator });

        await checkbox('Enkel voor sommige leden').click();
        expect(await validator.validate()).toBe(false);
        await expect.element(page.getByText('Voeg minstens één voorwaarde toe of vink dit uit.')).toBeVisible();

        // The error disappears once it is fixed
        await checkbox('Enkel voor sommige leden').click();
        await expect.poll(() => page.getByText('Voeg minstens één voorwaarde toe of vink dit uit.').query()).toBeNull();
        expect(await validator.validate()).toBe(true);
    });

    test('refuses to save “Optioneel – Voor sommige leden” without conditions', async () => {
        const validator = new Validator();
        await renderInput(PropertyFilter.createDefault(), { validator });

        await checkbox('Optioneel').click();
        await page.getByRole('combobox', { name: 'Voor wie is dit optioneel?' }).selectOptions('Some');
        expect(await validator.validate()).toBe(false);
        await expect.element(page.getByText('Voeg minstens één voorwaarde toe of vink dit uit.')).toBeVisible();

        await addCondition(0, 'Leeftijdsgroep');
        await page.getByRole('option', { name: 'Kapoenen' }).click();
        await closeSheet();
        expect(await validator.validate()).toBe(true);
    });

    test('does not validate the checkboxes while the standard setting applies', async () => {
        const validator = new Validator();
        await renderInput(null, { defaultConfiguration: new PropertyFilter(adult, null), validator });

        expect(await validator.validate()).toBe(true);
    });
});
