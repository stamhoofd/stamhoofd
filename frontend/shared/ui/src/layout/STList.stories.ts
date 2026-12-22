import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { ref } from 'vue';
import STList from './STList.vue';
import STListItem from './STListItem.vue';
import STListItemArrow from './STListItemArrow.vue';
import STListItemTitle from './STListItemTitle.vue';
import STSecondaryText from '../typography/STSecondaryText.vue';

/** A fictional illustration, like the ones in @stamhoofd/assets. */
function sampleIllustration(shape: string) {
    return 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" stroke="#0053ff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">${shape}</svg>`);
}

const groupIllustration = sampleIllustration('<circle cx="22" cy="22" r="9"/><circle cx="44" cy="26" r="7"/><path d="M6 54c0-10 7-16 16-16s16 6 16 16M40 40c9-2 18 3 18 14"/>');
const paymentIllustration = sampleIllustration('<rect x="6" y="14" width="52" height="36" rx="6"/><path d="M6 26h52M16 40h12"/>');
const emailIllustration = sampleIllustration('<rect x="6" y="14" width="52" height="36" rx="6"/><path d="m8 18 24 18 24-18"/>');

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
        components: { STList, STListItem, STListItemArrow, STListItemTitle, STSecondaryText },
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
        components: { STList, STListItem, STListItemArrow, STListItemTitle, STSecondaryText },
        template: `
            <STList>
                <STListItem :selectable="true">
                    <template #left><span class="icon group" /></template>
                    <STListItemTitle title="Groepen" />
                    <STSecondaryText label="Leeftijdsgroepen en inschrijvingen" />
                    <template #right><STListItemArrow /></template>
                </STListItem>
                <STListItem :selectable="true" :disabled="true">
                    <template #left><span class="icon lock" /></template>
                    <STListItemTitle title="Betaalmethodes" />
                    <STSecondaryText label="Geen toegang" />
                    <template #right><STListItemArrow /></template>
                </STListItem>
            </STList>`,
    }),
};

export const Draggable: Story = {
    render: () => ({
        components: { STList, STListItem, STListItemArrow, STListItemTitle, STSecondaryText },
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
 * An overview of settings or choices. The illustration variant shows the images in the left slot at 32 px; center them
 * with `leftAlign="center"` on the rows. Replaces the `illustration-list` class.
 */
export const Illustration: Story = {
    args: {
        variant: 'illustration',
    },
    render: args => ({
        components: { STList, STListItem, STListItemArrow, STListItemTitle, STSecondaryText },
        setup: () => ({ args, groupIllustration, paymentIllustration, emailIllustration }),
        template: `
            <STList v-bind="args">
                <STListItem :selectable="true" left-align="center">
                    <template #left><img :src="groupIllustration" alt=""></template>
                    <STListItemTitle :level="2" title="Inschrijvingsgroepen" />
                    <STSecondaryText label="Leeftijdsgroepen, activiteiten en wachtlijsten" />
                    <template #right><STListItemArrow /></template>
                </STListItem>
                <STListItem :selectable="true" left-align="center">
                    <template #left><img :src="paymentIllustration" alt=""></template>
                    <STListItemTitle :level="2" title="Betaalmethodes" />
                    <STSecondaryText label="Overschrijvingen en online betalingen" />
                    <template #right><STListItemArrow /></template>
                </STListItem>
                <STListItem :selectable="true" left-align="center">
                    <template #left><img :src="emailIllustration" alt=""></template>
                    <STListItemTitle :level="2" title="E-mailadressen" />
                    <STSecondaryText label="De adressen waarmee je vereniging e-mails verstuurt, en waar antwoorden van leden en ouders toekomen" />
                    <template #right><STListItemArrow /></template>
                </STListItem>
            </STList>`,
    }),
};
