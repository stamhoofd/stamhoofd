import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import STCheckbox from './STCheckbox.vue';

const meta = {
    title: 'Inputs/STCheckbox',
    component: STCheckbox,
    tags: ['autodocs'],
    parameters: { layout: 'padded' },
} satisfies Meta<typeof STCheckbox>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
    render: args => ({
        components: { STCheckbox },
        setup: () => ({ args, selected: ref(false) }),
        template: '<STCheckbox v-bind="args" v-model="selected">E-mailadres</STCheckbox>',
    }),
};

export const States: Story = {
    render: () => ({
        components: { STCheckbox },
        setup: () => ({ email: ref(false), phone: ref(true), row: ref(false), line: ref(true), manual: ref(false) }),
        template: `
            <STCheckbox
                :model-value="email && phone"
                :indeterminate="email !== phone"
                @update:model-value="email = phone = $event"
            >Alle gegevens</STCheckbox>
            <STCheckbox v-model="email">E-mailadres</STCheckbox>
            <STCheckbox v-model="phone">Telefoonnummer</STCheckbox>
            <STCheckbox disabled :model-value="true">Naam</STCheckbox>
            <STCheckbox disabled>Geboortedatum</STCheckbox>
            <STCheckbox v-model="line" only-line>Enkel een vinkje</STCheckbox>
            <STCheckbox v-model="row" aria-label="Selecteer rij" />
            <STCheckbox v-model="manual">Toon ook de contactgegevens van alle ouders en voogden in deze lijst</STCheckbox>
            <STCheckbox manual :model-value="manual">Volgt de keuze hierboven</STCheckbox>`,
    }),
};

/** 16 px instead of 18 px, for compact rows such as menus. On touch screens, the boxes are 20 px and 22 px. */
export const Small: Story = {
    render: () => ({
        components: { STCheckbox },
        setup: () => ({ selected: ref(true), unselected: ref(false) }),
        template: `
            <STCheckbox v-model="selected" size="small">Kapoenen</STCheckbox>
            <STCheckbox v-model="unselected" size="small">Welpen</STCheckbox>
            <STCheckbox size="small" indeterminate>Alle leeftijdsgroepen</STCheckbox>`,
    }),
};
