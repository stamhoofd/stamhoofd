import { ComponentWithProperties, ComponentWithPropertiesInstance, NavigationController, useShow } from '@stamhoofd/browser-navigation';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import type { PropType } from 'vue';
import { computed, defineComponent, markRaw, onMounted, ref } from 'vue';
import type { ExampleFilter, ExampleOperator } from '../../tests/menuExamples.ts';
import { ageGroups, dateOperators, events, menuSurface, numberOperators, orderStatuses, searchFilters, textOperators } from '../../tests/menuExamples.ts';
import { givers, jins } from '../../tests/sampleImages.ts';
import STButton from '../actions/STButton.vue';
import type { ConditionMode } from '../inputs/ConditionList.ts';
import STConditionList from '../inputs/STConditionList.vue';
import STFilterPill from '../inputs/STFilterPill.vue';
import STIcon from '../typography/STIcon.vue';
import STThumbnailStack from '../typography/STThumbnailStack.vue';
import STThumbnail from '../typography/STThumbnail.vue';
import STMenu from './STMenu.vue';
import STMenuField from './STMenuField.vue';
import STMenuItem from './STMenuItem.vue';
import STMenuSearch from './STMenuSearch.vue';
import STMenuSection from './STMenuSection.vue';

/** Presses keys in the focused element once the menu selected its first item, to show the selection at another place. */
function usePresses(presses: () => string[] | undefined) {
    onMounted(() => {
        setTimeout(() => {
            for (const key of presses() ?? []) {
                document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
            }
        }, 50);
    });
}

const FilterList = defineComponent({
    components: { STMenu, STMenuSearch, STMenuSection, STMenuItem },
    props: {
        search: { type: String, default: '' },
        presses: { type: Array as PropType<string[]>, default: undefined },
    },
    emits: ['open'],
    setup(props) {
        const query = ref(props.search);
        usePresses(() => props.presses);
        return { query, sections: computed(() => searchFilters(query.value)) };
    },
    template: `
        <STMenu label="Filters">
            <template #prefix>
                <STMenuSearch v-model="query" placeholder="Filter op…" />
            </template>
            <STMenuSection v-for="section of sections" :key="section.title ?? section.filters[0].label" :title="section.title">
                <STMenuItem
                    v-for="filter of section.filters"
                    :key="filter.label"
                    :label="filter.label"
                    :icon="filter.icon"
                    :highlight="query"
                    arrow
                    @click="$emit('open', filter)"
                />
            </STMenuSection>
        </STMenu>`,
});

const ChoiceList = defineComponent({
    components: { STMenu, STMenuSearch, STMenuItem, STThumbnail },
    props: {
        title: { type: String, default: 'Leeftijdsgroep' },
        selected: { type: Array as PropType<string[]>, default: () => ['kapoenen'] },
        search: { type: String, default: '' },
        presses: { type: Array as PropType<string[]>, default: undefined },
    },
    setup(props) {
        const query = ref(props.search);
        const checked = ref(new Set(props.selected));
        const options = computed(() => ageGroups.filter(group => group.name.toLocaleLowerCase().includes(query.value.trim().toLocaleLowerCase())));
        function toggle(id: string) {
            if (!checked.value.delete(id)) {
                checked.value.add(id);
            }
            checked.value = new Set(checked.value);
        }
        usePresses(() => props.presses);
        return { query, checked, options, toggle };
    },
    template: `
        <STMenu :title="title">
            <template #prefix>
                <STMenuSearch v-model="query" />
            </template>
            <STMenuItem
                v-for="option of options"
                :key="option.id"
                :label="option.name"
                :highlight="query"
                check="checkbox"
                :checked="checked.has(option.id)"
                :count="option.count"
                @click="toggle(option.id)"
            >
                <template #left>
                    <STThumbnail :src="option.image" larger-on-touch />
                </template>
            </STMenuItem>
        </STMenu>`,
});

