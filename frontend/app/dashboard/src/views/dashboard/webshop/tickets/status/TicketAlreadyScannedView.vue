<template>
    <div v-if="canShowTicket" ref="root" class="st-view ticket-already-scanned-view" data-testid="ticket-already-scanned-view">
        <STNavigationBar :title="$t(`%Vv`)" :disable-dismiss="canPop" />

        <main>
            <h1>
                <span class="icon warning yellow" />
                <span>{{ $t('%Vv') }}</span>
            </h1>
            <p class="ticket-secret">
                {{ ticket.secret }}
            </p>
            <p class="style-description">
                {{ $t('%Vw') }}
            </p>

            <STDefinitionList :aria-label="$t('%YI')">
                <STDefinitionListItem v-if="ticket.scannedAt" icon="clock" :label="$t('%ZeW')" :value="formatDateTime(ticket.scannedAt)" />
                <STDefinitionListItem icon="user" :label="$t('%Vx')" :value="ticket.scannedBy" />
            </STDefinitionList>
        </main>

        <STToolbar>
            <template #right>
                <button class="button secundary" type="button" @click="viewTicket">
                    {{ $t('%Vy') }}
                </button>
                <button class="button primary" type="button" @click="() => pop()">
                    {{ $t('%Vz') }}
                </button>
            </template>
        </STToolbar>
    </div>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { ComponentWithProperties, useCanPop, usePop, useShow } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import { ColorHelper } from '@stamhoofd/components/ColorHelper.ts';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';
import STToolbar from '@stamhoofd/components/navigation/STToolbar.vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import type { PrivateOrder, TicketPrivate, TicketPublicPrivate } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

import { ref, watch } from 'vue';
import type { WebshopManager } from '../../WebshopManager';
import type { OpenTicketHandler } from '../TicketNavigation';
import { useTicketAccess } from './useTicketAccess';

const props = defineProps<{
    webshopManager: WebshopManager;
    openTicketHandler: OpenTicketHandler;
    ticket: TicketPrivate | TicketPublicPrivate;
    order: PrivateOrder;
}>();

const { visible: canShowTicket } = useTicketAccess(props.webshopManager);
const root = ref<HTMLElement | null>(null);

watch(root, (root) => {
    if (root !== null) {
        ColorHelper.setColor('#ffc900', root);
    }
});

const show = useShow();
const pop = usePop();
const canPop = useCanPop();

function formatDateTime(date: Date) {
    return Formatter.capitalizeFirstLetter(Formatter.dateTimeWithDay(date));
}

function viewTicket() {
    show({
        components: [
            AsyncComponent(() => import('./ValidTicketView.vue'), {
                webshopManager: props.webshopManager,
                openTicketHandler: props.openTicketHandler,
                ticket: props.ticket,
                order: props.order,
            }),
        ],
        replace: 1,
        force: true,
    }).catch(reportCaughtException('browser.navigation.show'));
}
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;

.ticket-already-scanned-view {
    //--color-current-background-shade: #{$color-success-background-shade};
    > main {
        > h1 {
            color: $color-warning-dark;
            text-align: center;
            padding-bottom: 0 !important;

            span {
                display: block;

                &.icon {
                    display: inline-block;
                    font-size: 64px;
                    width: 64px;
                }
            }

            + p {
                text-align: center;
            }
        }
    }

    .ticket-secret {
        text-align: center;
        color: $color-gray-text;
        font-size: 10px;
        font-weight: bold;
        padding-bottom: 20px;
        padding-top: 5px;
    }
}
</style>
