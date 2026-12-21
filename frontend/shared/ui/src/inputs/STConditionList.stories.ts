import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import { givers, jins, welpen } from '../../tests/sampleImages.ts';
import STThumbnail from '../typography/STThumbnail.vue';
import STThumbnailStack from '../typography/STThumbnailStack.vue';
import type { ConditionMode } from './ConditionList.ts';
import type { FilterPillCondition } from './FilterPill.ts';
import STConditionList from './STConditionList.vue';
import STFilterPill from './STFilterPill.vue';

const meta = {
    title: 'Inputs/STConditionList',
    component: STConditionList,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Gebruik STConditionList voor de voorwaarden van een relatie of filtergroep: één [STFilterPill](/docs/inputs-stfilterpill--docs) per voorwaarde. De lijst kent geen filters: ze krijgt pills en geeft events.',
                    '',
                    '- De eerste voorwaarde heeft geen verbindingswoord. Voor de tweede staat de keuzelijst **en/of** (`v-model:mode`, `and` of `or`) die voor de hele groep geldt; de volgende herhalen enkel het woord. Wie en en of wil mengen, maakt een subgroep: een filtergroep-pill.',
                    '- De knop achteraan geeft `add`: open het filtervenster onder `event.currentTarget`. De tekst is standaard “Filter”; zet `add-label` op “Voorwaarde” bij vragenlijsten.',
                    '- `empty-hint` staat boven de knop zolang er geen voorwaarden zijn, zoals bij een nieuwe filtergroep.',
                    '- De lijst kiest de maat en breedte van haar pills, tenzij een pill zelf `size` of `width` krijgt. Geef met `label` een toegankelijke naam, zoals de titel van de view.',
                    '',
                    'Varianten:',
                    '',
                    '- `popover` (standaard): in het venster van een relatie of filtergroep, één voorwaarde per rij. Het woord staat ook voor **+ Filter**. Het venster tekent de rand en schaduw, de lijst de ruimte erbinnen.',
                    '- `embedded`: in een pagina, zoals bij vragenlijsten. Zonder rand, de pills naast elkaar zoals onder de zoekbalk, de eerste links uitgelijnd. Op een smartphone op volle breedte onder elkaar, met het woord vooraan op dezelfde lijn.',
                    '- `list`: de actieve filters op een smartphone. Brede pills onder elkaar zonder en/of: gebruik deze variant enkel als alle voorwaarden moeten kloppen (en). De titel en **Wissen** staan in de view eromheen (STTitle met een STButton).',
                    '',
                    '```vue',
                    '<STConditionList v-model:mode="mode" variant="embedded" :add-label="$t(\'Voorwaarde\')" @add="addCondition">',
                    '    <STFilterPill v-for="pill in pills" :key="pill.id" v-bind="pill" @click="(segment, event) => edit(pill, segment, event)" @remove="remove(pill)" />',
                    '</STConditionList>',
                    '```',
                ].join('\n'),
            },
        },
    },
} satisfies Meta<typeof STConditionList>;

export default meta;
type Story = StoryObj<typeof meta>;

type Pill = {
    id: number;
    icon?: string;
    namePrefix?: string;
    name?: string;
    operator?: string;
    value?: string;
    conditions?: FilterPillCondition[];
    connector?: string;
    images?: string[];
};

const ageGroup: Pill = { id: 1, icon: 'group', name: 'Leeftijdsgroep', operator: 'is', value: 'Givers, Jins', images: [givers, jins] };
const age: Pill = { id: 2, icon: 'history', name: 'Leeftijd', operator: '≥', value: '18' };
const allergies: Pill = { id: 3, icon: 'check-box', namePrefix: 'Medische fiche', name: 'Allergieën', operator: 'is', value: 'Aangevinkt' };
const balance: Pill = { id: 4, icon: 'card', name: 'Openstaand bedrag', operator: '>', value: '€ 0,00' };
const subgroup: Pill = { id: 5, connector: 'en', conditions: [{ name: 'Ontbrekende gegevens', operator: 'is', value: 'Noodcontact' }, { name: 'leeftijd', operator: '≥', value: '14' }] };
const longQuestion: Pill = { id: 6, icon: 'check-box', namePrefix: 'Toestemmingen en verklaringen', name: 'Mogen we foto’s van je kind publiceren op onze website en sociale media?', operator: 'is', value: 'Niet aangevinkt' };
const longValue: Pill = { id: 7, icon: 'group', name: 'Leeftijdsgroep', operator: 'is niet', value: 'Kapoenen, Welpen, Jonggivers, Givers, Jins, Leiding en Vrijwilligers' };

const one = [ageGroup];
const four = [ageGroup, age, allergies, balance];
const withSubgroup = [ageGroup, balance, subgroup];
const long = [longQuestion, longValue, age];
const none: Pill[] = [];

// Stands in for the popover that presents the list in the app
const popoverFrame = { width: 'fit-content', maxWidth: '560px', border: '1px solid rgba(0, 0, 0, 0.1)', borderRadius: '12px' };

