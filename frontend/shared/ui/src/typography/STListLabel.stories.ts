import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STListLabel from './STListLabel.vue';

const meta = {
    title: 'Typography/STListLabel',
    component: STListLabel,
    tags: ['autodocs'],
    parameters: { layout: 'padded' },
    args: { icon: 'location', label: 'Ter plaatse' },
} satisfies Meta<typeof STListLabel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Neutral: Story = {};

export const LongLabel: Story = {
    args: { label: 'Afhalen aan de hoofdingang van het ontmoetingscentrum' },
};

export const Overview: Story = {
    render: () => ({
        components: { STListLabel },
        template: `
            <div style="display: grid; gap: 16px; justify-items: start; grid-template-columns: minmax(0, 1fr)">
                <div style="display: flex; flex-wrap: wrap; gap: 6px">
                    <STListLabel icon="new" icon-color="primary" label="Nieuw" />
                    <STListLabel icon="clock" icon-color="secondary" label="In behandeling" />
                    <STListLabel icon="box" icon-color="tertiary" label="Af te halen" />
                    <STListLabel icon="success" icon-color="success" label="Voltooid" />
                    <STListLabel icon="canceled" icon-color="error" label="Geannuleerd" />
                    <STListLabel icon="warning" icon-color="warning" label="Nog € 5,00" />
                </div>
                <div style="display: flex; flex-wrap: wrap; gap: 6px">
                    <STListLabel icon="date-time" label="za 14 dec, 19:30 – 20:00" />
                    <STListLabel icon="location" label="Ter plaatse" />
                    <STListLabel icon="card" label="Bancontact" />
                    <STListLabel icon="email" label="k.janssens@example.com" />
                    <STListLabel icon="smartphone" label="0472 11 22 33" />
                    <STListLabel icon="calendar" label="Besteld vandaag, 19:02" />
                </div>
                <STListLabel icon="location" label="Afhalen aan de hoofdingang van het ontmoetingscentrum" />
            </div>`,
    }),
};
