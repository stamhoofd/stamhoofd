import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import { givers, jins, kapoenen, welpen } from '../../tests/sampleImages.ts';
import STFilterButton from '../actions/STFilterButton.vue';
import type { IconVariant } from '../typography/IconVariant.ts';
import STIcon from '../typography/STIcon.vue';
import STSecondaryText from '../typography/STSecondaryText.vue';
import STTag from '../typography/STTag.vue';
import STThumbnail from '../typography/STThumbnail.vue';
import STThumbnailStack from '../typography/STThumbnailStack.vue';
import type { FilterPillCondition } from './FilterPill.ts';
import STFilterPill from './STFilterPill.vue';
import STFilterPillBar from './STFilterPillBar.vue';
import STFilterPillBarSection from './STFilterPillBarSection.vue';
import STSearchBar from './STSearchBar.vue';

const meta = {
    title: 'Inputs/STFilterPillBar',
    component: STFilterPillBar,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Gebruik STFilterPillBar onder een [STSearchBar](/docs/inputs-stsearchbar--docs) voor de actieve filters: één [STFilterPill](/docs/inputs-stfilterpill--docs) per filter. Toon de balk enkel als er filters zijn.',
                    '',
                    'De pills lopen door op de volgende regel. De knop + volgt de laatste pill en geeft `add`: open het filtervenster onder `event.currentTarget`. **Wissen** staat rechts op de laatste regel, verticaal gecentreerd, en geeft `clear`. Met `:clearable="false"` valt die knop weg.',
                    '',
                    '```vue',
                    '<STFilterPillBar @add="addFilter" @clear="clearFilters">',
                    '    <STFilterPill v-for="pill in pills" :key="pill.id" v-bind="pill" @click="(segment, event) => edit(pill, segment, event)" @remove="remove(pill)" />',
                    '</STFilterPillBar>',
                    '```',
                    '',
                    'Met `readonly` toont de balk enkel de pills, zonder + en **Wissen**: voor de voorwaarden in een lijst, met kleine [STFilterPill](/docs/inputs-stfilterpill--docs)s die je enkel leest. Zet elke zin in een `STFilterPillBarSection`: een grijze [STSecondaryText](/docs/typography-stsecondarytext--docs) met haar pills, of een [STTag](/docs/typography-sttag--docs). Tussen twee zinnen staat meer ruimte dan tussen de pills van één zin.',
                ].join('\n'),
            },
        },
    },
} satisfies Meta<typeof STFilterPillBar>;

export default meta;
type Story = StoryObj<typeof meta>;

type Pill = {
    id: number;
    icon: string;
    name: string;
    operator?: string;
    value?: string;
    conditions?: FilterPillCondition[];
    images?: string[];
    valueIcons?: { name: string; variant: IconVariant }[];
};

const members: Pill[] = [
    { id: 1, icon: 'group', name: 'Leeftijdsgroep', operator: 'is', value: 'Welpen', images: [welpen] },
    { id: 2, icon: 'history', name: 'Leeftijd', operator: '≥', value: '7' },
    { id: 3, icon: 'warning', name: 'Ontbrekende gegevens', operator: 'is', value: 'Adres' },
];

const many: Pill[] = [
    { id: 1, icon: 'flag', name: 'Status', operator: 'is', value: 'Nieuw, In behandeling', valueIcons: [{ name: 'new', variant: 'primary' }, { name: 'clock', variant: 'secondary' }] },
    { id: 2, icon: 'card', name: 'Betaalstatus', operator: 'is', value: 'Nog te betalen', valueIcons: [{ name: 'warning', variant: 'warning' }] },
    { id: 3, icon: 'location', name: 'Methode', operator: 'is', value: 'Afhalen' },
    { id: 4, icon: 'group', name: 'Leeftijdsgroep', operator: 'is', value: 'Kapoenen, Welpen', images: [kapoenen, welpen] },
    { id: 5, icon: 'links', operator: 'Heeft', name: 'historische inschrijving', conditions: [{ name: 'werkjaar', operator: 'is', value: '2025-2026' }, { name: 'leeftijdsgroep', operator: 'is', value: 'Givers' }] },
    { id: 6, icon: 'history', name: 'Leeftijd', operator: '≥', value: '7' },
    { id: 7, icon: 'calendar', name: 'Geboortedatum', operator: 'na', value: '1 januari 2015' },
];