const InputWithOperators = defineComponent({
    components: { STMenu, STMenuField, STMenuItem },
    props: {
        title: { type: String, required: true },
        value: { type: String, default: '' },
        operators: { type: Array as PropType<ExampleOperator[]>, required: true },
        operator: { type: String, required: true },
        inputmode: { type: String as PropType<'text' | 'numeric' | 'decimal'>, default: 'text' },
        presses: { type: Array as PropType<string[]>, default: undefined },
    },
    emits: ['apply'],
    setup(props, { emit }) {
        const input = ref(props.value);
        const checked = ref(props.operator);
        const withoutValue = computed(() => !!props.operators.find(operator => operator.id === checked.value)?.withoutValue);
        usePresses(() => props.presses);
        return {
            input,
            checked,
            withoutValue,
            apply: () => emit('apply', { operator: checked.value, value: input.value }),
        };
    },
    template: `
        <STMenu :title="title" submit-label="Toepassen" @submit="apply">
            <template v-if="!withoutValue" #prefix>
                <STMenuField v-model="input" :label="title" :inputmode="inputmode" />
            </template>
            <STMenuItem
                v-for="operator of operators"
                :key="operator.id"
                :label="operator.label"
                check="checkmark"
                :checked="checked === operator.id"
                @click="checked = operator.id"
            />
        </STMenu>`,
});

/** Shows a view as the second view of a navigation controller, so its header has a back arrow. */
function inNavigation(component: object, properties: Record<string, unknown> = {}) {
    const placeholder = defineComponent({ template: '<div />' });
    return markRaw(new ComponentWithProperties(NavigationController, {
        initialComponents: [new ComponentWithProperties(placeholder), new ComponentWithProperties(component, properties)],
    }));
}

