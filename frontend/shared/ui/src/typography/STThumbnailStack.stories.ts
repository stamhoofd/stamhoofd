import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { givers, jins, jonggivers, kapoenen, welpen } from '../../tests/sampleImages.ts';
import STThumbnail from './STThumbnail.vue';
import STThumbnailStack from './STThumbnailStack.vue';

const meta = {
    title: 'Typography/STThumbnailStack',
    component: STThumbnailStack,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Gebruik STThumbnailStack voor de afbeeldingen van meerdere waarden, zoals “Kapoenen, Welpen” in een filterpill. Elke waarde is een [STThumbnail](/docs/typography-stthumbnail--docs). Met `size` zet de stack de maat van alle thumbnails.',
                    '',
                    'Afbeeldingen en initialen overlappen licht: elk vierkant ligt over het vorige, met een rand in de achtergrondkleur. Een icoon staat er los naast, tenzij het `filled` is: dan overlapt het zoals een afbeelding. Waarden zonder afbeelding, initialen of icoon renderen niets. Heeft geen enkele waarde er een, dan neemt de stack geen plaats in.',
                    '',
                    'Gebruik geen stack voor iconen van waarden (“Nieuw, In behandeling”): zet die [STIcon](/docs/typography-sticon--docs)s met 2 px tussenruimte op een rij in de omliggende component.',
                    '',
                    '```vue',
                    '<STThumbnailStack size="small">',
                    '    <STThumbnail v-for="group in groups" :key="group.id" :src="group.squarePhotoUrl" />',
                    '</STThumbnailStack>',
                    '```',
                ].join('\n'),
            },
        },
    },
    args: { size: 'small' },
} satisfies Meta<typeof STThumbnailStack>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Images: Story = {
    render: args => ({
        components: { STThumbnail, STThumbnailStack },
        setup: () => ({ args, kapoenen, welpen }),
        template: `
            <STThumbnailStack v-bind="args">
                <STThumbnail :src="kapoenen" />
                <STThumbnail :src="welpen" />
            </STThumbnailStack>`,
    }),
};

export const ManyImages: Story = {
    render: args => ({
        components: { STThumbnail, STThumbnailStack },
        setup: () => ({ args, images: [kapoenen, welpen, jonggivers, givers, jins] }),
        template: `
            <STThumbnailStack v-bind="args">
                <STThumbnail v-for="image in images" :key="image" :src="image" />
            </STThumbnailStack>`,
    }),
};

export const Sizes: Story = {
    render: () => ({
        components: { STThumbnail, STThumbnailStack },
        setup: () => ({ kapoenen, welpen, jonggivers }),
        template: `
            <div style="display: grid; gap: 12px; justify-items: start">
                <STThumbnailStack v-for="size in ['small', 'medium']" :key="size" :size="size">
                    <STThumbnail :src="kapoenen" />
                    <STThumbnail :src="welpen" />
                    <STThumbnail :src="jonggivers" />
                </STThumbnailStack>
            </div>`,
    }),
};

export const PartlyWithoutImage: Story = {
    name: 'Some values without image',
    render: args => ({
        components: { STThumbnail, STThumbnailStack },
        setup: () => ({ args, kapoenen, welpen }),
        template: `
            <div style="display: grid; gap: 12px; justify-items: start">
                <STThumbnailStack v-bind="args">
                    <STThumbnail :src="kapoenen" />
                    <STThumbnail />
                    <STThumbnail :src="welpen" />
                </STThumbnailStack>
                <STThumbnailStack v-bind="args">
                    <STThumbnail :src="kapoenen" />
                    <STThumbnail icon="group" />
                    <STThumbnail :src="welpen" />
                </STThumbnailStack>
            </div>`,
    }),
};

export const WithInitials: Story = {
    name: 'Images and initials',
    render: args => ({
        components: { STThumbnail, STThumbnailStack },
        setup: () => ({ args, kapoenen, welpen }),
        template: `
            <div style="display: grid; gap: 12px; justify-items: start">
                <STThumbnailStack v-for="size in ['small', 'medium']" :key="size" :size="size">
                    <STThumbnail :src="kapoenen" />
                    <STThumbnail initials="JG" color="#006622" />
                    <STThumbnail initials="G" color="#662200" />
                    <STThumbnail :src="welpen" />
                </STThumbnailStack>
            </div>`,
    }),
};

export const OnShadedBackground: Story = {
    name: 'On a shaded background',
    render: args => ({
        components: { STThumbnail, STThumbnailStack },
        setup: () => ({ args, kapoenen, welpen }),
        template: `
            <span style="display: inline-flex; gap: 6px; align-items: center; padding: 6px 10px; border-radius: 6px; background: var(--color-background-shade); font-size: 14px">
                <STThumbnailStack v-bind="args">
                    <STThumbnail :src="kapoenen" />
                    <STThumbnail :src="welpen" />
                </STThumbnailStack>
                <span>Kapoenen, Welpen</span>
            </span>`,
    }),
};
