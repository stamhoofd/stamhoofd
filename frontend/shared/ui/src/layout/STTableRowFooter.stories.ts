import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STTag from '#typography/STTag.vue';
import STTableRowFooter from './STTableRowFooter.vue';

const meta = {
    title: 'Layout/STTableRowFooter',
    component: STTableRowFooter,
    tags: ['autodocs'],
    render: () => ({
        components: { STTableRowFooter, STTag },
        template: `
            <STTableRowFooter>
                <STTag icon="date-time" label="za 14 dec, 18:00 – 18:30" />
                <STTag icon="location" label="Afhalen in het ontmoetingscentrum" />
            </STTableRowFooter>
        `,
    }),
} satisfies Meta<typeof STTableRowFooter>;

export default meta;
export const Labels: StoryObj<typeof meta> = {};
