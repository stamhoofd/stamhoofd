import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STTitle from './STTitle.vue';

const meta = {
    title: 'Typography/STTitle',
    component: STTitle,
    tags: ['autodocs'],
    args: {
        level: 1,
        size: 'default',
    },
    render: args => ({
        components: { STTitle },
        setup: () => ({ args }),
        template: '<div class="st-view"><main><STTitle v-bind="args">Leden</STTitle><p>Alle leden die ingeschreven zijn voor dit werkjaar.</p></main></div>',
    }),
} satisfies Meta<typeof STTitle>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ViewTitle: Story = {};

export const WithPrefix: Story = {
    args: {
        prefix: 'Groep',
    },
};

export const WithSuffix: Story = {
    render: args => ({
        components: { STTitle },
        setup: () => ({ args }),
        template: '<div class="st-view"><main><STTitle v-bind="args">Kapoenen<template #suffix>24 leden</template></STTitle></main></div>',
    }),
};

export const SectionWithActions: Story = {
    args: {
        level: 2,
    },
    render: args => ({
        components: { STTitle },
        setup: () => ({ args }),
        template: `
            <div class="st-view"><main>
                <STTitle v-bind="args">
                    Verantwoordelijkheden
                    <template #actions>
                        <button class="button icon add gray" type="button" aria-label="Toevoegen" />
                    </template>
                </STTitle>
                <p>Kies wie welke verantwoordelijkheden heeft.</p>
            </main></div>`,
    }),
};
