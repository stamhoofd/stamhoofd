import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import STFilterButton from '#actions/STFilterButton.vue';
import STMenu from './STMenu.vue';
import STMenuItem from './STMenuItem.vue';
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

/** A short menu below a trigger at the left. On a phone it is as high as its content. */
export const ShortMenu: Story = {
    args: { title: 'Sorteren', variant: 'menu', align: 'start', height: 'content' },
    render: args => ({
        components: { STSheet, STFilterButton, STMenu, STMenuItem },
        setup: () => ({ args, open: ref(args.open), anchor: ref<HTMLElement>(), value: ref('Naam'), options: ['Naam', 'Datum', 'Bedrag'] }),
        template: `
            <STFilterButton label="Sorteren" icon="arrow-swap" @click="anchor = $event.currentTarget; open = true" />
            <STSheet v-bind="args" v-model:open="open" :anchor="anchor">
                <STMenu disable-pop label="Sorteren">
                    <STMenuItem v-for="option of options" :key="option" :label="option" check="checkmark" :checked="option === value" @click="value = option; open = false" />
                </STMenu>
            </STSheet>
        `,
    }),
};
