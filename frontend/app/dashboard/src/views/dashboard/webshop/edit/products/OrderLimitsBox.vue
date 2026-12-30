<template>
    <STSeparator />

    <template v-if="limits.length > 0">
        <STTitle :level="2">
            {{ title }}
            <template #actions>
                <STButton variant="icon" icon="add" :label="$t('Maximum toevoegen')" data-testid="add-order-limit-button" @click="addLimit" />
            </template>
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

    <template v-else>
        <!-- A setting that few webshops need: it gets its own section once it is used -->
        <STTitle :level="2">
            {{ $t('%HQ') }}
        </STTitle>
        <STList>
            <STListItem :selectable="true" data-testid="add-order-limit-button" @click="addLimit">
                <template #left>
                    <STIcon name="user" />
                </template>
                <STListItemTitle :title="title" />
                <STSecondaryText :label="isTickets ? $t('Beperk hoeveel tickets iemand in totaal kan bestellen, voor alle tickets of een deel ervan.') : $t('Beperk hoeveel stuks iemand in totaal kan bestellen, voor alle artikels of een deel ervan.')" />
            </STListItem>
        </STList>
    </template>
</template>

<script lang="ts" setup>
import { usePresent } from '@stamhoofd/browser-navigation';
import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { PrivateWebshop, WebshopAuthType, WebshopMetaData, WebshopTicketType } from '@stamhoofd/structures';
import type { OrderLimitSelection } from '@stamhoofd/structures/webshops/OrderLimit.js';
import { OrderLimit } from '@stamhoofd/structures/webshops/OrderLimit.js';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STList from '@stamhoofd/ui/layout/STList.vue';
import STListItem from '@stamhoofd/ui/layout/STListItem.vue';
import STListItemArrow from '@stamhoofd/ui/layout/STListItemArrow.vue';
import STListItemTitle from '@stamhoofd/ui/layout/STListItemTitle.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';

const props = defineProps<{
    webshop: PrivateWebshop;
}>();

const emit = defineEmits<{ patch: [patch: AutoEncoderPatchType<PrivateWebshop>] }>();

const present = usePresent();

const limits = computed(() => props.webshop.meta.orderLimits);
const isTickets = computed(() => props.webshop.meta.ticketType === WebshopTicketType.Tickets);
const title = computed(() => props.webshop.meta.authType === WebshopAuthType.Required ? $t('Maximum per persoon') : $t('Maximum per bestelling'));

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
</script>
