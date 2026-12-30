import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STFloatingButton from './STFloatingButton.vue';
import STFloatingButtons from './STFloatingButtons.vue';

const meta = {
    title: 'Overlays/STFloatingButtons',
    component: STFloatingButtons,
    subcomponents: { STFloatingButton },
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Knoppen met enkel een icoon die boven een plattegrond of kaart zweven, zoals de zoomknoppen. Ze staan onder elkaar, met hetzelfde korte lijntje ertussen als in `STStepperInput`. Het lijntje verdwijnt terwijl je op een knop drukt.',
                    '',
                    'De ouder bepaalt de plaats. Op een touchscreen is elke knop 44 px in plaats van 40 px. Voor een tekst met knoppen: `STFloatingPanel`.',
                ].join('\n'),
            },
        },
    },
    args: { label: 'Zoomen' },
    // Like the plan they float above
    decorators: [() => ({ template: '<div style="display: flex; justify-content: center; padding: 40px 15px; background: var(--color-background-shade, #f5f5f5)"><story /></div>' })],
} satisfies Meta<typeof STFloatingButtons>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
    render: args => ({
        components: { STFloatingButtons, STFloatingButton },
        setup: () => ({ args }),
        template: `
            <STFloatingButtons v-bind="args">
                <STFloatingButton icon="zoom-in" label="Inzoomen" />
                <STFloatingButton icon="zoom-out" label="Uitzoomen" />
            </STFloatingButtons>`,
    }),
};

export const Disabled: Story = {
    render: args => ({
        components: { STFloatingButtons, STFloatingButton },
        setup: () => ({ args }),
        template: `
            <STFloatingButtons v-bind="args">
                <STFloatingButton icon="zoom-in" label="Inzoomen" disabled />
                <STFloatingButton icon="zoom-out" label="Uitzoomen" />
            </STFloatingButtons>`,
    }),
};
