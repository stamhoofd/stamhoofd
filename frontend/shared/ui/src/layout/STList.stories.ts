import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import { IllustrationListExample } from '../../tests/illustrationListExample.ts';
import STIcon from '../typography/STIcon.vue';
import STSecondaryText from '../typography/STSecondaryText.vue';
import STList from './STList.vue';
import STListItem from './STListItem.vue';
import STListItemArrow from './STListItemArrow.vue';
import STListItemTitle from './STListItemTitle.vue';

const meta = {
    title: 'Layout/STList',
    component: STList,
    subcomponents: { STListItem },
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
    },
} satisfies Meta<typeof STList>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
    render: () => ({
        components: { STList, STListItem, STListItemTitle, STSecondaryText },
        template: `
            <STList>
                <STListItem>
                    <STListItemTitle title="Kapoenen" />
                    <STSecondaryText label="6 - 8 jaar" />
                </STListItem>
                <STListItem>
                    <STListItemTitle title="Welpen" />
                    <STSecondaryText label="8 - 11 jaar" />
                </STListItem>
            </STList>`,
    }),
};

export const Selectable: Story = {
    render: () => ({
        components: { STIcon, STList, STListItem, STListItemArrow, STListItemTitle, STSecondaryText },
        template: `
            <STList>
                <STListItem :selectable="true">
                    <template #left><STIcon name="group" /></template>
                    <STListItemTitle title="Groepen" />
                    <STSecondaryText label="Leeftijdsgroepen en inschrijvingen" />
                    <template #right><STListItemArrow /></template>
                </STListItem>
                <STListItem :selectable="true" :disabled="true">
                    <template #left><STIcon name="lock" /></template>
                    <STListItemTitle title="Betaalmethodes" />
                    <STSecondaryText label="Geen toegang" />
                    <template #right><STListItemArrow /></template>
                </STListItem>
            </STList>`,
    }),
};

export const Draggable: Story = {
    render: () => ({
        components: { STList, STListItem, STListItemTitle },
        setup: () => ({
            items: ref([
                { id: '1', name: 'Kapoenen' },
                { id: '2', name: 'Welpen' },
                { id: '3', name: 'Jonggivers' },
            ]),
        }),
        template: `
            <STList v-model="items" :draggable="true">
                <template #item="{ item }">
                    <STListItem right-layout="stack">
                        <STListItemTitle :title="item.name" />
                        <template #right><span class="button icon drag gray" aria-label="Verslepen" @click.stop /></template>
                    </STListItem>
                </template>
            </STList>`,
    }),
};

/**
 * An overview of settings or choices, with an `STIllustration` in the left slot; center it with `leftAlign="center"`
 * on the rows. Replaces the `illustration-list` class with an `<img>` in the rows.
 */
export const Illustration: Story = {
    render: () => IllustrationListExample,
};
