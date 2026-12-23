<template>
    <SaveView :title="title" :save-text="$t('%1Pz')" save-icon-right="success" :loading="saving" :prefer-large-button="true" @save="goNext">
        <aside class="style-title-prefix">
            {{ $t('%1WP', { current: props.stepNumber.toString(), total: props.stepCount.toString() }) }}
        </aside>
        <h1>
            {{ title }}
        </h1>
        <p>
            {{ $t('%1cp') }}
        </p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STList>
            <STListItem v-for="group in groups" :key="group.id" element-name="label" class="right-stack" :selectable="true" @contextmenu.prevent="openMenu($event, group)">
                <template #left>
                    <GroupThumbnail :group="group" />
                </template>

                <h3 class="style-title-list">
                    {{ group.settings.name }}
                </h3>

                <template #right>
                    <span v-if="hasMultiplePrices(group)" v-tooltip="$t('%1d5')" class="style-tag">
                        {{ $t('%1Xy') }}
                    </span>
                    <PriceInput
                        v-else
                        :model-value="getPrice(group)"
                        :placeholder="$t('%1Mn')"
                        @update:model-value="setPrice(group, $event)"
                    />

                    <button v-tooltip="$t('%xU')" class="button icon settings gray small" type="button" @click.stop="openSettings(group)" />
                    <button v-tooltip="$t('%GZ')" class="button icon more gray small" type="button" @click.stop="openMenu($event, group)" />
                </template>
            </STListItem>
        </STList>
    </SaveView>
</template>

<script setup lang="ts">
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import PriceInput from '@stamhoofd/components/inputs/PriceInput.vue';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import { useNavigationActions } from '@stamhoofd/components/types/NavigationActions';
import { usePatchOrganizationPeriod } from '@stamhoofd/components/hooks/networking/usePatchOrganizationPeriod';
import { Group, GroupPrice, GroupSettings, OrganizationRegistrationPeriod, ReduceablePrice } from '@stamhoofd/structures';
import { computed, reactive, ref } from 'vue';
import { useGroupActions } from '../members/useGroupActions';
import type { OnboardingStepProps } from './OnboardingStepProps';
import GroupThumbnail from '@stamhoofd/components/thumbnails/GroupThumbnail.vue';

const props = defineProps<OnboardingStepProps>();
const navigationActions = useNavigationActions();
const patchOrganizationPeriod = usePatchOrganizationPeriod();
const getGroupActions = useGroupActions();
const errors = useErrors();
const saving = ref(false);

const title = $t('%1Wq');

const viewModel = props.viewModel;
const groups = computed(() => viewModel.membershipGroups);

// Local edits of the single default price per group ID (in cents); absent entries are unchanged.
const priceValues = reactive(new Map<string, number>());

function hasMultiplePrices(group: Group) {
    return group.settings.prices.length !== 1;
}

function getPrice(group: Group): number {
    return priceValues.get(group.id) ?? group.settings.prices[0]?.price.price ?? 0;
}

function setPrice(group: Group, value: number) {
    priceValues.set(group.id, value);
}

function openSettings(group: Group) {
    getGroupActions({ group, period: viewModel.period }).editGroup().catch(reportCaughtException('browser.dashboard.onboarding_group_prices_view'));
}

function openMenu(event: MouseEvent, group: Group) {
    getGroupActions({ group, period: viewModel.period }).showMenu(event).catch(reportCaughtException('browser.dashboard.onboarding_group_prices_view'));
}

async function goNext() {
    if (saving.value) {
        return;
    }
    saving.value = true;
    errors.errorBox = null;

    try {
        const periodPatch = OrganizationRegistrationPeriod.patch({ id: viewModel.period.id });
        let hasChanges = false;

        for (const group of groups.value) {
            if (hasMultiplePrices(group)) {
                continue;
            }
            const currentPrice = group.settings.prices[0];
            const newValue = priceValues.get(group.id);
            if (newValue === undefined || newValue === currentPrice.price.price) {
                continue;
            }

            const settings = GroupSettings.patch({});
            settings.prices.addPatch(GroupPrice.patch({
                id: currentPrice.id,
                price: ReduceablePrice.patch({ price: newValue }),
            }));
            periodPatch.groups.addPatch(Group.patch({ id: group.id, settings }));
            hasChanges = true;
        }

        if (hasChanges) {
            await patchOrganizationPeriod(viewModel.period, periodPatch);
        }

        await props.saveHandler(navigationActions);
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        saving.value = false;
    }
}
</script>
