<template>
    <STListItem :selectable="!disabled" :disabled="disabled" class="right-stack" @click="toggleRow">
        <template #left>
            <div v-if="showProfilePictures" class="checkbox-with-thumbnail">
                <Checkbox v-model="checked" :disabled="disabled" @click.stop />
                <MemberThumbnail :member="member" />
            </div>
            <Checkbox v-else v-model="checked" :disabled="disabled" @click.stop />
        </template>

        <h3 class="style-title-list ">
            {{ member.patchedMember.name }}
        </h3>

        <template v-if="app !== 'registration'">
            <p v-if="member.patchedMember.details.birthDay" class="style-description-small">
                {{ formatDate(member.patchedMember.details.birthDay, true) }}
            </p>
            <p class="style-description-small" v-if="!checked">
                {{ member.registrationDescription }}
            </p>
        </template>

        <p v-if="!checked && validationError" class="style-description-small">
            {{ validationError }}
        </p>

        <p v-if="!checked && validationWarning" class="style-description-small">
            {{ validationWarning }}
        </p>

        <p v-if="checked && checkedDescription" class="style-description-small pre-wrap" v-text="checkedDescription" />

        <RegisterItemChoiceDropdown v-if="checked && singleChoice" :item="registerItem" :choice="singleChoice" />

        <template #right>
            <span v-if="(registerItem?.group.type === GroupType.WaitingList) || (!disabled && validationError)" class="icon tiny clock gray" />
            <button v-if="checked && registerItem?.showItemView" type="button" class="button icon edit gray" @click.stop="editRegisterItem" />
        </template>

        <template v-if="checked && registerItem.cartError" #footer>
            <STMessageBox variant="error" size="small">
                {{ registerItem.cartError.getHuman() }}
            </STMessageBox>
        </template>
    </STListItem>
</template>

<script setup lang="ts">
import { reportCaughtException } from '#errors/reportCaughtException';
import type { Group, Organization, PlatformMember, RegisterCheckout } from '@stamhoofd/structures';
import { GroupType, RegisterItem } from '@stamhoofd/structures';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import { computed } from 'vue';
import { registerItemNeedsInput } from '#members/checkout/registerItemInput.ts';
import { useCheckoutRegisterItem } from '#members/checkout/useCheckoutRegisterItem.ts';
import { loadFamilyIfNeeded } from '#members/hooks/useLoadFamily.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { useAppContext } from '#context/appContext.ts';
import { useContext } from '#hooks/useContext.ts';
import { useFeatureFlagComputed } from '#hooks/useFeatureFlag.ts';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import MemberThumbnail from '#thumbnails/MemberThumbnail.vue';
import { profilePictureFeatureFlag } from '@stamhoofd/structures/helpers/profilePictureFeature.js';
import RegisterItemChoiceDropdown from './RegisterItemChoiceDropdown.vue';

const props = defineProps<{
    group: Group;
    member: PlatformMember;
    groupOrganization: Organization;
    checkout: RegisterCheckout;
}>();

const app = useAppContext();
const isAdmin = app === 'dashboard' || app === 'admin';
const context = useContext();
const hasProfilePictures = useFeatureFlagComputed(profilePictureFeatureFlag);
const showProfilePictures = computed(() => isAdmin && hasProfilePictures.value);
const owner = useRequestOwner();

// We do some caching here to prevent too many calculations on cart changes
const inCartRegisterItem = computed(() => props.member.family.checkout.cart.getMemberAndGroup(props.member.id, props.group.id));
const inCartRegisterWaitingListItem = computed(() => props.group.waitingList ? props.member.family.checkout.cart.getMemberAndGroup(props.member.id, props.group.waitingList.id) : null);

// If the system decides that you should register for the waiting list, we should still show the correct error messages from the original register item
const validateRegisterItem = computed(() => inCartRegisterItem.value ?? RegisterItem.defaultFor(props.member, props.group, props.groupOrganization));

