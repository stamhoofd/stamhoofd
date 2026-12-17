import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { welpen } from '../../tests/sampleImages.ts';
import STAvatar from './STAvatar.vue';

const meta = {
    title: 'Typography/STAvatar',
    component: STAvatar,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Gebruik STAvatar voor het icoon of de kleine afbeelding van een waarde, links van de naam: de status van een bestelling met haar icoon en kleur, of een leeftijdsgroep, activiteit of vereniging met haar foto of logo. Zet meerdere waarden in een [STAvatarStack](/docs/typography-stavatarstack--docs).',
                    '',
                    'De avatar is decoratief: de naam staat altijd als tekst ernaast, dus de afbeelding heeft een lege `alt` en het icoon is verborgen voor schermlezers. Gebruik geen STAvatar zonder tekst en niet als knop. Gebruik [STIcon](/docs/typography-sticon--docs) voor een symbool dat geen waarde voorstelt, zoals het icoon van een filter, en [STTag](/docs/typography-sttag--docs) voor een status als label.',
                    '',
                    '- `src` toont een afbeelding met afgeronde hoeken. Lukt het laden niet, dan toont de avatar `icon`, of niets.',
                    '- `icon` met `variant` toont een icoon uit de iconenset in een kleur. Zonder `variant` is het icoon grijs.',
                    '- Zonder `src` en zonder `icon` rendert STAvatar niets, zodat de naam niet inspringt bij waarden zonder afbeelding.',
                    '- `size`: `small` (14 px) in een filterpill, `medium` (16 px, standaard) in een lijst.',
                    '',
                    '```vue',
                    '<STAvatar icon="clock" variant="secondary" size="small" />',
                    '<STAvatar :src="group.squarePhotoUrl" />',
                    '```',
                ].join('\n'),
            },
        },
    },
    args: { icon: 'new', variant: 'primary' },
} satisfies Meta<typeof STAvatar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Icon: Story = {};

export const IconColors: Story = {
    name: 'Icon per color',
    render: () => ({
        components: { STAvatar },
        template: `
            <div style="display: grid; gap: 12px">
                <div v-for="size in ['small', 'medium']" :key="size" style="display: flex; gap: 12px; align-items: center">
                    <STAvatar icon="new" variant="primary" :size="size" />
                    <STAvatar icon="clock" variant="secondary" :size="size" />
                    <STAvatar icon="box" variant="tertiary" :size="size" />
                    <STAvatar icon="success" variant="success" :size="size" />
                    <STAvatar icon="canceled" variant="error" :size="size" />
                    <STAvatar icon="warning" variant="warning" :size="size" />
                    <STAvatar icon="location" :size="size" />
                </div>
            </div>`,
    }),
};

export const Image: Story = {
    args: { icon: undefined, variant: undefined, src: welpen },
};

export const Sizes: Story = {
    render: () => ({
        components: { STAvatar },
        setup: () => ({ welpen }),
        template: `
            <div style="display: flex; gap: 16px; align-items: center">
                <STAvatar :src="welpen" size="small" />
                <STAvatar :src="welpen" size="medium" />
                <STAvatar icon="clock" variant="secondary" size="small" />
                <STAvatar icon="clock" variant="secondary" size="medium" />
            </div>`,
    }),
};

export const ImageFallback: Story = {
    name: 'Image that fails to load',
    args: { src: 'data:image/png;base64,invalid', icon: 'group', variant: undefined },
};

export const Empty: Story = {
    name: 'Without icon or image',
    args: { icon: undefined, variant: undefined },
};

export const BesideText: Story = {
    name: 'Beside a name',
    render: () => ({
        components: { STAvatar },
        setup: () => ({ welpen }),
        template: `
            <div style="display: grid; gap: 12px; font-size: 14px">
                <span style="display: inline-flex; gap: 6px; align-items: center"><STAvatar :src="welpen" size="small" /><span>Welpen</span></span>
                <span style="display: inline-flex; gap: 6px; align-items: center"><STAvatar icon="clock" variant="secondary" size="small" /><span>In behandeling</span></span>
                <span style="display: inline-flex; gap: 6px; align-items: center"><STAvatar /><span>Groep zonder foto</span></span>
                <span style="display: inline-flex; gap: 8px; align-items: center; font-size: 16px"><STAvatar :src="welpen" /><span>Welpen</span></span>
                <span style="display: inline-flex; gap: 8px; align-items: center; font-size: 16px"><STAvatar icon="new" variant="primary" /><span>Nieuw</span></span>
            </div>`,
    }),
};
