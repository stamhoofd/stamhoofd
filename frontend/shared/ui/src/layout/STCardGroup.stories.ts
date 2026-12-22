import type { Meta, StoryObj } from '@storybook/vue3-vite';
import STThumbnail from '../typography/STThumbnail.vue';
import STCard from './STCard.vue';
import STCardGroup from './STCardGroup.vue';

const components: Record<string, any> = { STCard, STCardGroup, STThumbnail };

const meta = {
    title: 'Layout/STCardGroup',
    component: STCardGroup,
    subcomponents: { STCard },
    tags: ['autodocs'],
    parameters: {
        layout: 'padded',
        docs: {
            description: {
                component: 'Zet kaarten die samen horen onder elkaar met een vaste tussenruimte, of naast elkaar met `columns`. De groep houdt 15 px afstand van wat ervoor en erna komt, behalve als eerste of laatste element. Verhuisd uit `@stamhoofd/components`.',
            },
        },
    },
} satisfies Meta<typeof STCardGroup>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
    render: args => ({
        components,
        setup: () => ({ args }),
        template: `
            <STCardGroup v-bind="args">
                <STCard :selectable="true" title="Account" description="Gekoppeld met Scouts Voorbeeld">
                    <template #left><STThumbnail icon="key" variant="success" size="large" /></template>
                    <template #right><span class="button text">Wijzigen</span></template>
                </STCard>
                <STCard :selectable="true" title="Doelgroep" description="Nog niet gekozen">
                    <template #left><STThumbnail icon="group" variant="gray" size="large" /></template>
                    <template #right><span class="button text">Kiezen</span></template>
                </STCard>
                <STCard :selectable="true" :disabled="true" title="Tags" description="Kies eerst een doelgroep.">
                    <template #left><STThumbnail icon="label" variant="gray" size="large" /></template>
                </STCard>
            </STCardGroup>`,
    }),
};

/** Cards of at least 140 px next to each other. They wrap to the next line where there is no room. */
export const Columns: Story = {
    args: { columns: true },
    render: args => ({
        components,
        setup: () => ({ args }),
        template: `
            <STCardGroup v-bind="args">
                <STCard align="center">
                    <p class="style-title-list">124</p>
                    <p class="style-description-small">Toegevoegd</p>
                </STCard>
                <STCard align="center">
                    <p class="style-title-list">18</p>
                    <p class="style-description-small">Bijgewerkt</p>
                </STCard>
                <STCard align="center">
                    <p class="style-title-list">2</p>
                    <p class="style-description-small">Mislukt</p>
                </STCard>
            </STCardGroup>`,
    }),
};

export const ColumnsPhone: Story = {
    globals: { viewport: { value: 'phone', isRotated: false } },
    args: { columns: true },
    render: Columns.render,
};
