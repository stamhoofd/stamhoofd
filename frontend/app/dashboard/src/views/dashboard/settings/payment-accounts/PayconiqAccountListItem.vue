<template>
    <PaymentAccountListItem
        :logo="logo"
        provider="Bancontact Pay"
        is-logo-transparent
        :status="account.legacyApi ? { type: 'error', text: $t('Actie nodig') } : { type: 'success', text: $t('Actief') }"
        :title="$t('%1cA')"
        :suffix="account.name ?? undefined"
        :description="account.iban ?? undefined"
        @menu="showMenu"
    >
        <template v-if="account.legacyApi" #footer>
            <STMessageBox variant="error" size="small">
                {{ $t('Je account is niet overgezet naar het nieuwe handelaarsportaal van Bancontact Pay. Deze koppeling kan daardoor in de toekomst stoppen met werken.') }}
                <template #button>
                    <STButton variant="outline" size="small" icon="book" :href="$domains.getDocs('oude-payconiq-accounts')" target="_blank">
                        {{ $t('%19t') }}
                    </STButton>
                </template>
            </STMessageBox>
        </template>
    </PaymentAccountListItem>
</template>

<script lang="ts" setup>
import logo from '@stamhoofd/assets/images/partners/icons/bancontact-pay.svg';
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { ContextMenu, ContextMenuItem } from '@stamhoofd/components/overlays/ContextMenu';
import { LocalizedDomains } from '@stamhoofd/frontend-i18n/LocalizedDomains';
import type { PayconiqAccount } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import PaymentAccountListItem from './PaymentAccountListItem.vue';

defineProps<{
    account: PayconiqAccount;
}>();

const emit = defineEmits<{
    edit: [];
    disconnect: [];
}>();

function showMenu(event: MouseEvent) {
    const menu = new ContextMenu([
        [
            new ContextMenuItem({
                name: $t('API-key wijzigen'),
                icon: 'key',
                action: () => {
                    emit('edit');
                },
            }),
            new ContextMenuItem({
                name: $t('%19t'),
                icon: 'book',
                action: () => {
                    window.open(LocalizedDomains.getDocs('payconiq'), '_blank');
                },
            }),
        ],
        [
            new ContextMenuItem({
                name: $t('Loskoppelen'),
                icon: 'trash',
                destructive: true,
                action: () => {
                    emit('disconnect');
                },
            }),
        ],
    ]);
    menu.show({ clickEvent: event }).catch(reportCaughtException('browser.navigation.context_menu'));
}
</script>
