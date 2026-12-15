<template>
    <div class="container">
        <hr>
        <h2 class="style-with-button">
            <div>
                {{ title }}
            </div>
            <div>
                <button class="button text" type="button" @click="addTimeSlot">
                    <span class="icon add" />
                    <span>{{ $t('%TE') }}</span>
                </button>
            </div>
        </h2>
        <slot />

        <p v-if="timeSlots.timeSlots.length === 0" class="info-box">
            {{ $t('%TF') }}
        </p>
        <p v-if="timeSlots.timeSlots.length === 1" class="info-box">
            {{ $t('%TG') }}
        </p>

        <STList>
            <STListItem v-for="timeSlot in sortedSlots" :key="timeSlot.id" :selectable="true" class="right-stack" @click="editTimeSlot(timeSlot)">
                <h3 class="style-title-list">
                    {{ formatDate(timeSlot.date) }}
                </h3>
                <p class="style-description-small">
                    {{ formatMinutes(timeSlot.startTime) }}
                    - {{ formatMinutes(timeSlot.endTime) }}
                </p>

                <template #right>
                    <span v-if="timeSlot.maxOrders" class="style-tag">{{ timeSlot.usedOrders }} / {{ timeSlot.maxOrders }}</span>
                    <span v-if="timeSlot.maxPersons" class="style-tag">{{ timeSlot.usedPersons }} / {{ timeSlot.maxPersons }}p</span>
                    <span class="icon arrow-right-small gray" />
                </template>
            </STListItem>
        </STList>
    </div>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { ComponentWithProperties, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import type { PrivateWebshop } from '@stamhoofd/structures';
import { WebshopTimeSlot, WebshopTimeSlots } from '@stamhoofd/structures';

import { computed } from 'vue';

const props = defineProps<{
    title: string;
    timeSlots: WebshopTimeSlots;
    webshop: PrivateWebshop;
}>();

const present = usePresent();

const emits = defineEmits<{
    (e: 'patch', patch: AutoEncoderPatchType<WebshopTimeSlots>): void;
}>();

function addPatch(patch: AutoEncoderPatchType<WebshopTimeSlots>) {
    emits('patch', patch);
}

const sortedSlots = computed(() => props.timeSlots.timeSlots.slice().sort(WebshopTimeSlot.sort));

function addTimeSlot() {
    const timeSlot = WebshopTimeSlot.create({
        date: new Date(),
    });
    const p = WebshopTimeSlots.patch({});
    p.timeSlots.addPut(timeSlot);

    present(AsyncComponent(() => import('./EditTimeSlotView.vue'), { timeSlots: props.timeSlots.patch(p), isNew: true, webshop: props.webshop, timeSlot, saveHandler: (patch: AutoEncoderPatchType<WebshopTimeSlots>) => {
        // Merge both patches
        addPatch(p.patch(patch));

        // TODO: if webshop is saveable: also save it. But maybe that should not happen here but in a special type of emit?
    } }).setDisplayStyle('sheet')).catch(reportCaughtException('browser.navigation.present'));
}

function editTimeSlot(timeSlot: WebshopTimeSlot) {
    present(AsyncComponent(() => import('./EditTimeSlotView.vue'), { timeSlots: props.timeSlots, isNew: false, webshop: props.webshop, timeSlot, saveHandler: (patch: AutoEncoderPatchType<WebshopTimeSlots>) => {
        addPatch(patch);

        // TODO: if webshop is saveable: also save it. But maybe that should not happen here but in a special type of emit?
    } }).setDisplayStyle('sheet')).catch(reportCaughtException('browser.navigation.present'));
}
</script>
