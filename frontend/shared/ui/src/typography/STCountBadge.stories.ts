import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STCountBadge from './STCountBadge.vue';
import STThumbnail from './STThumbnail.vue';

const meta = {
    title: 'Typography/STCountBadge',
    component: STCountBadge,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Gebruik STCountBadge voor een aantal op een gekleurde achtergrond: het aantal ongelezen meldingen naast een titel of op een knop, of het aantal stuks van een item in de hoek van een [STThumbnail](/docs/typography-stthumbnail--docs) (`count`).',
                    '',
                    '`medium` (22 px, standaard) staat naast tekst of op een knop, `small` (16 px) in de hoek van een thumbnail. Een klein label kapt een lang getal af op 42 px.',
                    '',
                    '### Migratie van `style-bubble`',
                    '',
                    'Importeer `STCountBadge` uit `@stamhoofd/ui/typography/STCountBadge.vue`. Het ziet er hetzelfde uit als `style-bubble`.',
                    '',
                    '```vue',
                    '<!-- Oud -->',
                    '<span class="style-bubble primary">{{ waitingCount }}</span>',
                    '<figure class="style-image-with-icon gray">',
                    '    <figure><span class="small icon membership-filled" /></figure>',
                    '    <aside><span class="style-bubble primary">3</span></aside>',
                    '</figure>',
                    '',
                    '<!-- Nieuw -->',
                    '<STCountBadge :count="waitingCount" />',
                    '<STThumbnail icon="membership-filled" variant="gray" size="large" :count="3" />',
                    '```',
                    '',
                    'Zonder klasse was `style-bubble` rood: kies dan `variant="error"`. `warn` wordt `warning` en `secundary` wordt `secondary`. Voor `current-color` bestaat geen variant.',
                ].join('\n'),
            },
        },
    },
    args: { count: 3 },
} satisfies Meta<typeof STCountBadge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Variants: Story = {
    render: () => ({
        components: { STCountBadge },
        template: `
            <div style="display: grid; gap: 12px">
                <div v-for="size in ['medium', 'small']" :key="size" style="display: flex; gap: 12px; align-items: center">
                    <STCountBadge v-for="variant in ['primary', 'secondary', 'tertiary', 'success', 'warning', 'error', 'gray']" :key="variant" :count="3" :variant="variant" :size="size" />
                </div>
            </div>`,
    }),
};

export const LongCount: Story = {
    name: 'Long counts',
    render: () => ({
        components: { STCountBadge },
        template: `
            <div style="display: grid; gap: 12px">
                <div v-for="size in ['medium', 'small']" :key="size" style="display: flex; gap: 12px; align-items: center">
                    <STCountBadge v-for="count in [1, 12, 128, 1234567]" :key="count" :count="count" :size="size" />
                </div>
            </div>`,
    }),
};

export const BesideText: Story = {
    name: 'Beside a title',
    render: () => ({
        components: { STCountBadge },
        template: `
            <span style="display: inline-flex; gap: 5px; align-items: center; font-size: 16px; font-weight: 600">
                <span>Wachtend op goedkeuring</span>
                <STCountBadge :count="4" />
            </span>`,
    }),
};

export const InThumbnail: Story = {
    name: 'In the corner of an STThumbnail',
    render: () => ({
        components: { STThumbnail },
        template: `
            <div style="display: flex; gap: 20px; align-items: center">
                <STThumbnail icon="membership-filled" variant="gray" size="large" :count="3" />
                <STThumbnail icon="basket" variant="gray" size="large" :count="12" />
                <STThumbnail icon="gift" variant="gray" size="large" :count="1250" />
            </div>`,
    }),
};
