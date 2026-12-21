import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import { givers, jins, kapoenen, welpen } from '../../tests/sampleImages.ts';
import STIcon from '../typography/STIcon.vue';
import STThumbnail from '../typography/STThumbnail.vue';
import STThumbnailStack from '../typography/STThumbnailStack.vue';
import type { FilterPillSegment } from './FilterPill.ts';
import STFilterPill from './STFilterPill.vue';

const meta = {
    title: 'Inputs/STFilterPill',
    component: STFilterPill,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Gebruik STFilterPill voor één actieve filter: onder een zoekbalk in een [STFilterPillBar](/docs/inputs-stfilterpillbar--docs), in het venster van een filtergroep en, enkel om te lezen, in lijsten met voorwaarden.',
                    '',
                    'Een pill heeft vier delen: icoon + naam, operator, waarde en ×. Een klik op een deel geeft `click` met dat deel (`name`, `operator` of `value`); open het venster onder `event.currentTarget` en zet `open` op dat deel zolang het open is. × geeft `remove`.',
                    '',
                    'Enkel een deel met een eigen actie is klikbaar: geef die delen mee in `interactive`, de andere zijn gewone tekst (geen hover, cursor of focus). Een filter heeft bijvoorbeeld `[\'operator\', \'value\']`: de naam kan je niet wijzigen, en de operator enkel als er meer dan één is. Bij een relatie of filtergroep opent de naam de voorwaarden. Zonder `interactive` zijn alle delen klikbaar.',
                    '',
                    'Voor schermlezers heten de knoppen van operator en waarde naar hun eigen tekst (“is”, “Welpen”), met de naam van de filter als beschrijving (`aria-describedby`). × heet “{naam} verwijderen”.',
                    '',
                    '- **Waarden**: zet het icoon of de afbeelding van een waarde in de slot `value-prefix`: een [STIcon](/docs/typography-sticon--docs) met een `variant` voor een status, een [STThumbnailStack](/docs/typography-stthumbnailstack--docs) met [STThumbnail](/docs/typography-stthumbnail--docs) voor afbeeldingen. Iconen krijgen de maat van de pill en staan 2 px uit elkaar. Toon maximaal twee waarden voluit, daarna een aantal (“4 groepen”).',
                    '- **Relatie**: `operator` (“Heeft” of “Heeft geen”), `name` (“historische inschrijving”) en `conditions` in plaats van `value`. Met `conditions` staat de operator vooraan, zodat de pill leest als een zin. De voorwaarden zijn de klikzone `value`.',
                    '- **Filtergroep**: enkel `conditions` en `connector` (“en” of “of”), zonder naam. Een subgroep is één voorwaarde met de naam “(…)”.',
                    '- **Vragen**: `namePrefix` zet de vragenlijst grijs voor de naam (“Medische fiche › Allergieën”).',
                    '- **Maten**: `small` (24 px) met `readonly` in lijsten, `medium` (28 px, standaard) onder een zoekbalk, `large` (40 px) met `width="full"` op een smartphone. Met `width="full"` gaat de extra breedte naar de waarde of de voorwaarden, of naar de naam als er geen waarde is; × blijft even breed.',
                    '- Lange namen en waarden worden afgekort met “…”; de volledige tekst staat in de tooltip. Een korte waarde blijft volledig en de naam krijgt de rest; zijn beide lang, dan delen ze de breedte. Het icoon en de afbeeldingen van de waarden blijven altijd zichtbaar.',
                    '- Bij een relatie met `width="full"` wordt eerst de naam van de relatie korter (tot 3em), daarna de voorwaarden. Bij één voorwaarde wordt daar eerst de naam van de voorwaarde korter (tot ze wegvalt), daarna pas de waarde: “Heeft · huidi… · is Juniors, Vlinders”. Meerdere voorwaarden worden aan het einde afgekort.',
                    '',
                    'De pill kent geen filters: ze krijgt tekst, iconen en events.',
                    '',
                    '```vue',
                    '<STFilterPill icon="group" name="Leeftijdsgroep" operator="is" value="Kapoenen, Welpen" :open="open" @click="openSegment" @remove="removeFilter">',
                    '    <template #value-prefix>',
                    '        <STThumbnailStack size="small">',
                    '            <STThumbnail v-for="group in groups" :key="group.id" :src="group.squarePhotoUrl" />',
                    '        </STThumbnailStack>',
                    '    </template>',
                    '</STFilterPill>',
                    '```',
                ].join('\n'),
            },
        },
    },
    args: {
        icon: 'group',
        name: 'Leeftijdsgroep',
        operator: 'is',
        value: 'Welpen',
    },
} satisfies Meta<typeof STFilterPill>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
    render: args => ({
        components: { STFilterPill, STThumbnail },
        setup: () => ({ args, welpen }),
        template: `
            <STFilterPill v-bind="args">
                <template #value-prefix><STThumbnail :src="welpen" size="small" /></template>
            </STFilterPill>`,
    }),
};