const registerItem = computed(() => {
    if (inCartRegisterItem.value) {
        return inCartRegisterItem.value;
    }
    if (inCartRegisterWaitingListItem.value) {
        return inCartRegisterWaitingListItem.value;
    }

    if (!!validateRegisterItem.value.validationError && !validateRegisterItem.value.validationErrorForWaitingList && !!props.group.waitingList) {
        return RegisterItem.defaultFor(props.member, props.group.waitingList, props.groupOrganization);
    }
    return RegisterItem.defaultFor(props.member, props.group, props.groupOrganization);
});

const validationError = computed(() => inCartRegisterItem.value ? null : (registerItem.value.validationError ?? validateRegisterItem.value.validationError));
const canRegister = computed(() => inCartRegisterItem.value || inCartRegisterWaitingListItem.value ? true : (!registerItem.value.validationError));
const validationWarning = computed(() => validationError.value ? null : registerItem.value.validationWarning);

/**
 * Admins change the only choice of a selected member with a dropdown in the row, instead of the register item view.
 */
const singleChoice = computed(() => isAdmin ? registerItem.value.getSingleChoice() : null);

/**
 * Choices that need the register item view. A single choice is made with the dropdown in the row.
 */
const hasChoicesInView = computed(() => isAdmin && registerItem.value.hasChoices && !singleChoice.value);

const checkedDescription = computed(() => registerItem.value.getDescription({ excludeSingleChoice: !!singleChoice.value }));

const disabled = computed(() => {
    return !canRegister.value;
});
const checkoutRegisterItem = useCheckoutRegisterItem();

const checked = computed({
    get: () => !!inCartRegisterItem.value || !!inCartRegisterWaitingListItem.value,
    set: (value: boolean) => {
        if (!value) {
            props.member.family.checkout.removeMemberAndGroup(props.member.id, props.group.id);
            if (props.group.waitingList) {
                props.member.family.checkout.removeMemberAndGroup(props.member.id, props.group.waitingList.id);
            }

            // An empty cart forgets its organization, after which no member could be selected anymore in this list
            if (!props.checkout.singleOrganization) {
                props.checkout.setDefaultOrganization(props.groupOrganization);
            }
        } else {
            select({ showChoices: false }).catch(reportCaughtException('browser.components.register_item_checkbox_row'));
        }
    },
});

/**
 * Adds the member with the default choices, unless something needs to be filled in first.
 * With showChoices, choices that need the register item view are shown first. A single choice uses the dropdown in the row.
 */
async function select({ showChoices }: { showChoices: boolean }) {
    const item = registerItem.value;

    if (app === 'registration') {
        await editRegisterItem();
        return;
    }

    // The records configuration of the group only applies to member data checks if the item is pending or in the cart
    props.member.family.pendingRegisterItems = [item];

    if (registerItemNeedsInput(item, context.value) || (showChoices && hasChoicesInView.value)) {
        await editRegisterItem();
        return;
    }

    try {
        if (item.groupPrice.bundleDiscounts.size > 0) {
            // Bundle discounts depend on the registrations of the whole family
            await loadFamilyIfNeeded({ member: props.member, context: context.value, owner }, { shouldRetry: false });
        }
        props.checkout.add(item);
    } catch (e) {
        Toast.fromError(e).show();
    } finally {
        props.member.family.pendingRegisterItems = [];
    }
}

async function toggleRow() {
    if (checked.value) {
        if (hasChoicesInView.value) {
            await editRegisterItem();
            return;
        }

        // Deselect
        checked.value = false;
        return;
    }

    if (disabled.value) {
        return;
    }

    await select({ showChoices: true });
}

async function editRegisterItem() {
    if (disabled.value) {
        return;
    }

    await checkoutRegisterItem({
        item: registerItem.value,
        startCheckoutFlow: false,
        displayOptions: { action: 'present', modalDisplayStyle: 'popup' },
    });
}

</script>

<style scoped lang="scss">
.checkbox-with-thumbnail {
    display: flex;
    align-items: flex-start;
    gap: 15px;
}
</style>
