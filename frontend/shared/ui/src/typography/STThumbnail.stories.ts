import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { welpen } from '../../tests/sampleImages.ts';
import STThumbnail from './STThumbnail.vue';

const meta = {
    title: 'Typography/STThumbnail',
    component: STThumbnail,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Gebruik STThumbnail voor de kleine, vierkante afbeelding van een waarde, links van haar naam: de foto van een leeftijdsgroep, de omslagfoto van een activiteit of het logo van een vereniging, in een filterpill of een lijst. Zet de afbeeldingen van meerdere waarden in een [STThumbnailStack](/docs/typography-stthumbnailstack--docs).',
                    '',
                    'Gebruik STThumbnail niet voor:',
                    '',
                    '- een status of een waarde met een icoon: gebruik [STIcon](/docs/typography-sticon--docs) met een `variant`;',
                    '- een foto van een persoon of een grotere afbeelding: STThumbnail is 14 of 16 px;',
                    '- een afbeelding zonder naam ernaast, of een klikbare afbeelding: de thumbnail is decoratief (lege `alt`) en heeft geen eigen actie.',
                    '',
                    'Afbeeldingen hebben afgeronde hoeken. Met `icon` toont de thumbnail een grijs icoon als er geen afbeelding is of als ze niet laadt, zodat namen in een lijst uitgelijnd blijven. Zonder `src` en zonder `icon` rendert STThumbnail niets. `size`: `small` (14 px) in een filterpill, `medium` (16 px, standaard) in een lijst.',
                    '',
                    '```vue',
                    '<STThumbnail :src="group.squarePhotoUrl" :srcset="group.squarePhotoSrcset" size="small" />',
                    '<STThumbnail :src="webshop.coverPhotoUrl" icon="basket" />',
                    '```',
                ].join('\n'),
            },
        },
    },
    args: { src: welpen },
} satisfies Meta<typeof STThumbnail>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Image: Story = {};

export const Sizes: Story = {
    render: () => ({
        components: { STThumbnail },
        setup: () => ({ welpen }),
        template: `
            <div style="display: flex; gap: 16px; align-items: center">
                <STThumbnail :src="welpen" size="small" />
                <STThumbnail :src="welpen" size="medium" />
            </div>`,
    }),
};

export const FallbackIcon: Story = {
    name: 'Image that fails to load, with a fallback icon',
    args: { src: 'data:image/png;base64,invalid', icon: 'group' },
};

export const Empty: Story = {
    name: 'Without image or icon',
    args: { src: undefined },
};

export const BesideText: Story = {
    name: 'Beside a name',
    render: () => ({
        components: { STThumbnail },
        setup: () => ({ welpen }),
        template: `
            <div style="display: grid; gap: 12px; font-size: 14px">
                <span style="display: inline-flex; gap: 6px; align-items: center"><STThumbnail :src="welpen" size="small" /><span>Welpen</span></span>
                <span style="display: inline-flex; gap: 6px; align-items: center"><STThumbnail size="small" /><span>Groep zonder foto</span></span>
                <span style="display: inline-flex; gap: 8px; align-items: center; font-size: 16px"><STThumbnail :src="welpen" /><span>Welpen</span></span>
                <span style="display: inline-flex; gap: 8px; align-items: center; font-size: 16px"><STThumbnail icon="group" /><span>Groep zonder foto, met icoon</span></span>
            </div>`,
    }),
};