export const Interactive: Story = {
    name: 'Click zones',
    render: args => ({
        components: { STFilterPill, STThumbnail, STThumbnailStack },
        setup: () => {
            const open = ref<FilterPillSegment | null>(null);
            const removed = ref(0);
            return { args, kapoenen, welpen, open, removed, toggle: (segment: FilterPillSegment) => {
                open.value = open.value === segment ? null : segment;
            } };
        },
        template: `
            <div style="display: grid; gap: 12px; justify-items: start; font-size: 14px">
                <STFilterPill v-bind="args" value="Kapoenen, Welpen" :open="open" @click="toggle" @remove="removed++">
                    <template #value-prefix>
                        <STThumbnailStack size="small">
                            <STThumbnail :src="kapoenen" />
                            <STThumbnail :src="welpen" />
                        </STThumbnailStack>
                    </template>
                </STFilterPill>
                <span>Open: {{ open ?? '–' }} · Verwijderd: {{ removed }}</span>
            </div>`,
    }),
};

export const InteractiveParts: Story = {
    name: 'Parts without their own action',
    render: () => ({
        components: { STFilterPill },
        template: `
            <div style="display: grid; gap: 12px; justify-items: start">
                <STFilterPill icon="group" name="Type" operator="zijn" value="Jeugdbeweging" :interactive="['operator', 'value']" />
                <STFilterPill icon="history" name="Leeftijd van de groep" operator="≤" value="7" :interactive="['value']" />
                <STFilterPill icon="warning" name="Onbekende filter" :interactive="[]" />
            </div>`,
    }),
};

export const OpenSegments: Story = {
    name: 'Open per part',
    render: args => ({
        components: { STFilterPill, STThumbnail },
        setup: () => ({ args, welpen }),
        template: `
            <div style="display: grid; gap: 12px; justify-items: start">
                <STFilterPill v-for="segment in ['name', 'operator', 'value']" :key="segment" v-bind="args" :open="segment">
                    <template #value-prefix><STThumbnail :src="welpen" size="small" /></template>
                </STFilterPill>
            </div>`,
    }),
};

export const ValueIcons: Story = {
    name: 'Values with an icon',
    render: () => ({
        components: { STFilterPill, STIcon },
        template: `
            <div style="display: grid; gap: 12px; justify-items: start">
                <STFilterPill icon="flag" name="Status" operator="is" value="Nieuw, In behandeling">
                    <template #value-prefix>
                        <STIcon name="new" variant="primary" />
                        <STIcon name="clock" variant="secondary" />
                    </template>
                </STFilterPill>
                <STFilterPill icon="card" name="Betaalstatus" operator="is" value="Nog te betalen">
                    <template #value-prefix><STIcon name="warning" variant="warning" /></template>
                </STFilterPill>
                <STFilterPill icon="warning" name="Ontbrekende gegevens" operator="is" value="Adres" />
            </div>`,
    }),
};

export const ValueImages: Story = {
    name: 'Values with images',
    render: () => ({
        components: { STFilterPill, STThumbnail, STThumbnailStack },
        setup: () => ({ kapoenen, welpen, givers, jins }),
        template: `
            <div style="display: grid; gap: 12px; justify-items: start">
                <STFilterPill icon="group" name="Leeftijdsgroep" operator="is" value="Kapoenen, Welpen">
                    <template #value-prefix>
                        <STThumbnailStack size="small">
                            <STThumbnail :src="kapoenen" />
                            <STThumbnail :src="welpen" />
                        </STThumbnailStack>
                    </template>
                </STFilterPill>
                <STFilterPill icon="group" name="Leeftijdsgroep" operator="is niet" value="4 groepen">
                    <template #value-prefix>
                        <STThumbnailStack size="small">
                            <STThumbnail :src="kapoenen" />
                            <STThumbnail :src="welpen" />
                            <STThumbnail :src="givers" />
                            <STThumbnail :src="jins" />
                        </STThumbnailStack>
                    </template>
                </STFilterPill>
                <STFilterPill icon="history" name="Leeftijd" operator="≥" value="7" />
            </div>`,
    }),
};

export const Truncated: Story = {
    name: 'Long name and value',
    render: () => ({
        components: { STFilterPill, STIcon },
        template: `
            <div style="display: grid; gap: 12px; justify-items: start">
                <STFilterPill icon="location" name="Afhaal- of leveringsmethode van de bestelling" operator="is" value="Afhalen aan de hoofdingang van het ontmoetingscentrum" />
                <div style="width: 300px; padding: 8px; border: 1px dashed var(--color-border)">
                    <STFilterPill icon="warning" name="Ontbrekende gegevens" operator="is" value="Adres, Noodcontact">
                        <template #value-prefix><STIcon name="warning" variant="warning" /></template>
                    </STFilterPill>
                </div>
            </div>`,
    }),
};

