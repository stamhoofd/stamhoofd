import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STToolButton from './STToolButton.vue';

const meta = {
    title: 'Actions/STToolButton',
    component: STToolButton,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Een kleine knop met een icoon boven één woord, voor een rij bewerkingen in de zijkolom van een editor. De ouder zet de knoppen naast elkaar, in een grid of een rij met `role="toolbar"`.',
                    '',
                    'Leg een bewerking die niet voor zich spreekt uit in een tooltip. Voor een gewone knop in een view: `STButton`.',
                ].join('\n'),
            },
        },
    },
    args: { label: 'Buigen', icon: 'curve-around' },
} satisfies Meta<typeof STToolButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
    render: args => ({
        components: { STToolButton },
        setup: () => ({ args }),
        template: '<div style="display: flex"><STToolButton v-bind="args" /></div>',
    }),
};

/** In de rechterkolom van de plattegrondbouwer. */
export const Toolbar: Story = {
    render: () => ({
        components: { STToolButton },
        template: `
            <div role="toolbar" aria-label="Schikken" style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; max-width: 264px">
                <STToolButton label="Spiegelkopie" icon="mirror-copy" />
                <STToolButton label="Richten" icon="aim" />
                <STToolButton label="Buigen" icon="curve-around" />
                <STToolButton label="Vooraan" icon="layer-front" disabled />
                <STToolButton label="Een te lang woord" icon="layer-back" />
            </div>`,
    }),
};
