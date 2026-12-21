import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STButton from '#actions/STButton.vue';
import STProgressOutline from './STProgressOutline.vue';

const meta = {
    title: 'Feedback/STProgressOutline',
    component: STProgressOutline,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: 'Een rand rond een element die volloopt van 0 tot 100 en dan verdwijnt. Verplaatst uit `ProgressOutline` van `@stamhoofd/components`. Voor de wachttijd op een knop heb je deze component niet nodig: geef [STButton](/docs/actions-stbutton--docs) een `availableAt`. De rand neemt de tekstkleur van de ouder over, en `radius` is de afronding van de rand zelf: 13 px rond een knop.',
            },
        },
    },
    argTypes: { progress: { control: { type: 'range', min: 0, max: 100 } } },
    args: { progress: 40, radius: 13 },
    render: args => ({
        components: { STProgressOutline, STButton },
        setup: () => ({ args }),
        template: `
            <div style="display: inline-block; padding: 6px; color: var(--color-gray-2)">
                <STProgressOutline v-bind="args">
                    <STButton variant="primary" disabled>Bevestigen</STButton>
                </STProgressOutline>
            </div>`,
    }),
} satisfies Meta<typeof STProgressOutline>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Steps: Story = {
    render: () => ({
        components: { STProgressOutline, STButton },
        template: `
            <div style="display: flex; flex-wrap: wrap; gap: 24px; padding: 6px; color: var(--color-gray-2)">
                <STProgressOutline v-for="progress of [0, 25, 50, 75, 100]" :key="progress" :progress="progress" :radius="13">
                    <STButton variant="primary" disabled>{{ progress }}%</STButton>
                </STProgressOutline>
            </div>`,
    }),
};
