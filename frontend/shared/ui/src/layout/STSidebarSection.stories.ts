import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STButton from '../actions/STButton.vue';
import STInput from '../inputs/STInput.vue';
import STSecondaryText from '../typography/STSecondaryText.vue';
import STSidebarItem from './STSidebarItem.vue';
import STSidebarSection from './STSidebarSection.vue';

const meta = {
    title: 'Layout/STSidebarSection',
    component: STSidebarSection,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Een deel van de zijkolom van een editor, met een kleine grijze titel. Zet de secties direct onder elkaar: ze regelen zelf de afstand tot elkaar.',
                    '',
                    '- `variant="items"`: voor `STSidebarItem`. De titel begint op dezelfde plaats als hun icoon.',
                    '- `variant="fields"`: voor velden en tekst, met een lijn tussen twee secties. De titel is grijs, zodat hij verschilt van het label van een veld.',
                    '- `description`: uitleg onder de titel.',
                    '- Slot `actions`: kleine icoonknoppen naast de titel, voor alles in de sectie.',
                    '',
                    'Gebruik `STTitle` voor de secties van een gewone view en `STMenuSection` in een menu.',
                ].join('\n'),
            },
        },
    },
    args: { title: 'Zones' },
} satisfies Meta<typeof STSidebarSection>;

export default meta;
type Story = StoryObj<typeof meta>;

/** De linkerkolom van de plattegrondbouwer. */
export const Items: Story = {
    render: () => ({
        components: { STSidebarSection, STSidebarItem },
        template: `
            <div style="max-width: 210px">
                <STSidebarSection title="Zones">
                    <STSidebarItem label="Parterre" icon="seat" :count="248" selected />
                    <STSidebarItem label="Balkon" icon="seat" :count="64" />
                </STSidebarSection>
                <STSidebarSection title="Nog te plaatsen" description="Bestellers zien de plattegrond pas als deze zones erop staan.">
                    <STSidebarItem label="Zijbalkon" icon="add" />
                </STSidebarSection>
                <STSidebarSection title="Onderdelen">
                    <STSidebarItem label="Podium" icon="flag" />
                </STSidebarSection>
            </div>`,
    }),
};

// With all attributes of an input, the type of STInput is too complex for TypeScript to compare with the type of `components`
const fieldComponents: Record<string, any> = { STSidebarSection, STButton, STInput, STSecondaryText };

/** De rechterkolom van de plattegrondbouwer. */
export const Fields: Story = {
    render: () => ({
        components: fieldComponents,
        template: `
            <div style="max-width: 264px">
                <STSidebarSection variant="fields" title="Zone">
                    <template #actions>
                        <STButton variant="icon" size="small" icon="copy" label="Dupliceren" />
                        <STButton variant="icon" size="small" icon="trash" label="Verwijderen" />
                    </template>
                    <STInput model-value="Parterre" label="Naam van de zone" />
                </STSidebarSection>
                <STSidebarSection variant="fields" title="Zetels" :level="3">
                    <STSecondaryText label="80 zetels, rij A tot E" />
                </STSidebarSection>
            </div>`,
    }),
};

export const LongTitle: Story = {
    render: () => ({
        components: { STSidebarSection, STButton },
        template: `
            <div style="max-width: 210px">
                <STSidebarSection title="Een titel die niet naast de knop past">
                    <template #actions><STButton variant="icon" size="small" icon="trash" label="Verwijderen" /></template>
                </STSidebarSection>
            </div>`,
    }),
};