export const Relation: Story = {
    render: () => ({
        components: { STFilterPill },
        template: `
            <div style="display: grid; gap: 12px; justify-items: start">
                <STFilterPill
                    icon="links"
                    operator="Heeft"
                    name="historische inschrijving"
                    connector="en"
                    :conditions="[{ name: 'werkjaar', operator: 'is', value: '2025-2026' }, { name: 'leeftijdsgroep', operator: 'is', value: 'Givers' }]"
                />
                <STFilterPill
                    icon="links"
                    operator="Heeft geen"
                    name="huidige inschrijving"
                    connector="en"
                    open="operator"
                    :conditions="[{ name: 'werkjaar', operator: 'is', value: '2025-2026' }]"
                />
            </div>`,
    }),
};

export const FilterGroup: Story = {
    name: 'Filter group',
    render: () => ({
        components: { STFilterPill },
        template: `
            <div style="display: grid; gap: 12px; justify-items: start">
                <STFilterPill
                    connector="of"
                    :conditions="[{ name: 'Leeftijdsgroep', operator: 'is', value: 'Givers' }, { name: 'openstaand bedrag', operator: '>', value: '€ 0,00' }, { name: '(…)' }]"
                />
                <STFilterPill
                    connector="en"
                    open="value"
                    :conditions="[{ name: 'Ontbrekende gegevens', operator: 'is', value: 'Noodcontact' }, { name: 'leeftijd', operator: '≥', value: '14' }]"
                />
            </div>`,
    }),
};

export const NamePrefix: Story = {
    name: 'Question with its questionnaire',
    args: {
        icon: 'check-box',
        namePrefix: 'Medische fiche',
        name: 'Allergieën',
        operator: 'is',
        value: 'Aangevinkt',
    },
};

export const Unknown: Story = {
    name: 'Unknown filter',
    args: {
        icon: 'warning',
        name: 'Onbekende filter',
        operator: undefined,
        value: undefined,
    },
};

export const ReadonlySmall: Story = {
    name: 'Small and read-only (lists)',
    render: () => ({
        components: { STFilterPill, STThumbnail, STThumbnailStack },
        setup: () => ({ givers, jins }),
        template: `
            <div style="display: flex; flex-wrap: wrap; gap: 6px; align-items: center; max-width: 420px; color: var(--color-gray-1); font-size: 14px">
                <span>Gevraagd als</span>
                <STFilterPill size="small" readonly icon="history" name="Leeftijd" operator="≥" value="18" />
                <STFilterPill size="small" readonly icon="group" name="Leeftijdsgroep" operator="is" value="Givers, Jins">
                    <template #value-prefix>
                        <STThumbnailStack size="small">
                            <STThumbnail :src="givers" />
                            <STThumbnail :src="jins" />
                        </STThumbnailStack>
                    </template>
                </STFilterPill>
                <STFilterPill size="small" readonly icon="check-box" name-prefix="Medische fiche" name="Allergieën" operator="is" value="Aangevinkt" />
            </div>`,
    }),
};

export const FullWidth: Story = {
    name: 'Full width (phone)',
    globals: { viewport: { value: 'phone' } },
    render: () => ({
        components: { STFilterPill, STThumbnail },
        setup: () => ({ welpen }),
        template: `
            <div style="display: grid; gap: 8px">
                <STFilterPill size="large" width="full" icon="group" name="Leeftijdsgroep" operator="is" value="Welpen">
                    <template #value-prefix><STThumbnail :src="welpen" /></template>
                </STFilterPill>
                <STFilterPill size="large" width="full" icon="history" name="Leeftijd" operator="≥" value="7" />
                <STFilterPill size="large" width="full" icon="warning" name="Ontbrekende gegevens" operator="is" value="Adres" />
                <STFilterPill size="large" width="full" icon="ticket" name="Kortingscode" operator="is leeg" />
                <STFilterPill size="large" width="full" icon="warning" name="Onbekende filter" />
                <STFilterPill size="large" width="full" icon="links" operator="Heeft" name="historische inschrijving" connector="en" :conditions="[{ name: 'werkjaar', operator: 'is', value: '2025-2026' }]" />
                <STFilterPill size="large" width="full" connector="of" :conditions="[{ name: 'Leeftijdsgroep', operator: 'is', value: 'Givers' }, { name: '(…)' }]" />
            </div>`,
    }),
};

export const Sizes: Story = {
    render: () => ({
        components: { STFilterPill, STThumbnail },
        setup: () => ({ welpen }),
        template: `
            <div style="display: grid; gap: 12px; justify-items: start">
                <STFilterPill v-for="size in ['small', 'medium', 'large']" :key="size" :size="size" icon="group" name="Leeftijdsgroep" operator="is" value="Welpen">
                    <template #value-prefix><STThumbnail :src="welpen" :size="size === 'large' ? 'medium' : 'small'" /></template>
                </STFilterPill>
            </div>`,
    }),
};