const meta = {
    title: 'Overlays/STMenu',
    component: STMenu,
    tags: ['autodocs'],
    decorators: [menuSurface],
    parameters: {
        layout: 'fullscreen',
        docs: {
            description: {
                component: [
                    'Een compacte view in een `presentPositionableSheet`, die eruitziet als een contextmenu: smal, weinig padding en rijen van 32 px (44 px op een touchscreen), met dezelfde marges en afronding als een contextmenu. In plaats van een submenu ernaast schuift een keuze het hele venster door naar de volgende view in dezelfde `NavigationController`. Het compacte filtervenster gebruikt dit.',
                    '',
                    '- `title` toont een kleine kop. Is er een view om naar terug te gaan, dan staat er een terugpijl voor de titel; anders het `icon`.',
                    '- In `#prefix` staat een [STMenuSearch](/docs/overlays-stmenusearch--docs) of een [STMenuField](/docs/overlays-stmenufield--docs). Dat deel scrolt niet mee.',
                    '- In `#list-prefix` staat inhoud die geen rij is, zoals een [STConditionList](/docs/inputs-stconditionlist--docs). Die scrolt mee met de rijen eronder, terwijl de kop en de knop blijven staan.',
                    '- `width="wide"` maakt de view breder dan de andere views in een positionable sheet: 400 px als daar plaats voor is, zoals voor een lijst filterpills. In een bottom sheet is het menu altijd volledig breed.',
                    '- `spacing="large"` geeft meer ruimte rond de rijen en rond een titel zonder terugpijl of icoon, zoals voor een menu met velden boven de lijst.',
                    '- De rijen zijn [STMenuItem](/docs/overlays-stmenuitem--docs), eventueel in een [STMenuSection](/docs/overlays-stmenusection--docs).',
                    '- `submitLabel` toont een primaire knop onder de lijst en stuurt `submit`.',
                    '- Zonder `title` geeft `label` de lijst een toegankelijke naam.',
                    '- `loading` toont een spinner onder de rijen in plaats van \'Geen resultaten\', en stuurt `reach-end` (`true`/`false`) wanneer die spinner in of uit beeld scrolt, om de volgende pagina te laden.',
                    '- `emptyText` vervangt \'Geen resultaten\' als er geen rijen zijn, bv. als er nog niets is om uit te kiezen.',
                    '',
                    '### Toetsenbord',
                    '',
                    'De toetsen werken in het zoek- of invoerveld en in de lijst; knoppen zoals de terugpijl en Toepassen behandelen hun eigen toetsen. De focus blijft in het zoekveld; pijltjes verplaatsen de grijze selectie, Enter klikt op de geselecteerde rij en spatie ook. Na een zoekopdracht vinkt spatie de geselecteerde rij aan, behalve als een rij na de zoekopdracht verdergaat met een spatie (\'jong\' voor \'Jong Givers\'). Met een zoekveld is er altijd een rij geselecteerd, zodat Enter meteen het eerste resultaat opent. Die rij krijgt pas een grijze achtergrond na een pijltje, typen op een hardwaretoetsenbord of de muis, zoals `:focus-visible`: op een touchscreen is zonder toetsenbord geen rij gemarkeerd. Na Enter toont de volgende view meteen de geselecteerde rij. Met een invoerveld vormen het veld en de rijen één lijst: pijl omlaag verlaat het veld, pijl omhoog vanaf de eerste rij zet de focus terug in het veld, en Enter in het veld of op een rij met een vinkje die al aangevinkt is stuurt `submit`. Een klik op een rij met een vinkje die al aangevinkt is, stuurt ook `submit`. Typen terwijl een rij geselecteerd is, gaat verder in het invoerveld. Is er een view om naar terug te gaan, dan gaat Escape terug, en Backspace ook als het zoek- of invoerveld leeg is. Een zoekopdracht wist Escape eerst. In de eerste view sluit Escape het venster. Terug in een view is de rij geselecteerd die de volgende view opende; geef rijen een `value` als de lijst ondertussen opnieuw rendert. Er staan geen toetsenbordhints in beeld.',
                    '',
                    '```vue',
                    '<STMenu :title="$t(\'Leeftijdsgroep\')">',
                    '    <template #prefix>',
                    '        <STMenuSearch v-model="search" />',
                    '    </template>',
                    '    <STMenuItem v-for="group of groups" :key="group.id" :label="group.name" check="checkbox" :checked="isChecked(group)" :count="group.count" @click="toggle(group)">',
                    '        <template #left>',
                    '            <STThumbnail :src="group.squarePhotoUrl" larger-on-touch />',
                    '        </template>',
                    '    </STMenuItem>',
                    '</STMenu>',
                    '```',
                ].join('\n'),
            },
        },
    },
} satisfies Meta<typeof STMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Filters: Story = {
    name: 'List with sections',
    render: () => ({ components: { FilterList }, template: '<FilterList />' }),
};

export const Search: Story = {
    name: 'Search with highlight',
    render: () => ({ components: { FilterList }, template: '<FilterList search="leef" />' }),
};

export const EmptySearch: Story = {
    name: 'Search without results',
    render: () => ({ components: { FilterList }, template: '<FilterList search="lidnummer" />' }),
};

export const Choices: Story = {
    name: 'Choices with images and counts',
    render: () => ({
        components: { ComponentWithPropertiesInstance },
        setup: () => ({ component: inNavigation(ChoiceList, { selected: ['kapoenen', 'welpen'] }) }),
        template: '<ComponentWithPropertiesInstance :component="component" />',
    }),
};

export const ChoicesWithoutBack: Story = {
    name: 'Choices with icon instead of back arrow',
    render: () => ({
        components: { STMenu, STMenuSearch, STMenuItem, STThumbnail },
        setup: () => ({ groups: ageGroups, checked: ref(new Set(['jonggivers'])) }),
        template: `
            <STMenu title="Leeftijdsgroep" icon="group">
                <template #prefix>
                    <STMenuSearch />
                </template>
                <STMenuItem v-for="group of groups" :key="group.id" :label="group.name" check="checkbox" :checked="checked.has(group.id)" :count="group.count" @click="checked.has(group.id) ? checked.delete(group.id) : checked.add(group.id)">
                    <template #left>
                        <STThumbnail :src="group.image" larger-on-touch />
                    </template>
                </STMenuItem>
            </STMenu>`,
    }),
};

