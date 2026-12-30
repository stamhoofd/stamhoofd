import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STProgressPercentage from './STProgressPercentage.vue';

const meta = {
    title: 'Feedback/STProgressPercentage',
    component: STProgressPercentage,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Een kleine ring met het percentage ernaast, zoals hoeveel tickets gescand zijn of hoeveel van de voorraad verkocht is. Voor een ring zonder getal is er [STProgressRing](/docs/feedback-stprogressring--docs).',
                    '',
                    'Het percentage is naar beneden afgerond: 100% betekent altijd alles.',
                    '',
                    '```vue',
                    '<STProgressPercentage :progress="0.89" label="89% gescand" />',
                    '<STProgressPercentage :progress="1" label="Uitverkocht" checkmark />',
                    '```',
                ].join('\n'),
            },
        },
    },
    argTypes: { progress: { control: { type: 'range', min: 0, max: 1, step: 0.01 } } },
    args: { progress: 0.36, label: '36% gescand' },
} satisfies Meta<typeof STProgressPercentage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Steps: Story = {
    name: 'From empty to full',
    render: () => ({
        components: { STProgressPercentage },
        template: `
            <div style="display: flex; gap: 20px; flex-wrap: wrap">
                <STProgressPercentage v-for="progress in [0, 0.004, 0.25, 0.5, 0.74, 0.91, 0.999, 1]" :key="progress" :progress="progress" :label="Math.floor(progress * 100) + '% gescand'" />
            </div>`,
    }),
};

/** The color can say how good the number is, such as how full an event is. */
export const Colors: Story = {
    render: () => ({
        components: { STProgressPercentage },
        template: `
            <div style="display: flex; gap: 20px; flex-wrap: wrap">
                <STProgressPercentage :progress="0.36" color="error" label="36% verkocht" />
                <STProgressPercentage :progress="0.65" color="warning" label="65% verkocht" />
                <STProgressPercentage :progress="0.91" color="success" label="91% verkocht" />
                <STProgressPercentage :progress="1" color="success" label="Uitverkocht" checkmark />
            </div>`,
    }),
};
