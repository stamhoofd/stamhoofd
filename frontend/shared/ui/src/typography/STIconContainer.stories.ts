import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STIconContainer from './STIconContainer.vue';

const variants = ['primary', 'secondary', 'tertiary', 'success', 'warning', 'error', 'neutral'] as const;

const meta = {
    title: 'Typography/STIconContainer',
    component: STIconContainer,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Gebruik STIconContainer links in een lijstrij, voor een icoon dat toont wat de rij is. De kleur en het kleine icoon in de hoek tonen een status of een actie: een actieve sleutel, een sleutel die wacht, een rij om iets toe te voegen. Het icoon is decoratief: zet de naam en de status ook als tekst in de rij.',
                    '',
                    'Gebruik STIconContainer niet voor:',
                    '',
                    '- een los icoon in een tekst of knop: gebruik [STIcon](/docs/typography-sticon--docs);',
                    '- de afbeelding van een waarde: gebruik [STThumbnail](/docs/typography-stthumbnail--docs).',
                    '',
                    '### Migratie van `IconContainer`',
                    '',
                    '```vue',
                    '<!-- Oud -->',
                    '<IconContainer icon="box" aside-icon="add" />',
                    '<IconContainer icon="key" class="success" aside-icon="success" />',
                    '<IconContainer icon="key" class="gray" />',
                    '',
                    '<!-- Nieuw -->',
                    '<STIconContainer icon="box" badge="add" />',
                    '<STIconContainer icon="key" variant="success" badge="success" />',
                    '<STIconContainer icon="key" variant="neutral" />',
                    '```',
                    '',
                    'STIconContainer rendert dezelfde `figure.style-image-with-icon`. `secundary` wordt `secondary` en `gray` wordt `neutral`. `IconContainer` blijft bestaan voor een afbeelding, initialen of een teller in de hoek (de slots), en voor `white`, `transparent` en `dual`.',
                ].join('\n'),
            },
        },
    },
    argTypes: { variant: { control: 'select', options: variants } },
    args: { icon: 'key', badge: 'success', variant: 'success' },
} satisfies Meta<typeof STIconContainer>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Variants: Story = {
    render: () => ({
        components: { STIconContainer },
        setup: () => ({ variants }),
        template: `
            <div style="display: flex; flex-wrap: wrap; gap: 24px">
                <STIconContainer v-for="variant of variants" :key="variant" icon="key" :variant="variant" />
            </div>`,
    }),
};

export const Badges: Story = {
    name: 'With a badge',
    render: () => ({
        components: { STIconContainer },
        template: `
            <div style="display: flex; flex-wrap: wrap; gap: 24px">
                <STIconContainer icon="security-key" variant="success" badge="success" />
                <STIconContainer icon="key" variant="warning" badge="clock" />
                <STIconContainer icon="key" variant="error" badge="error" />
                <STIconContainer icon="key" badge="add" />
            </div>`,
    }),
};
