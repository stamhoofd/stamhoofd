import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import 'virtual:vite-svg-2-webfont.css';
import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { PropertyFilter } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import TestAppWithModalStackComponent from '../../tests/helpers/TestAppWithModalStackComponent.vue';
import STErrorsDefault from '../errors/STErrorsDefault.vue';
import SaveView from '../navigation/SaveView.vue';
import STNavigationBar from '../navigation/STNavigationBar.vue';
import { GroupUIFilterBuilder } from './GroupUIFilter';
import { NumberFilterBuilder } from './NumberUIFilter';
import { getPropertyFilterTexts } from './PropertyFilterTexts';
import PropertyFilterView from './PropertyFilterView.vue';

const age = new NumberFilterBuilder({ key: 'age', name: 'Leeftijd', icon: 'history' });
const builder = new GroupUIFilterBuilder({ builders: [age] });

async function renderView(props: { configuration: PropertyFilter | null; parentConfiguration?: PropertyFilter | null }) {
    await page.viewport(1000, 800);
    const saved: (PropertyFilter | null)[] = [];
    render(TestAppWithModalStackComponent, {
        props: {
            // A test renders the view right away, without loading it asynchronously
            // eslint-disable-next-line stamhoofd/async-component-with-properties
            root: new ComponentWithProperties(PropertyFilterView, {
                title: 'Geboortedatum',
                builder,
                texts: getPropertyFilterTexts('question', 'members'),
                setConfiguration: (configuration: PropertyFilter | null) => saved.push(configuration),
                ...props,
            }),
        },
        global: {
            config: { globalProperties: { $t: (key: string, replacements?: Record<string, string>) => $t(key, replacements), capitalizeFirstLetter: (text: string) => Formatter.capitalizeFirstLetter(text), $isMobile: false, $isPhone: false, $isIOS: false, $isAndroid: false } as any },
            components: { SaveView, STErrorsDefault, STNavigationBar },
            directives: { autofocus: {}, tooltip: {} },
        },
    });
    return saved;
}

describe('PropertyFilterView', () => {
    test('does not save “Enkel voor sommige leden” without conditions', async () => {
        const saved = await renderView({ configuration: PropertyFilter.createDefault() });

        await page.getByRole('checkbox', { name: /^Enkel voor sommige leden/ }).click();
        await page.getByRole('button', { name: 'Opslaan' }).click();

        await expect.element(page.getByText('Voeg minstens één voorwaarde toe of vink dit uit.')).toBeVisible();
        expect(saved).toEqual([]);
    });

    test('explains in one sentence that a deviation only adds to the standard setting, which keeps applying', async () => {
        await renderView({ configuration: new PropertyFilter({ age: { $gte: 12 } }, {}), parentConfiguration: new PropertyFilter({ age: { $gte: 12 } }, {}) });

        await expect.element(page.getByText('Je kan de standaardinstelling enkel uitbreiden: wie de vraag daardoor al krijgt of moet invullen, blijft dat doen.')).toBeVisible();
        expect(page.getByText(/uitbreiding toe op de standaardinstelling/).query()).toBeNull();
    });
});
