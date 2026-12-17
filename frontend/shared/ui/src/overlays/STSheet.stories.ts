import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import STFilterButton from '#actions/STFilterButton.vue';
import STSheet from './STSheet.vue';

const meta = {
    title: 'Overlays/STSheet',
    component: STSheet,
    tags: ['autodocs'],
    argTypes: { open: { control: false }, anchor: { control: false } },
    args: { title: 'Filter', closeLabel: 'Sluiten', open: false },
    parameters: { layout: 'padded' },
    render: args => ({
        components: { STSheet, STFilterButton },
        setup: () => ({ args, open: ref(args.open), anchor: ref<HTMLElement>() }),
        template: `
            <STFilterButton @click="anchor = $event.currentTarget; open = true" />
            <STSheet v-bind="args" v-model:open="open" :anchor="anchor">
                Geen filters
            </STSheet>
        `,
    }),
} satisfies Meta<typeof STSheet>;

export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