function listStory(pills: Pill[], options: { variant: 'popover' | 'embedded' | 'list'; addLabel?: string; mode?: ConditionMode; emptyHint?: string }) {
    return () => ({
        components: { STConditionList, STFilterPill, STThumbnail, STThumbnailStack },
        setup: () => {
            const list = ref(pills.map(pill => ({ ...pill })));
            const mode = ref<ConditionMode>(options.mode ?? 'and');
            const added = ref(0);
            return {
                list,
                mode,
                added,
                options,
                popoverFrame,
                remove: (id: number) => {
                    list.value = list.value.filter(pill => pill.id !== id);
                },
            };
        },
        template: `
            <div :style="options.variant === 'popover' ? popoverFrame : undefined">
                <STConditionList v-model:mode="mode" :variant="options.variant" :add-label="options.addLabel" :empty-hint="options.emptyHint" @add="added++">
                    <STFilterPill
                        v-for="pill in list"
                        :key="pill.id"
                        :icon="pill.icon"
                        :name-prefix="pill.namePrefix"
                        :name="pill.name"
                        :operator="pill.operator"
                        :value="pill.value"
                        :conditions="pill.conditions"
                        :connector="pill.connector"
                        @remove="remove(pill.id)"
                    >
                        <template v-if="pill.images" #value-prefix>
                            <STThumbnailStack size="small">
                                <STThumbnail v-for="image in pill.images" :key="image" :src="image" />
                            </STThumbnailStack>
                        </template>
                    </STFilterPill>
                </STConditionList>
            </div>`,
    });
}

const phone = { viewport: { value: 'phone' } };

export const PopoverOne: Story = {
    name: 'Popover · one condition',
    render: listStory(one, { variant: 'popover' }),
};

export const PopoverFour: Story = {
    name: 'Popover · four conditions',
    render: listStory(four, { variant: 'popover', mode: 'or' }),
};

export const PopoverSubgroup: Story = {
    name: 'Popover · with a subgroup',
    render: listStory(withSubgroup, { variant: 'popover', mode: 'or' }),
};

export const PopoverLong: Story = {
    name: 'Popover · long names',
    render: listStory(long, { variant: 'popover' }),
};

export const PopoverEmpty: Story = {
    name: 'Popover · no conditions',
    render: listStory(none, { variant: 'popover' }),
};

export const PopoverEmptyWithHint: Story = {
    name: 'Popover · no conditions, with a hint',
    render: listStory(none, { variant: 'popover', emptyHint: 'Voeg voorwaarden toe die je met en/of combineert' }),
};

export const PopoverPhone: Story = {
    name: 'Popover on a phone · four conditions',
    globals: phone,
    render: listStory(four, { variant: 'popover', mode: 'or' }),
};

export const EmbeddedOne: Story = {
    name: 'Embedded · one condition',
    render: listStory(one, { variant: 'embedded', addLabel: 'Voorwaarde' }),
};

export const EmbeddedFour: Story = {
    name: 'Embedded · four conditions',
    render: listStory(four, { variant: 'embedded', addLabel: 'Voorwaarde' }),
};

export const EmbeddedSubgroup: Story = {
    name: 'Embedded · with a subgroup',
    render: listStory(withSubgroup, { variant: 'embedded', addLabel: 'Voorwaarde', mode: 'or' }),
};

export const EmbeddedLong: Story = {
    name: 'Embedded · long names',
    render: listStory(long, { variant: 'embedded', addLabel: 'Voorwaarde' }),
};

export const EmbeddedEmpty: Story = {
    name: 'Embedded · no conditions',
    render: listStory(none, { variant: 'embedded', addLabel: 'Voorwaarde' }),
};

export const EmbeddedPhoneOne: Story = {
    name: 'Embedded on a phone · one condition',
    globals: phone,
    render: listStory(one, { variant: 'embedded', addLabel: 'Voorwaarde' }),
};

export const EmbeddedPhoneFour: Story = {
    name: 'Embedded on a phone · four conditions',
    globals: phone,
    render: listStory(four, { variant: 'embedded', addLabel: 'Voorwaarde' }),
};

export const EmbeddedPhoneSubgroup: Story = {
    name: 'Embedded on a phone · with a subgroup',
    globals: phone,
    render: listStory(withSubgroup, { variant: 'embedded', addLabel: 'Voorwaarde', mode: 'or' }),
};

export const EmbeddedPhoneLong: Story = {
    name: 'Embedded on a phone · long names',
    globals: phone,
    render: listStory(long, { variant: 'embedded', addLabel: 'Voorwaarde' }),
};

export const ListOne: Story = {
    name: 'List without en/of · one filter',
    globals: phone,
    render: listStory([{ ...ageGroup, value: 'Welpen', images: [welpen] }], { variant: 'list' }),
};

export const ListFour: Story = {
    name: 'List without en/of · four filters',
    globals: phone,
    render: listStory(four, { variant: 'list' }),
};

export const ListSubgroup: Story = {
    name: 'List without en/of · with a filter group',
    globals: phone,
    render: listStory(withSubgroup, { variant: 'list' }),
};

export const ListLong: Story = {
    name: 'List without en/of · long names',
    globals: phone,
    render: listStory(long, { variant: 'list' }),
};

export const ListEmpty: Story = {
    name: 'List without en/of · no filters',
    globals: phone,
    render: listStory(none, { variant: 'list' }),
};
