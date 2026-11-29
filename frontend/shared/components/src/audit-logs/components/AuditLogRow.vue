<template>
    <STListItem class="right-stack" @contextmenu.prevent="canFilter ? showContext($event) : undefined">
        <template #left>
            <IconContainer :icon="log.icon" :class="log.subIcon && log.subIcon.includes('primary') ? 'primary' : (log.subIcon && log.subIcon.includes('green') ? 'theme-success' : (log.subIcon && log.subIcon.includes('red') ? 'theme-error' : 'gray'))">
                <template v-if="log.subIcon" #aside>
                    <ProgressIcon :icon="log.subIcon + ' tiny'" />
                </template>
            </IconContainer>
        </template>
        <p class="style-title-prefix-list">
            {{ Formatter.relativeTime(log.createdAt, {hours: false}) }}
        </p>

        <h3 v-if="showDescriptionInTitle" v-text="log.description" />
        <h3 v-else class="style-title-list">
            <RenderTextComponent :text="log.renderableTitle" :custom-renderers="customRenderers" />
        </h3>

        <p v-if="userDescription.length" class="style-description pre-wrap">
            <RenderTextComponent :text="userDescription" :custom-renderers="customRenderers" />
        </p>
        <p v-if="log.renderableDescription.length" class="style-description pre-wrap">
            <RenderTextComponent :text="log.renderableDescription" :custom-renderers="customRenderers" />
        </p>

        <p v-if="log.description && !showDescriptionInTitle" class="style-description-small pre-wrap" v-text="log.description" />

        <p v-if="log.ip" class="style-description-small">
            {{ $t('IP-adres') }}: {{ log.ip }}
        </p>

        <PatchListText v-if="log.patchList" :items="log.patchList" :custom-renderers="customRenderers" />
    </STListItem>
</template>

<script setup lang="ts">
import type { AuditLog } from '@stamhoofd/structures';
import { AuditLogReplacement, AuditLogReplacementType, AuditLogSource, AuditLogType } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';
import IconContainer from '../../icons/IconContainer.vue';
import ProgressIcon from '../../icons/ProgressIcon.vue';
import { ContextMenu, ContextMenuItem } from '../../overlays/ContextMenu';

import PatchListText from './PatchListText.vue';
import type { AuditLogCustomRenderers } from './RenderTextComponent';
import { RenderTextComponent } from './RenderTextComponent';

const props = withDefaults(
    defineProps<{
        log: AuditLog;
        canFilter?: boolean;
        customRenderers?: AuditLogCustomRenderers;
        openLogs: (objectId: string) => Promise<void>;
    }>(), {
        canFilter: true,
        customRenderers: undefined,
    });

const userDescription: unknown[] = [];

const showDescriptionInTitle = computed(() => props.log.type === AuditLogType.Unknown && props.log.description);

if (props.log.user) {
    if (props.log.source === AuditLogSource.User) {
        userDescription.push($t('%uX') + ' ');
    } else if (props.log.source === AuditLogSource.Payment) {
        userDescription.push($t('%uY') + ' ');
    } else {
        userDescription.push($t('%uZ') + ' ');
    }

    userDescription.push(AuditLogReplacement.create({
        id: props.log.user.id,
        value: props.log.user.name,
        type: AuditLogReplacementType.User,
    }));
} else if (props.log.source === AuditLogSource.User) {
    userDescription.push($t('%ua'));
} else if (props.log.source === AuditLogSource.Anonymous) {
    userDescription.push($t('%ub'));
} else if (props.log.source === AuditLogSource.System) {
    userDescription.push($t('%uc'));
} else if (props.log.source === AuditLogSource.Payment) {
    userDescription.push($t('%ud'));
}

async function showContext(event: MouseEvent) {
    const objectId = props.log.objectId;
    if (!objectId) {
        return;
    }
    const menu = new ContextMenu([
        [
            new ContextMenuItem({
                name: $t('%ue'),
                action: async () => {
                    await props.openLogs(objectId);
                },
            }),
        ],
    ]);

    await menu.show({ clickEvent: event });
}

</script>
