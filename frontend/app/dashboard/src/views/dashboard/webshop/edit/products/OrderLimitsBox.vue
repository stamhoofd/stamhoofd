<template>
    <!-- Few webshops need this: it is added from the menu of the view, and only listed once it is used -->
    <template v-if="limits.length > 0">
        <STSeparator />
        <STTitle :level="2">
            {{ getOrderLimitTitle(webshop) }}
        </STTitle>
        <STList>
            <STListItem v-for="limit of limits" :key="limit.id" :selectable="true" data-testid="order-limit" @click="editLimit(limit)">
                <STListItemTitle :title="$t('Maximaal {count}', { count: Formatter.integer(limit.maximum) })" />
                <STSecondaryText :label="getDescription(limit)" />
                <template #right>
                    <STListItemArrow />
                </template>
            </STListItem>
        </STList>
    </template>
</template>

<script lang="ts" setup>
import { usePresent } from '@stamhoofd/browser-navigation';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { PrivateWebshop, WebshopMetaData, WebshopTicketType } from '@stamhoofd/structures';
import type { OrderLimitSelection } from '@stamhoofd/structures/webshops/OrderLimit.js';
import { OrderLimit } from '@stamhoofd/structures/webshops/OrderLimit.js';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STListItemArrow from '@stamhoofd/ui/layout/STListItemArrow.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';
import { getOrderLimitTitle } from './orderLimitTitle';

const props = defineProps<{
    webshop: PrivateWebshop;
}>();

const emit = defineEmits<{ patch: [patch: AutoEncoderPatchType<PrivateWebshop>] }>();

const present = usePresent();

const limits = computed(() => props.webshop.meta.orderLimits);
const isTickets = computed(() => props.webshop.meta.ticketType === WebshopTicketType.Tickets);

function getDescription(limit: OrderLimit) {
    if (limit.selection === null) {
        return isTickets.value ? $t('Alle tickets samen') : $t('Alle artikels samen');
    }
    // Everything that was selected can be deleted in the meantime
    return limit.getDescription(props.webshop, { includeHidden: true }) || (isTickets.value ? $t('%QS') : $t('Geen artikels'));
}

function patchLimits(update: (limits: AutoEncoderPatchType<WebshopMetaData>['orderLimits']) => void) {
    const meta = WebshopMetaData.patch({});
    update(meta.orderLimits);
    emit('patch', PrivateWebshop.patch({ meta }));
}

function addLimit() {
    openLimit(OrderLimit.create({}), {
        isNew: true,
        saveHandler: settings => patchLimits(limits => limits.addPut(OrderLimit.create(settings))),
    });
}

function editLimit(limit: OrderLimit) {
    openLimit(limit, {
        isNew: false,
        saveHandler: settings => patchLimits(limits => limits.addPatch(OrderLimit.patch({ id: limit.id, ...settings }))),
        deleteHandler: () => patchLimits(limits => limits.addDelete(limit.id)),
    });
}

function openLimit(limit: OrderLimit, options: {
    isNew: boolean;
    saveHandler: (settings: { maximum: number; selection: OrderLimitSelection | null }) => void;
    deleteHandler?: () => void;
}) {
    present({
        components: [
            AsyncComponent(() => import('./EditOrderLimitView.vue'), { limit, webshop: props.webshop, ...options }),
        ],
        modalDisplayStyle: 'popup',
    }).catch(reportCaughtException('browser.navigation.present'));
}

defineExpose({ addLimit });
</script>
