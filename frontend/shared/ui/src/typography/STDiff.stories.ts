import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STDiff from './STDiff.vue';

const meta = {
    title: 'Typography/STDiff',
    component: STDiff,
    tags: ['autodocs'],
    args: {
        label: 'Maatschappelijke zetel',
        before: 'Demostraat 12, 9000 Gent, België',
        after: 'Voorbeeldlaan 5, 9000 Gent, België',
        beforeLabel: 'Ingevuld',
        afterLabel: 'In de KBO',
    },
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: 'Gebruik STDiff om twee versies van een korte tekst te vergelijken. De woorden die verschillen krijgen een rode of groene achtergrond.',
            },
        },
    },
} satisfies Meta<typeof STDiff>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Empty: Story = {
    args: { label: 'Rechtsvorm', before: '', after: 'Besloten vennootschap' },
};