function barStory(pills: Pill[]) {
    return () => ({
        components: { STFilterPillBar, STFilterPill, STIcon, STThumbnail, STThumbnailStack },
        setup: () => {
            const list = ref(pills.map(pill => ({ ...pill })));
            const cleared = ref(false);
            return {
                list,
                cleared,
                remove: (id: number) => {
                    list.value = list.value.filter(pill => pill.id !== id);
                },
                clear: () => {
                    list.value = [];
                    cleared.value = true;
                },
                reset: () => {
                    list.value = pills.map(pill => ({ ...pill }));
                },
            };
        },
        template: `
            <STFilterPillBar v-if="list.length" @clear="clear">
                <STFilterPill
                    v-for="pill in list"
                    :key="pill.id"
                    :icon="pill.icon"
                    :name="pill.name"
                    :operator="pill.operator"
                    :value="pill.value"
                    :conditions="pill.conditions"
                    connector="en"
                    @remove="remove(pill.id)"
                >
                    <template v-if="pill.images || pill.valueIcons" #value-prefix>
                        <STThumbnailStack v-if="pill.images" size="small">
                            <STThumbnail v-for="image in pill.images" :key="image" :src="image" />
                        </STThumbnailStack>
                        <STIcon v-for="icon in pill.valueIcons" :key="icon.name" :name="icon.name" :variant="icon.variant" />
                    </template>
                </STFilterPill>
            </STFilterPillBar>
            <button v-else type="button" @click="reset">Opnieuw</button>`,
    });
}

export const Default: Story = {
    render: barStory(members),
};

export const ManyPills: Story = {
    name: 'Many pills',
    render: barStory(many),
};

export const ManyPillsPhone: Story = {
    name: 'Many pills on a phone',
    globals: { viewport: { value: 'phone' } },
    render: barStory(many),
};

export const BelowSearchBar: Story = {
    name: 'Below a search bar',
    render: () => ({
        components: { STSearchBar, STFilterButton, STFilterPillBar, STFilterPill, STThumbnail },
        setup: () => ({ query: ref(''), welpen }),
        template: `
            <div style="display: grid; gap: 12px">
                <STSearchBar v-model="query">
                    <STFilterButton />
                </STSearchBar>
                <STFilterPillBar>
                    <STFilterPill icon="group" name="Leeftijdsgroep" operator="is" value="Welpen">
                        <template #value-prefix><STThumbnail :src="welpen" size="small" /></template>
                    </STFilterPill>
                    <STFilterPill icon="history" name="Leeftijd" operator="≥" value="7" />
                </STFilterPillBar>
            </div>`,
    }),
};

/** Without “Wissen”, for a short list where every filter has its own ×. */
export const NotClearable: Story = {
    name: 'Without “Wissen”',
    render: () => ({
        components: { STFilterPillBar, STFilterPill },
        template: `
            <STFilterPillBar :clearable="false">
                <STFilterPill icon="calendar" name="Werkjaar" operator="is" value="2026 - 2027" />
            </STFilterPillBar>`,
    }),
};

export const Readonly: Story = {
    name: 'Read-only (lists)',
    render: () => ({
        components: { STFilterPillBar, STFilterPillBarSection, STFilterPill, STSecondaryText, STTag, STThumbnail, STThumbnailStack },
        setup: () => ({ givers, jins }),
        template: `
            <div style="max-width: 420px">
                <STFilterPillBar readonly>
                    <STFilterPillBarSection>
                        <STSecondaryText label="Gevraagd als" />
                        <STFilterPill size="small" readonly icon="history" name="Leeftijd" operator="≥" value="18" />
                        <STFilterPill size="small" readonly icon="group" name="Leeftijdsgroep" operator="is" value="Givers, Jins">
                            <template #value-prefix>
                                <STThumbnailStack size="small">
                                    <STThumbnail :src="givers" />
                                    <STThumbnail :src="jins" />
                                </STThumbnailStack>
                            </template>
                        </STFilterPill>
                    </STFilterPillBarSection>
                    <STFilterPillBarSection>
                        <STSecondaryText label="Optioneel als" />
                        <STFilterPill size="small" readonly icon="check-box" name-prefix="Medische fiche" name="Allergieën" operator="is niet" value="Aangevinkt" />
                    </STFilterPillBarSection>
                    <STFilterPillBarSection>
                        <STTag icon="edit" label="Aangepast vanaf standaardinstelling" />
                    </STFilterPillBarSection>
                </STFilterPillBar>
            </div>`,
    }),
};
