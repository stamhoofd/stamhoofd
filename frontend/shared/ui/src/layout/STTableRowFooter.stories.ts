import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STTag from '#typography/STTag.vue';
import STTableRowFooter from './STTableRowFooter.vue';

const meta = {
    title: 'Layout/STTableRowFooter',
    component: STTableRowFooter,
    tags: ['autodocs'],
    parameters: { layout: 'padded' },
    render: () => ({
        components: { STTableRowFooter, STTag },
        template: `
            <STTableRowFooter>
                <STTag icon="new" variant="primary" label="Nieuw" />
                <STTag icon="date-time" label="za 13 mrt, 18:00 - 18:30" />
                <STTag icon="location" label="Afhalen · Sporthal De Linde" />
            </STTableRowFooter>
        `,
    }),
} satisfies Meta<typeof STTableRowFooter>;

export default meta;
export const Labels: StoryObj<typeof meta> = {};
