import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { givers, jins, jonggivers, kapoenen, welpen } from '../../tests/sampleImages.ts';
import STAvatar from './STAvatar.vue';
import STAvatarStack from './STAvatarStack.vue';

const meta = {
    title: 'Typography/STAvatarStack',
    component: STAvatarStack,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: [
                    'Gebruik STAvatarStack voor de iconen of afbeeldingen van meerdere waarden, zoals “Kapoenen, Welpen” in een filterpill. Elke waarde is een [STAvatar](/docs/typography-stavatar--docs). De stack zet de maat van alle avatars.',
                    '',
                    'Afbeeldingen overlappen licht: elke afbeelding ligt over de vorige, met een rand in de achtergrondkleur. Iconen staan naast elkaar. Waarden zonder icoon of afbeelding renderen niets. Heeft geen enkele waarde een icoon of afbeelding, dan neemt de stack geen plaats in.',
                    '',
                    '```vue',
                    '<STAvatarStack size="small">',
                    '    <STAvatar v-for="group in groups" :key="group.id" :src="group.squarePhotoUrl" />',
                    '</STAvatarStack>',
                    '```',
                ].join('\n'),
            },
        },
    },
    args: { size: 'small' },
} satisfies Meta<typeof STAvatarStack>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Images: Story = {
    render: args => ({
        components: { STAvatar, STAvatarStack },
        setup: () => ({ args, kapoenen, welpen }),
        template: `
            <STAvatarStack v-bind="args">
                <STAvatar :src="kapoenen" />
                <STAvatar :src="welpen" />
            </STAvatarStack>`,
    }),
};

export const Icons: Story = {
    render: args => ({
        components: { STAvatar, STAvatarStack },
        setup: () => ({ args }),
        template: `
            <STAvatarStack v-bind="args">
                <STAvatar icon="new" variant="primary" />
                <STAvatar icon="clock" variant="secondary" />
            </STAvatarStack>`,
    }),
};

export const ManyImages: Story = {
    render: args => ({
        components: { STAvatar, STAvatarStack },
        setup: () => ({ args, images: [kapoenen, welpen, jonggivers, givers, jins] }),
        template: `
            <STAvatarStack v-bind="args">
                <STAvatar v-for="image in images" :key="image" :src="image" />
            </STAvatarStack>`,
    }),
};

export const Sizes: Story = {
    render: () => ({
        components: { STAvatar, STAvatarStack },
        setup: () => ({ kapoenen, welpen, jonggivers }),
        template: `
            <div style="display: grid; gap: 12px; justify-items: start">
                <STAvatarStack v-for="size in ['small', 'medium']" :key="size" :size="size">
                    <STAvatar :src="kapoenen" />
                    <STAvatar :src="welpen" />
                    <STAvatar :src="jonggivers" />
                </STAvatarStack>
                <STAvatarStack v-for="size in ['small', 'medium']" :key="'icons-' + size" :size="size">
                    <STAvatar icon="new" variant="primary" />
                    <STAvatar icon="clock" variant="secondary" />
                    <STAvatar icon="success" variant="success" />
                </STAvatarStack>
            </div>`,
    }),
};

export const PartlyWithoutImage: Story = {
    name: 'Some values without image',
    render: args => ({
        components: { STAvatar, STAvatarStack },
        setup: () => ({ args, kapoenen, welpen }),
        template: `
            <STAvatarStack v-bind="args">
                <STAvatar :src="kapoenen" />
                <STAvatar />
                <STAvatar :src="welpen" />
            </STAvatarStack>`,
    }),
};

export const OnShadedBackground: Story = {
    name: 'On a shaded background',
    render: args => ({
        components: { STAvatar, STAvatarStack },
        setup: () => ({ args, kapoenen, welpen }),
        template: `
            <span style="display: inline-flex; gap: 6px; align-items: center; padding: 6px 10px; border-radius: 6px; background: var(--color-background-shade); font-size: 14px">
                <STAvatarStack v-bind="args">
                    <STAvatar :src="kapoenen" />
                    <STAvatar :src="welpen" />
                </STAvatarStack>
                <span>Kapoenen, Welpen</span>
            </span>`,
    }),
};
