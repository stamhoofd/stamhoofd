import { defineComponent } from 'vue';
import STList from '../src/layout/STList.vue';
import STListItem from '../src/layout/STListItem.vue';
import STListItemArrow from '../src/layout/STListItemArrow.vue';
import STListItemTitle from '../src/layout/STListItemTitle.vue';
import STIllustration from '../src/typography/STIllustration.vue';
import STSecondaryText from '../src/typography/STSecondaryText.vue';
import { emailIllustration, groupIllustration, paymentIllustration } from './sampleImages.ts';

/** An overview of settings with an illustration before each row, for the stories of STList and STIllustration. */
export const IllustrationListExample = defineComponent({
    components: { STIllustration, STList, STListItem, STListItemArrow, STListItemTitle, STSecondaryText },
    setup: () => ({ groupIllustration, paymentIllustration, emailIllustration }),
    template: `
        <STList>
            <STListItem :selectable="true" left-align="center">
                <template #left><STIllustration :src="groupIllustration" /></template>
                <STListItemTitle :level="2" title="Inschrijvingsgroepen" />
                <STSecondaryText label="Leeftijdsgroepen, activiteiten en wachtlijsten" />
                <template #right><STListItemArrow /></template>
            </STListItem>
            <STListItem :selectable="true" left-align="center">
                <template #left><STIllustration :src="paymentIllustration" /></template>
                <STListItemTitle :level="2" title="Betaalmethodes" />
                <STSecondaryText label="Overschrijvingen en online betalingen" />
                <template #right><STListItemArrow /></template>
            </STListItem>
            <STListItem :selectable="true" left-align="center">
                <template #left><STIllustration :src="emailIllustration" /></template>
                <STListItemTitle :level="2" title="E-mailadressen" />
                <STSecondaryText label="De adressen waarmee je vereniging e-mails verstuurt, en waar antwoorden van leden en ouders toekomen" />
                <template #right><STListItemArrow /></template>
            </STListItem>
        </STList>`,
});
