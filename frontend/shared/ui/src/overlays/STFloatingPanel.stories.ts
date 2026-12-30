import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STButton from '../actions/STButton.vue';
import STFloatingPanel from './STFloatingPanel.vue';

const meta = {
    title: 'Overlays/STFloatingPanel',
    component: STFloatingPanel,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Een klein vlak dat boven een plattegrond, kaart of tekening zweeft, met een korte tekst en knoppen (`direction="row"`) of met knoppen met enkel een icoon onder elkaar (`direction="column"`).',
                    '',
                    'De ouder bepaalt de plaats. Met `click-through` gaan klikken en slepen naast de knoppen naar wat eronder ligt, zodat je ook daar kan tekenen.',
                    '',
                    'Voor een menu gebruik je `STMenu` of `STContextMenu`, voor een melding die vanzelf verdwijnt `STToast`.',
                ].join('\n'),
            },
        },
    },
    // Like the plan it floats above
    decorators: [() => ({ template: '<div style="display: flex; justify-content: center; padding: 40px 15px; background: var(--color-background-shade, #f5f5f5)"><story /></div>' })],
} satisfies Meta<typeof STFloatingPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Tijdens het tekenen in de plattegrondbouwer. */
export const Row: Story = {
    args: { clickThrough: true },
    render: args => ({
        components: { STFloatingPanel, STButton },
        setup: () => ({ args }),
        template: `
            <STFloatingPanel v-bind="args">
                Klik op elke hoek en daarna opnieuw op het eerste punt
                <template #actions>
                    <STButton size="small">Klaar</STButton>
                    <STButton variant="text" size="small">Annuleren</STButton>
                </template>
            </STFloatingPanel>`,
    }),
};

/** De zoomknoppen op de plattegrond in een webshop. */
export const Column: Story = {
    args: { direction: 'column' },
    render: args => ({
        components: { STFloatingPanel, STButton },
        setup: () => ({ args }),
        template: `
            <STFloatingPanel v-bind="args">
                <template #actions>
                    <STButton variant="icon" icon="zoom-in" label="Inzoomen" />
                    <STButton variant="icon" icon="zoom-out" label="Uitzoomen" />
                </template>
            </STFloatingPanel>`,
    }),
};

/** Een lange tekst loopt door op de volgende regel, de knoppen behouden hun breedte. */
export const LongTextOnPhone: Story = {
    globals: { viewport: { value: 'phone', isRotated: false } },
    render: args => ({
        components: { STFloatingPanel, STButton },
        setup: () => ({ args }),
        template: `
            <STFloatingPanel v-bind="args">
                Klik op elke hoek. Dubbelklik om te stoppen, of klik op het eerste punt om de vorm te sluiten.
                <template #actions>
                    <STButton variant="text" size="small">Annuleren</STButton>
                </template>
            </STFloatingPanel>`,
    }),
};
