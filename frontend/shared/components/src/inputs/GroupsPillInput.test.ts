import '@stamhoofd/scss/components/buttons.scss';
import '@stamhoofd/scss/components/icons.scss';
import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Group, GroupSettings, NamedObject, Organization, Platform, TranslatedString } from '@stamhoofd/structures';
import STBottomSheet from '@stamhoofd/ui/overlays/STBottomSheet.vue';
import { Formatter } from '@stamhoofd/utility';
import { expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-vue';
import { defineComponent, h, ref } from 'vue';
import TestAppWithModalStackComponent from '../../tests/helpers/TestAppWithModalStackComponent.vue';
import STErrorsDefault from '../errors/STErrorsDefault.vue';
import STNavigationBar from '../navigation/STNavigationBar.vue';
import GroupsPillInput from './GroupsPillInput.vue';

const organization = Organization.create({});
const periodId = organization.period.period.id;
const welpen = Group.create({ id: 'welpen', periodId, settings: GroupSettings.create({ name: TranslatedString.create('Welpen') }) });
const oldGroup = NamedObject.create({ id: 'old', name: 'Kapoenen', description: '2020 - 2021' });

vi.mock('../fetchers/useGroupsObjectsFetcher', () => ({
    useGroupsObjectFetcher: () => ({
        fetch: async () => ({ results: [welpen], next: undefined }),
        fetchCount: async () => 1,
    }),
}));
vi.mock('#hooks/networking/useFetchRegistrationPeriods', () => ({ useFetchRegistrationPeriods: () => async () => [] }));

async function renderInput(initial: NamedObject[]) {
    const model = ref(initial);
    const Form = defineComponent({
        setup: () => () => h(GroupsPillInput, { 'modelValue': model.value, 'onUpdate:modelValue': (value: NamedObject[]) => { model.value = value; }, 'defaultPeriodId': periodId }),
    });
    await page.viewport(1000, 800);
    render(TestAppWithModalStackComponent, {
        props: { root: new ComponentWithProperties(Form) },
        global: {
            config: { globalProperties: { $t: (key: string, replacements?: Record<string, string>) => $t(key, replacements), capitalizeFirstLetter: (text: string) => Formatter.capitalizeFirstLetter(text) } as any },
            components: { STErrorsDefault, STNavigationBar },
            directives: { autofocus: {}, tooltip: {} },
            provide: { $context: new SessionContext(organization, Platform.create({})), navigation_bottomSheetSurface: STBottomSheet },
        },
    });
    return model;
}

const pillButton = () => document.querySelector<HTMLElement>('[data-testid="groups-pill"] button');

test('gives the focus to the pill when the menu closes after choosing the first group', async () => {
    const model = await renderInput([]);

    await userEvent.click(page.getByTestId('groups-add'));
    await userEvent.click(page.getByRole('option', { name: 'Welpen' }));
    expect(model.value.map(group => group.id)).toEqual(['welpen']);

    await userEvent.keyboard('{Escape}');
    await expect.poll(() => !!pillButton() && document.activeElement === pillButton()).toBe(true);
});

test('keeps the stored name of a chosen group that the menu did not load', async () => {
    const model = await renderInput([oldGroup]);

    await userEvent.click(pillButton()!);
    await userEvent.click(page.getByRole('option', { name: 'Welpen' }));

    expect(model.value.map(({ id, name, description }) => ({ id, name, description }))).toEqual([
        { id: 'old', name: 'Kapoenen', description: '2020 - 2021' },
        { id: 'welpen', name: 'Welpen', description: '' },
    ]);
});

test('clears the groups with the remove button, which gives the focus to the add button', async () => {
    const model = await renderInput([oldGroup]);

    await userEvent.click(document.querySelector<HTMLElement>('[data-testid="groups-pill"] .remove-segment')!);

    expect(model.value).toEqual([]);
    await expect.poll(() => document.activeElement?.getAttribute('data-testid')).toBe('groups-add');
});