export const ChoicesWithIcons: Story = {
    name: 'Choices with value icons',
    render: () => ({
        components: { STMenu, STMenuSearch, STMenuItem, STIcon },
        setup: () => ({ statuses: orderStatuses, checked: ref(new Set(['created', 'prepared'])) }),
        template: `
            <STMenu title="Status" icon="flag">
                <template #prefix>
                    <STMenuSearch />
                </template>
                <STMenuItem
                    v-for="status of statuses"
                    :key="status.id"
                    :label="status.name"
                    check="checkbox"
                    :checked="checked.has(status.id)"
                    :count="status.count"
                    @click="checked.has(status.id) ? checked.delete(status.id) : checked.add(status.id)"
                >
                    <template #left>
                        <STIcon :name="status.icon" :variant="status.variant" size="small" />
                    </template>
                </STMenuItem>
            </STMenu>`,
    }),
};

export const ChoicesWithDescriptions: Story = {
    name: 'Choices with a description',
    render: () => ({
        components: { STMenu, STMenuSearch, STMenuItem },
        setup: () => ({ events, checked: ref(new Set(['weekend-2'])) }),
        template: `
            <STMenu title="Activiteit" icon="event">
                <template #prefix>
                    <STMenuSearch />
                </template>
                <STMenuItem
                    v-for="event of events"
                    :key="event.id"
                    :label="event.name"
                    :description="event.description"
                    check="checkbox"
                    :checked="checked.has(event.id)"
                    @click="checked.has(event.id) ? checked.delete(event.id) : checked.add(event.id)"
                />
            </STMenu>`,
    }),
};

export const ChoicesLoading: Story = {
    name: 'Choices loading the next page',
    render: () => ({
        components: { STMenu, STMenuSearch, STMenuItem, STThumbnail },
        setup: () => ({ groups: ageGroups.slice(0, 3) }),
        template: `
            <STMenu title="Leeftijdsgroep" icon="group" loading>
                <template #prefix>
                    <STMenuSearch />
                </template>
                <STMenuItem v-for="group of groups" :key="group.id" :label="group.name" check="checkbox" :count="group.count">
                    <template #left>
                        <STThumbnail :src="group.image" larger-on-touch />
                    </template>
                </STMenuItem>
            </STMenu>`,
    }),
};

export const SearchLoading: Story = {
    name: 'Search while the first results load',
    render: () => ({
        components: { STMenu, STMenuSearch },
        template: `
            <STMenu title="Activiteit" icon="event" loading>
                <template #prefix>
                    <STMenuSearch model-value="kamp" />
                </template>
            </STMenu>`,
    }),
};

export const NumberValue: Story = {
    name: 'Number',
    render: () => ({
        components: { ComponentWithPropertiesInstance },
        setup: () => ({ component: inNavigation(InputWithOperators, { title: 'Leeftijd', value: '7', operators: numberOperators, operator: 'gte', inputmode: 'numeric' }) }),
        template: '<ComponentWithPropertiesInstance :component="component" />',
    }),
};

export const DateValue: Story = {
    name: 'Date',
    render: () => ({
        components: { ComponentWithPropertiesInstance },
        setup: () => ({ component: inNavigation(InputWithOperators, { title: 'Geboortedatum', value: '01/01/2017', operators: dateOperators, operator: 'gt' }) }),
        template: '<ComponentWithPropertiesInstance :component="component" />',
    }),
};

