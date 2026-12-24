import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import STFilterButton from '../actions/STFilterButton.vue';
import STSearchBar from './STSearchBar.vue';

const meta = {
    title: 'Inputs/STSearchBar',
    component: STSearchBar,
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
    },
} satisfies Meta<typeof STSearchBar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
    render: args => ({
        components: { STSearchBar },
        setup: () => ({ args, query: ref('') }),
        template: '<STSearchBar v-bind="args" v-model="query" />',
    }),
};

export const WithFilterButton: Story = {
    render: args => ({
        components: { STSearchBar, STFilterButton },
        setup: () => ({ args, query: ref(''), filtered: ref(false) }),
        template: `
            <STSearchBar v-bind="args" v-model="query">
                <STFilterButton :active="filtered" @click="filtered = !filtered" />
            </STSearchBar>`,
    }),
};

/** The table and its menus live in ModernTableView in the app. */
export const WithFilterAndDisplay: Story = {
    render: args => ({
        components: { STSearchBar, STFilterButton },
        setup: () => ({ args, query: ref('') }),
        template: `
            <STSearchBar v-bind="args" v-model="query">
                <STFilterButton />
                <STFilterButton label="Weergave" icon="sliders" active active-description="Groepering actief" />
            </STSearchBar>`,
    }),
};
