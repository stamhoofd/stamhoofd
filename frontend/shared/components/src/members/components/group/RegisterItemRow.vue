<template>
    <STListItem class="right-stack" :selectable="canEdit" data-testid="register-item-row" @click="canEdit ? editMe() : undefined">
        <template v-if="showGroup" #left>
            <RegistrationGroupThumbnail :group="item.group" :badge="item.replaceRegistrations.length ? { icon: 'sync' } : undefined" />
        </template>
        <template v-else #left>
            <MemberThumbnail :member="item.member" :badge="item.group.type === GroupType.WaitingList ? { icon: 'clock' } : (item.replaceRegistrations.length ? { icon: 'sync' } : null)" />
        </template>

        <template v-if="showGroup">
            <p class="style-title-prefix-list">
                {{ item.organization.name }}
            </p>

            <h3 class="style-title-list">
                {{ item.group.settings.name }}
                <span v-if="item.group.settings.period && item.group.type === GroupType.Membership" class="title-suffix">{{ item.group.settings.period.nameShort }}</span>
            </h3>

            <p class="style-description-small">
                {{ item.member.patchedMember.name }}
            </p>
        </template>
        <template v-else>
            <h3 class="style-title-list">
                {{ item.member.patchedMember.name }}
            </h3>
        </template>

        <p v-if="description" class="style-description-small pre-wrap" v-text="description" />

        <RegisterItemChoiceDropdown v-if="inlineChoice" :item="item" :choice="inlineChoice" />

        <template v-if="showTotalPrice">
            <footer>
                <p class="style-price" data-testid="register-item-price">
                    {{ formatPrice(item.totalPrice) }}
                </p>
            </footer>
        </template>

        <template v-if="item.calculatedPriceDueLater > 0">
            <footer>
                <p class="style-price">
                    {{ formatPrice(item.calculatedPriceDueLater) }} {{ $t('%fd') }}
                </p>
            </footer>
        </template>

        <template #right>
            <button class="button icon trash gray" type="button" @click.stop="deleteMe()" />
            <button v-if="canEdit" class="button icon edit gray" type="button" />
        </template>

        <template v-if="missingData.length || item.cartError" #footer>
            <!-- In separate blocks, because the footer can't space message boxes that are next to each other -->
            <div v-if="missingData.length">
                <STMessageBox variant="error" size="small" data-testid="register-item-missing-data">
                    {{ $t('Ontbrekende gegevens: {fields}', {fields: Formatter.joinLast(missingData, ', ', ' ' + $t('%M1') + ' ')}) }}
                    <template #button>
                        <STButton variant="outline" size="small">
                            {{ $t('Aanvullen') }}
                        </STButton>
                    </template>
                </STMessageBox>
            </div>
            <div v-if="item.cartError">
                <STMessageBox variant="error" size="small">
                    {{ item.cartError.getHuman() }}
                    <template v-if="canEdit" #button>
                        <STButton variant="outline" size="small">
                            {{ $t('%fe') }}
                        </STButton>
                    </template>
                </STMessageBox>
            </div>
        </template>
    </STListItem>
</template>

<script setup lang="ts">
import type { RegisterItem } from '@stamhoofd/structures';
import { GroupType } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';
import { useAppContext } from '#context/appContext.ts';
import { useContext } from '#hooks/useContext.ts';
import { getRegisterItemMissingData } from '#members/checkout/registerItemInput.ts';
import { useCheckoutRegisterItem } from '#members/checkout/useCheckoutRegisterItem.ts';
import RegisterItemChoiceDropdown from './RegisterItemChoiceDropdown.vue';
import MemberThumbnail from '#thumbnails/MemberThumbnail.vue';
import RegistrationGroupThumbnail from '#thumbnails/RegistrationGroupThumbnail.vue';

const props = withDefaults(
    defineProps<{
        item: RegisterItem;
        showGroup?: boolean;
    }>(),
    {
        showGroup: true,
    },
);

const app = useAppContext();
const context = useContext();
const isAdmin = app === 'dashboard' || app === 'admin';

// Members always complete their data before an item is added to the cart, admins can add members to the cart directly
const missingData = computed(() => isAdmin ? getRegisterItemMissingData(props.item, context.value) : []);

// We do some caching here to prevent too many calculations on cart changes
const canEdit = computed(() => props.item.showItemView || missingData.value.length > 0);

/**
 * When there is only one thing to choose, admins can change it in the cart without opening the register item view.
 */
const inlineChoice = computed(() => isAdmin ? props.item.getSingleChoice() : null);

// The price dropdown already shows the price, so it is not repeated when the total is the same
const showTotalPrice = computed(() => {
    if (props.item.totalPrice === 0) {
        return false;
    }
    if (inlineChoice.value?.type === 'price') {
        return props.item.totalPrice !== props.item.groupPrice.price.forMember(props.item.member);
    }
    return true;
});

// The inline choice already shows the selected price or option
const description = computed(() => props.item.getDescription({ excludeSingleChoice: !!inlineChoice.value }));

const checkoutRegisterItem = useCheckoutRegisterItem();

async function deleteMe() {
    props.item.checkout.remove(props.item);
}

async function editMe() {
    await checkoutRegisterItem({
        item: props.item,
        startCheckoutFlow: false,
        displayOptions: { action: 'present', modalDisplayStyle: 'popup' },
    });
}

</script>
