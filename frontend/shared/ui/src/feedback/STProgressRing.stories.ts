import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STThumbnail from '#typography/STThumbnail.vue';
import STProgressRing from './STProgressRing.vue';

const meta = {
    title: 'Feedback/STProgressRing',
    component: STProgressRing,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Een kleine ring die volloopt van 0 tot 1, zoals het deel van een e-mail dat al verstuurd is. Verplaatst uit `ProgressRing` van `@stamhoofd/components`: de props en de look zijn hetzelfde.',
                    '',
                    'Is de voortgang nog niet bekend, gebruik dan `loading`: de ring draait en loopt daarna vloeiend door naar `progress`. Weet je de voortgang nooit, gebruik dan [STSpinner](/docs/feedback-stspinner--docs).',
                    '',
                    'De ring in de hoek van een rij is de prop `progress` van [STThumbnail](/docs/typography-stthumbnail--docs).',
                    '',
                    '```vue',
                    '<STProgressRing :radius="7" :stroke="2" :progress="0.4" />',
                    '<STProgressRing :radius="7" :stroke="2" loading />',
                    '<STThumbnail icon="group" variant="gray" size="large" :progress="0.4" />',
                    '```',
                ].join('\n'),
            },
        },
    },
    argTypes: { progress: { control: { type: 'range', min: 0, max: 1, step: 0.05 } } },
    args: { radius: 7, stroke: 2, progress: 0.4 },
} satisfies Meta<typeof STProgressRing>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Change `loading` in the controls to see the ring continue to the progress. */
export const Default: Story = {};

export const Loading: Story = {
    args: { loading: true },
};

export const Steps: Story = {
    name: 'Progress and sizes',
    render: () => ({
        components: { STProgressRing },
        template: `
            <div style="display: grid; gap: 16px">
                <div v-for="[radius, stroke] in [[7, 2], [8, 3], [10, 2]]" :key="radius" style="display: flex; gap: 16px; align-items: center">
                    <STProgressRing v-for="progress in [0, 0.25, 0.5, 0.75, 1]" :key="progress" :radius="radius" :stroke="stroke" :progress="progress" />
                </div>
            </div>`,
    }),
};

/** For a ring next to its number: the line is as long as the number says, including its round ends. */
export const Exact: Story = {
    name: 'Exact, with colors and tracks',
    render: () => ({
        components: { STProgressRing },
        template: `
            <div style="display: grid; gap: 16px">
                <div v-for="track in ['default', 'light', 'none']" :key="track" style="display: flex; gap: 16px; align-items: center">
                    <STProgressRing v-for="[progress, color] in [[0, 'error'], [0.02, 'error'], [0.36, 'error'], [0.65, 'warning'], [0.91, 'success'], [1, 'primary']]" :key="progress" :radius="6" :stroke="2" :progress="progress" :color="color" :track="track" exact />
                </div>
            </div>`,
    }),
};

export const InThumbnail: Story = {
    name: 'In the corner of an STThumbnail',
    render: () => ({
        components: { STThumbnail },
        template: `
            <div style="display: flex; gap: 20px; align-items: center">
                <STThumbnail v-for="progress in [0.25, 0.5, 0.75, 1]" :key="progress" icon="group" variant="gray" size="large" :progress="progress" />
            </div>`,
    }),
};
