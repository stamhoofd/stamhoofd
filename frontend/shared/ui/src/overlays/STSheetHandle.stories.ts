import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STSheetHandle from './STSheetHandle.vue';

const meta = {
    title: 'Overlays/STSheetHandle',
    component: STSheetHandle,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: 'De sleepbalk bovenaan een mobiel paneel. De volledige strook van 20 px hoog is aanraakbaar. Het paneel verwerkt de sleepbeweging.',
            },
        },
    },
} satisfies Meta<typeof STSheetHandle>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
