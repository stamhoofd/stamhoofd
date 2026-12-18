import STTag from '#typography/STTag.vue';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import './STTableGroupHeader.stories.scss';
import STTableGroupHeader from './STTableGroupHeader.vue';

const meta = {
    title: 'Layout/STTableGroupHeader',
    component: STTableGroupHeader,
    tags: ['autodocs'],
    args: { label: 'Afhalen' },
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: 'Vervang een losse groepsknop met iconen en tekst door `<STTableGroupHeader v-model:expanded="open" label="Afhalen" :count="aantal" />`. Gebruik bij een bestaande ingeklapte toestand het omgekeerde van die waarde. Laat expanded weg voor een vaste kop. De ouder bepaalt de inspringing van de lijst, de afstand tussen groepen en welke rijen zichtbaar zijn.',
            },
        },
    },
} satisfies Meta<typeof STTableGroupHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Static: Story = {};

const groups: Header[] = [
    { label: 'Nieuw', icon: 'dot', variant: 'primary', count: 3 },
    { label: 'In behandeling', icon: 'clock', variant: 'secondary', count: 2 },
    { label: 'Af te halen', icon: 'box', variant: 'tertiary', count: 5 },
    { label: 'Voltooid', icon: 'success', variant: 'success', count: 178 },
    { label: 'Geannuleerd', icon: 'canceled', variant: 'error', count: 4 },
    { label: 'Ter plaatse', count: 12 },
];

type Header = InstanceType<typeof STTableGroupHeader>['$props'];

function example(items: Header[], showRows = false): Story {
    return {
        render: () => ({
            components: { STTableGroupHeader, STTag },
            setup() {
                const open = ref(items.map((_, index) => !showRows || index !== items.length - 1));
                return { items, open, showRows };
            },
            template: `
                <div style="display: grid; gap: 6px">
                    <template v-for="(item, index) in items" :key="item.label">
                        <STTableGroupHeader v-bind="item" v-model:expanded="open[index]" />
                        <div v-if="showRows && open[index]" class="st-table-group-header-example-row">
                            <STTag icon="location" label="Zaal Noord" />
                        </div>
                    </template>
                </div>`,
        }),
    };
}

export const Headings = example(groups);
export const Disclosure = example(groups.slice(0, 4), true);
export const Counts = example([
    groups[0],
    { ...groups[1], count: null },
    { ...groups[3], count: '1.234.567', label: 'Voltooid op alle locaties van de voorbije vijf jaar' },
    { label: 'Afhalen' },
]);

export const Loading = example(groups.map(group => ({ ...group, count: null })));
