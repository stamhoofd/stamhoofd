import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import STList from './STList.vue';
import STListItem from './STListItem.vue';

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
        components: { STList, STListItem },
        template: `
            <STList>
                <STListItem>
                    <h3 class="style-title-list">Kapoenen</h3>
                    <p class="style-description-small">6 - 8 jaar</p>
                </STListItem>
                <STListItem>
                    <h3 class="style-title-list">Welpen</h3>
                    <p class="style-description-small">8 - 11 jaar</p>
                </STListItem>
            </STList>`,
    }),
};

export const Selectable: Story = {
    render: () => ({
        components: { STList, STListItem },
        template: `
            <STList>
                <STListItem :selectable="true">
                    <template #left><span class="icon group" /></template>
                    <h3 class="style-title-list">Groepen</h3>
                    <p class="style-description-small">Leeftijdsgroepen en inschrijvingen</p>
                    <template #right><span class="icon arrow-right-small gray" /></template>
                </STListItem>
                <STListItem :selectable="true" :disabled="true">
                    <template #left><span class="icon lock" /></template>
                    <h3 class="style-title-list">Betaalmethodes</h3>
                    <p class="style-description-small">Geen toegang</p>
                    <template #right><span class="icon arrow-right-small gray" /></template>
                </STListItem>
            </STList>`,
    }),
};

export const Draggable: Story = {
    render: () => ({
        components: { STList, STListItem },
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
                    <STListItem class="right-stack">
                        <h3 class="style-title-list">{{ item.name }}</h3>
                        <template #right><span class="button icon drag gray" aria-label="Verslepen" @click.stop /></template>
                    </STListItem>
                </template>
            </STList>`,
    }),
};
