<template>
    <STMessageBox class="new-member-notice" data-testid="new-member-notice">
        {{ introduction }} {{ $t('Ken je dit lid? Na je bevestiging ziet {name} ook welke leden naar activiteiten komen.', { name }) }}
        <template #button>
            <span class="buttons">
                <STButton size="small" variant="secondary" :disabled="trust.saving" data-testid="decline-member" @click="decline">
                    {{ $t('Nee') }}
                </STButton>
                <STButton size="small" variant="secondary" icon="success" :loading="trust.saving" data-testid="confirm-member" @click="trust.decide(true)">
                    {{ $t('Ja, bevestigen') }}
                </STButton>
            </span>
        </template>
    </STMessageBox>
</template>

<script setup lang="ts">
import { ContextMenu, ContextMenuItem } from '#overlays/ContextMenu.ts';
import type { PlatformMember } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';
import type { useMemberTrust } from './useMemberTrust.ts';

/** Asks an administrator whether they know a member who registered online. */
const props = defineProps<{
    member: PlatformMember;
    trust: ReturnType<typeof useMemberTrust>;
}>();

const emit = defineEmits<{
    unsubscribe: [];
}>();

const name = computed(() => props.member.patchedMember.details.firstName);
const introduction = computed(() => {
    const { registeredAt, emails } = props.trust.details!;
    const date = Formatter.date(registeredAt!);
    if (emails.length > 1) {
        return $t('{name} werd online ingeschreven op {date}. Gekoppelde accounts: {emails}.', { name: name.value, date, emails: Formatter.joinLast(emails, ', ', ' ' + $t('en') + ' ') });
    }
    return emails.length
        ? $t('{name} werd online ingeschreven op {date} met {email}.', { name: name.value, date, email: emails[0] })
        : $t('{name} werd online ingeschreven op {date}.', { name: name.value, date });
});

async function decline(event: MouseEvent) {
    await new ContextMenu([[
        new ContextMenuItem({
            name: $t('%zu'),
            icon: 'no-edit',
            destructive: true,
            action: () => {
                emit('unsubscribe');
                return true;
            },
        }),
        new ContextMenuItem({
            name: $t('Nog niet vertrouwen'),
            icon: 'clock',
            action: async () => {
                await props.trust.decide(false);
                return true;
            },
        }),
    ]]).show({ button: event.currentTarget as HTMLElement });
}
</script>

<style scoped lang="scss">
.new-member-notice {
    margin-bottom: 15px;
}

.buttons {
    display: flex;
    gap: 8px;
}
</style>
