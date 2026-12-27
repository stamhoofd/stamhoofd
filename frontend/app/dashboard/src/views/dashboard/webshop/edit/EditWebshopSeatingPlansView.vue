<template>
    <div class="st-view">
        <ViewNavigationBar :actions="actions" :title="title" />

        <main>
            <STTitle>{{ title }}</STTitle>
            <p>{{ $t('Op een zaalplan kiezen bezoekers zelf hun plaats. Koppel elk zaalplan aan de tickets waarvoor je het gebruikt.') }}</p>

            <STMessageBox v-if="seatingPlans.length === 0">
                {{ $t('Deze webshop heeft nog geen zaalplannen.') }}
            </STMessageBox>

            <STList v-else>
                <STListItem v-for="plan of seatingPlans" :key="plan.id" selectable left-align="center" data-testid="seating-plan-row" @click="editSeatingPlan(plan)">
                    <template #left>
                        <STThumbnail icon="seat" variant="gray" size="large" />
                    </template>

                    <STListItemTitle :title="plan.name || $t('%CL')" :level="2" />
                    <STSecondaryText v-if="plan.seatCount > 1" :label="plan.seatCount + ' ' + $t('%UL')" />
                    <STSecondaryText :label="getUsageDescription(plan)" />

                    <template #right>
                        <STListItemArrow />
                    </template>
                </STListItem>
            </STList>

            <input ref="fileInput" type="file" hidden accept=".plan" data-testid="seating-plan-file-input" @change="importSeatingPlan">
        </main>
    </div>
</template>

<script lang="ts" setup>
import { usePresent } from '@stamhoofd/browser-navigation';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { useRequiredOrganization } from '@stamhoofd/components/hooks/useOrganization.ts';
import ViewNavigationBar from '@stamhoofd/components/navigation/ViewNavigationBar.vue';
import type { SecondaryViewAction } from '@stamhoofd/components/navigation/viewActions.ts';
import { ContextMenu, ContextMenuItem } from '@stamhoofd/components/overlays/ContextMenu.ts';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { SeatingPlan } from '@stamhoofd/structures';
import { PrivateWebshop, WebshopMetaData } from '@stamhoofd/structures';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STListItemArrow from '@stamhoofd/ui/layout/STListItemArrow.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { Sorter } from '@stamhoofd/utility';
import { computed, ref, useTemplateRef } from 'vue';

import type { WebshopManager } from '../WebshopManager';
import { createSeatingPlan, withNewId } from './seating/createSeatingPlan';
import { getOtherSeatingPlans } from './seating/otherSeatingPlans';
import { readSeatingPlanFile } from './seating/readSeatingPlanFile';

const props = defineProps<{
    webshopManager: WebshopManager;
}>();

const title = $t('Zaalplannen');
const present = usePresent();
const organization = useRequiredOrganization();
const fileInput = useTemplateRef<HTMLInputElement>('fileInput');
const importing = ref(false);
const webshop = computed(() => props.webshopManager.webshop!);
const seatingPlans = computed(() => webshop.value.meta.seatingPlans.slice().sort((a, b) => Sorter.byStringProperty(a, b, 'name')));

// Not the ones with the same name: these are often a copy of a seating plan this webshop already has
const copyChoices = computed(() => getOtherSeatingPlans(organization.value, webshop.value.id)
    .filter(o => !seatingPlans.value.some(p => p.name === o.seatingPlan.name))
    .sort((a, b) => Sorter.byStringValue(a.seatingPlan.name, b.seatingPlan.name)));

const actions = computed<SecondaryViewAction[]>(() => [
    { name: $t('%UN'), icon: 'add', placement: 'icon', testId: 'add-seating-plan-button', action: () => addSeatingPlan(createSeatingPlan()) },
    { name: $t('%UO'), icon: 'upload', loading: importing.value, action: () => fileInput.value?.click() },
    { name: $t('Kopieer van andere webshop'), icon: 'copy', enabled: copyChoices.value.length > 0, action: chooseSeatingPlanToCopy },
]);

function getProductsUsing(plan: SeatingPlan) {
    return webshop.value.products.filter(p => p.seatingPlanId === plan.id);
}

function getUsageDescription(plan: SeatingPlan) {
    // Performances often have a ticket with the same name for every date
    const names = new Set(getProductsUsing(plan).map(p => p.name || $t('%CL')));
    if (names.size === 0) {
        return $t('Nog niet gekoppeld aan een ticket');
    }
    return $t('Gebruikt voor {tickets}', { tickets: [...names].join(', ') });
}

async function saveWebshop(patch: AutoEncoderPatchType<PrivateWebshop>) {
    await props.webshopManager.patchWebshop(patch);
    new Toast($t('%Uk'), 'success green').show();
}

function editSeatingPlan(seatingPlan: SeatingPlan) {
    present({
        components: [
            AsyncComponent(() => import('./seating/EditSeatingPlanView.vue'), {
                webshop: webshop.value,
                seatingPlan,
                isNew: false,
                linkProducts: true,
                saveHandler: saveWebshop,
                deleteHandler: async () => {
                    // Another administrator can have linked a ticket in the meantime
                    await props.webshopManager.loadWebshop(false);
                    if (getProductsUsing(seatingPlan).length > 0) {
                        throw new SimpleError({
                            code: 'seating_plan_in_use',
                            message: 'The seating plan is still used by a product',
                            human: $t('Dit zaalplan wordt nog gebruikt door een ticket. Ontkoppel eerst alle tickets en sla op.'),
                        });
                    }

                    const meta = WebshopMetaData.patch({});
                    meta.seatingPlans.addDelete(seatingPlan.id);
                    await saveWebshop(PrivateWebshop.patch({ meta }));
                },
            }),
        ],
        modalDisplayStyle: 'popup',
    }).catch(reportCaughtException('browser.navigation.present'));
}

async function importSeatingPlan() {
    const input = fileInput.value!;
    const file = input.files?.[0];
    if (!file || importing.value) {
        return;
    }

    importing.value = true;
    try {
        addSeatingPlan(await readSeatingPlanFile(file));
    } catch (e) {
        Toast.fromError(e).show();
    } finally {
        importing.value = false;
        // Otherwise choosing the same file again does nothing
        input.value = '';
    }
}

async function chooseSeatingPlanToCopy(button: HTMLElement) {
    await new ContextMenu([
        copyChoices.value.map(choice => new ContextMenuItem({
            name: choice.seatingPlan.name || $t('%CL'),
            description: choice.webshop.meta.name,
            action: () => addSeatingPlan(withNewId(choice.seatingPlan)),
        })),
    ]).show({ button, xPlacement: 'left', yPlacement: 'bottom' });
}

/** Opens a new, imported or copied seating plan in the editor. It is only added to the webshop when it is saved there. */
function addSeatingPlan(seatingPlan: SeatingPlan) {
    const meta = WebshopMetaData.patch({});
    meta.seatingPlans.addPut(seatingPlan);
    const addPatch = PrivateWebshop.patch({ meta });

    present({
        components: [
            AsyncComponent(() => import('./seating/EditSeatingPlanView.vue'), {
                webshop: webshop.value.patch(addPatch),
                seatingPlan,
                isNew: true,
                linkProducts: true,
                saveHandler: (patch: AutoEncoderPatchType<PrivateWebshop>) => saveWebshop(addPatch.patch(patch)),
            }),
        ],
        modalDisplayStyle: 'popup',
    }).catch(reportCaughtException('browser.navigation.present'));
}
</script>
