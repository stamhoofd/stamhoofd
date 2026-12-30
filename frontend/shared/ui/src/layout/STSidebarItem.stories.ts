import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STButton from '../actions/STButton.vue';
import STSpinner from '../feedback/STSpinner.vue';
import STIcon from '../typography/STIcon.vue';
import STSidebarItem from './STSidebarItem.vue';

const meta = {
    title: 'Layout/STSidebarItem',
    component: STSidebarItem,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Eén regel in de zijkolom van een editor, zoals een zone of onderdeel van een plattegrond. Lager dan een `STListItem` (30 px) en zonder lijnen, zodat je veel onderdelen tegelijk ziet. Op een touchscreen is de rij 44 px hoog.',
                    '',
                    '- `selected`: het onderdeel dat open is of dat je aanpast.',
                    '- `count`: een aantal rechts.',
                    '- Slot `right`: een klein icoon of een spinner die een status toont. Dit deel hoort bij de knop.',
                    '- Slot `actions`: kleine icoonknoppen met een eigen actie, naast de knop.',
                    '',
                    'Gebruik `STListItem` in een gewone view en `STMenuItem` in een menu.',
                ].join('\n'),
            },
        },
    },
    args: { label: 'Parterre', icon: 'seat' },
    // The width of the column in the floor plan builder
    decorators: [() => ({ template: '<div style="max-width: 210px"><story /></div>' })],
} satisfies Meta<typeof STSidebarItem>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

const list = {
    components: { STSidebarItem, STButton, STIcon, STSpinner },
    template: `
        <div>
            <STSidebarItem label="Parterre" icon="seat" :count="248" selected />
            <STSidebarItem label="Balkon" icon="seat" :count="64" />
            <STSidebarItem label="Een zone met een heel lange naam" icon="seat" :count="12" />
            <STSidebarItem label="Podium" icon="flag">
                <template #right><STIcon name="lock" size="small" label="Vergrendeld" /></template>
            </STSidebarItem>
            <STSidebarItem label="Afbeelding" icon="image">
                <template #right><STSpinner size="small" /></template>
            </STSidebarItem>
            <STSidebarItem label="Zijbalkon" icon="add">
                <template #actions><STButton variant="icon" size="small" icon="trash" label="Verwijderen" /></template>
            </STSidebarItem>
            <STSidebarItem label="Label" icon="label" />
            <STSidebarItem label="Zonder icoon" />
        </div>`,
};

export const States: Story = { render: () => list };

export const Smartphone: Story = {
    globals: { viewport: { value: 'phone', isRotated: false } },
    render: () => list,
};