export const TextValue: Story = {
    name: 'Text',
    render: () => ({
        components: { ComponentWithPropertiesInstance },
        setup: () => ({ component: inNavigation(InputWithOperators, { title: 'Naam', value: 'Peeters', operators: textOperators, operator: 'contains' }) }),
        template: '<ComponentWithPropertiesInstance :component="component" />',
    }),
};

export const TextOperatorWithoutValue: Story = {
    name: 'Text, operator without a value',
    render: () => ({
        components: { ComponentWithPropertiesInstance },
        setup: () => ({ component: inNavigation(InputWithOperators, { title: 'Naam', operators: textOperators, operator: 'empty' }) }),
        template: '<ComponentWithPropertiesInstance :component="component" />',
    }),
};

export const KeyboardSelectionInList: Story = {
    name: 'Keyboard: selection further down the list',
    render: () => ({ components: { FilterList }, template: `<FilterList :presses="['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown']" />` }),
};

export const KeyboardSelectionInChoices: Story = {
    name: 'Keyboard: selection on a choice',
    render: () => ({ components: { ChoiceList }, template: `<ChoiceList :presses="['ArrowDown', 'ArrowDown']" />` }),
};

export const KeyboardSelectionOnOperator: Story = {
    name: 'Keyboard: selection on an operator',
    render: () => ({
        components: { InputWithOperators },
        setup: () => ({ operators: numberOperators }),
        template: `<InputWithOperators title="Leeftijd" value="7" :operators="operators" operator="gte" inputmode="numeric" :presses="['ArrowDown', 'ArrowDown', 'ArrowDown']" />`,
    }),
};

export const PhoneChoices: Story = {
    name: 'Phone: choices with long names',
    parameters: { fullWidth: true },
    globals: { viewport: { value: 'phone' } },
    render: () => ({
        components: { STMenu, STMenuSearch, STMenuItem, STThumbnail },
        setup: () => ({
            groups: [...ageGroups, { id: 'long', name: 'Leiding en begeleiding van de jongste leeftijdsgroepen', image: ageGroups[0].image, count: 1280 }],
            checked: ref(new Set(['kapoenen'])),
        }),
        template: `
            <STMenu title="Standaard leeftijdsgroep van een inschrijving in het huidige werkjaar">
                <template #prefix>
                    <STMenuSearch />
                </template>
                <STMenuItem v-for="group of groups" :key="group.id" :label="group.name" check="checkbox" :checked="checked.has(group.id)" :count="group.count" @click="checked.has(group.id) ? checked.delete(group.id) : checked.add(group.id)">
                    <template #left>
                        <STThumbnail :src="group.image" larger-on-touch />
                    </template>
                </STMenuItem>
            </STMenu>`,
    }),
};

export const PhoneNumber: Story = {
    name: 'Phone: number',
    parameters: { fullWidth: true },
    globals: { viewport: { value: 'phone' } },
    render: () => ({
        components: { InputWithOperators },
        setup: () => ({ operators: numberOperators }),
        template: '<InputWithOperators title="Openstaand bedrag" value="1250,50" :operators="operators" operator="gt" inputmode="decimal" />',
    }),
};

const conditionPills = [
    { icon: 'group', name: 'Leeftijdsgroep', operator: 'is', value: 'Givers, Jins', images: [givers, jins] },
    { icon: 'history', name: 'Leeftijd', operator: '≥', value: '18' },
    { icon: 'location', name: 'Gemeente', operator: 'bevat', value: 'Antwerpen' },
    { icon: 'check-box', namePrefix: 'Medische fiche', name: 'Allergieën', operator: 'is', value: 'Aangevinkt' },
    { icon: 'calendar', name: 'Inschrijvingsdatum', operator: 'na', value: '1 september 2026' },
    { icon: 'email', name: 'E-mailadres', operator: 'eindigt op', value: '@stamhoofd.be' },
    { icon: 'flag', name: 'Status', operator: 'is', value: 'Betaald' },
    { icon: 'history', name: 'Leeftijd', operator: '<', value: '26' },
    { icon: 'location', name: 'Postcode', operator: 'begint met', value: '20' },
    { icon: 'calendar', name: 'Geboortedatum', operator: 'voor', value: '1 januari 2010' },
].map((pill, index) => ({ id: index, ...pill }));

