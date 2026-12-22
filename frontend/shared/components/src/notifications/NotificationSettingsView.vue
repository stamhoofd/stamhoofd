<template>
    <LoadingViewTransition :error-box="errors.errorBox">
        <div v-if="preferences" class="st-view" data-testid="notification-settings-view">
            <STNavigationBar :title="$t('%ZtV')" />

            <main>
                <h1>{{ $t('%ZtV') }}</h1>
                <p>{{ $t('%Zte') }}</p>

                <p v-if="types.length === 0" class="info-box">
                    {{ $t('%Ztc') }}
                </p>
                <STList v-else>
                    <STListItem class="right-stack notification-settings-header">
                        <STSecondaryText :label="$t('%wr')" />

                        <template #right>
                            <div v-for="channel of channels" :key="channel" class="notification-settings-column">
                                <STIcon :name="channelIcons[channel]" size="medium" />
                                <STSecondaryText :label="NotificationChannelHelper.getName(channel)" />
                            </div>
                        </template>
                    </STListItem>

                    <STListItem v-for="type of types" :key="type" class="right-stack" data-testid="notification-preference-row" :data-type="type">
                        <h3 class="style-title-list">
                            {{ NotificationTypeHelper.getName(type) }}
                        </h3>

                        <template #right>
                            <div v-for="channel of channels" :key="channel" class="notification-settings-column">
                                <Checkbox :model-value="isEnabled(type, channel)" :data-testid="'notification-preference-' + channel" @update:model-value="setEnabled(type, channel, $event)" />
                            </div>
                        </template>
                    </STListItem>
                </STList>
            </main>
        </div>
    </LoadingViewTransition>
</template>

<script setup lang="ts">
import { reportCaughtException } from '#errors/reportCaughtException';
import { NotificationChannel, NotificationChannelHelper } from '@stamhoofd/structures/notifications/NotificationChannel.js';
import { NotificationPreference } from '@stamhoofd/structures/notifications/NotificationPreference.js';
import type { NotificationType } from '@stamhoofd/structures/notifications/NotificationType.js';
import { NotificationTypeHelper } from '@stamhoofd/structures/notifications/NotificationType.js';
import type { Ref } from 'vue';
import { computed, onMounted, ref } from 'vue';
import LoadingViewTransition from '#containers/LoadingViewTransition.vue';
import { ErrorBox } from '#errors/ErrorBox.ts';
import { useErrors } from '#errors/useErrors.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import { useUser } from '#hooks/useUser.ts';
import Checkbox from '#inputs/Checkbox.vue';
import STList from '#layout/STList.vue';
import STListItem from '#layout/STListItem.vue';
import STNavigationBar from '#navigation/STNavigationBar.vue';
import STIcon from '@stamhoofd/ui/typography/STIcon.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import { Toast, ToastButton } from '@stamhoofd/frontend-notifications/Toast';
import { useNotificationActions } from './useNotificationActions';

const user = useUser();
const platform = usePlatform();
const organization = useOrganization();
const errors = useErrors();
const { fetchPreferences, setPreferences } = useNotificationActions();

const channels = Object.values(NotificationChannel);
const channelIcons: Record<NotificationChannel, string> = {
    [NotificationChannel.InApp]: 'notification',
    [NotificationChannel.Push]: 'smartphone',
};
const preferences = ref(null) as Ref<NotificationPreference[] | null>;

const types = computed(() => {
    if (!user.value) {
        return [];
    }
    return NotificationTypeHelper.getRelevantTypes(user.value, platform.value, organization.value);
});

onMounted(() => {
    loadPreferences().catch(reportCaughtException('browser.components.notification_settings_view'));
});

async function loadPreferences() {
    try {
        preferences.value = await fetchPreferences();
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    }
}

let pushToast: Toast | null = null;

/**
 * Push does not exist yet, so its checkboxes can't be enabled. Where people can give feedback, they can vote for it.
 */
function showPushToast() {
    pushToast?.hide();

    if (STAMHOOFD.NOLT_URL) {
        pushToast = new Toast($t('Wil je ook een pushmelding op je gsm? Stem dan op deze functie, zodat wij hier prioriteit aan kunnen geven.'), 'info')
            .setButton(new ToastButton($t('Stemmen'), () => {
                window.open('https://feedback.stamhoofd.app/5', '_blank');
            }));
    } else {
        pushToast = new Toast($t('We maken het binnenkort mogelijk om ook pushmeldingen op jouw gsm te ontvangen!'), 'info');
    }
    pushToast.setTestId('push-toast').show();
}

function getKey(type: NotificationType, channel: NotificationChannel) {
    return type + '/' + channel;
}

/**
 * Changes that are not stored yet. They are sent one request at a time, so a slower request can't overwrite a newer change.
 */
const pending = ref(new Map<string, NotificationPreference>());
let isSaving = false;

function isEnabled(type: NotificationType, channel: NotificationChannel) {
    if (channel === NotificationChannel.Push) {
        return false;
    }
    const pendingPreference = pending.value.get(getKey(type, channel));
    if (pendingPreference) {
        return pendingPreference.enabled;
    }
    return preferences.value?.find(p => p.type === type && p.channel === channel)?.enabled ?? true;
}

function setEnabled(type: NotificationType, channel: NotificationChannel, enabled: boolean) {
    if (channel === NotificationChannel.Push) {
        showPushToast();
        return;
    }
    pending.value.set(getKey(type, channel), NotificationPreference.create({ type, channel, enabled }));
    save().catch(reportCaughtException('browser.components.notification_settings_view'));
}

async function save() {
    if (isSaving || pending.value.size === 0) {
        return;
    }
    isSaving = true;
    const batch = [...pending.value.entries()];

    try {
        preferences.value = await setPreferences(batch.map(([, preference]) => preference));
    } catch (e) {
        // The checkboxes fall back to the last stored state
        Toast.fromError(e).show();
    } finally {
        isSaving = false;

        // Keep changes that were made while this request was pending
        for (const [key, preference] of batch) {
            if (pending.value.get(key) === preference) {
                pending.value.delete(key);
            }
        }
    }

    await save();
}
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables" as *;

.notification-settings-column {
    width: 90px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 5px;
    text-align: center;
    color: $color-gray-text;

    &:last-child {
        width: 60px;
    }
}

.notification-settings-header > .main > div {
    align-items: flex-end;
}
</style>