const GroupConditions = defineComponent({
    components: { STMenu, STConditionList, STFilterPill, STThumbnail, STThumbnailStack },
    setup() {
        return { mode: ref<ConditionMode>('or'), pills: conditionPills };
    },
    template: `
        <STMenu title="Filtergroep" width="wide" submit-label="Toepassen">
            <template #list-prefix>
                <STConditionList v-model:mode="mode" label="Filtergroep">
                    <STFilterPill
                        v-for="pill of pills"
                        :key="pill.id"
                        :icon="pill.icon"
                        :name-prefix="pill.namePrefix"
                        :name="pill.name"
                        :operator="pill.operator"
                        :value="pill.value"
                    >
                        <template v-if="pill.images" #value-prefix>
                            <STThumbnailStack size="small">
                                <STThumbnail v-for="image in pill.images" :key="image" :src="image" />
                            </STThumbnailStack>
                        </template>
                    </STFilterPill>
                </STConditionList>
            </template>
        </STMenu>`,
});

export const ScrollingContent: Story = {
    name: 'Wide, with content that scrolls',
    render: () => ({
        components: { ComponentWithPropertiesInstance },
        setup: () => ({ component: inNavigation(GroupConditions) }),
        template: '<ComponentWithPropertiesInstance :component="component" />',
    }),
};

export const PhoneScrollingContent: Story = {
    name: 'Phone: wide, with content that scrolls',
    parameters: { fullWidth: true },
    globals: { viewport: { value: 'phone' } },
    render: () => ({
        components: { ComponentWithPropertiesInstance },
        setup: () => ({ component: inNavigation(GroupConditions) }),
        template: '<ComponentWithPropertiesInstance :component="component" />',
    }),
};

const FilterFlow = defineComponent({
    components: { FilterList },
    setup() {
        const show = useShow();
        function open(filter: ExampleFilter) {
            const view = filter.type === 'number'
                ? new ComponentWithProperties(InputWithOperators, { title: filter.label, operators: numberOperators, operator: filter.label === 'Leeftijd' ? 'gte' : 'eq', inputmode: 'numeric' })
                : filter.type === 'date'
                    ? new ComponentWithProperties(InputWithOperators, { title: filter.label, operators: dateOperators, operator: 'gt' })
                    : filter.type === 'text'
                        ? new ComponentWithProperties(InputWithOperators, { title: filter.label, operators: textOperators, operator: 'contains' })
                        : new ComponentWithProperties(ChoiceList, { title: filter.label, selected: [] });
            show({ components: [view], adjustHistory: false }).catch(console.error);
        }
        return { open };
    },
    template: '<FilterList @open="open" />',
});

export const Transition: Story = {
    name: 'Slides to the next view',
    render: () => ({
        components: { ComponentWithPropertiesInstance },
        setup: () => ({ component: markRaw(new ComponentWithProperties(NavigationController, { root: new ComponentWithProperties(FilterFlow) })) }),
        template: '<ComponentWithPropertiesInstance :component="component" />',
    }),
};

/** Small actions below the list instead of a main button. They stay visible while the list scrolls. */
export const FooterActions: Story = {
    render: () => ({
        components: { STMenu, STMenuItem, STButton },
        setup: () => ({ ageGroups }),
        template: `
            <STMenu label="Leeftijdsgroepen">
                <STMenuItem v-for="name of ageGroups" :key="name" :label="name" />
                <template #footer>
                    <STButton variant="text" size="small" icon="add">Nieuwe groep</STButton>
                    <STButton variant="text" size="small">Reset</STButton>
                </template>
            </STMenu>`,
    }),
};
