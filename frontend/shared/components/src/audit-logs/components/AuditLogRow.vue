<template>
    <STListItem class="right-stack" @contextmenu.prevent="canFilter ? showContext($event) : undefined">
        <template #left>
            <STThumbnail size="large" :icon="log.icon" :variant="badge?.variant ?? 'gray'" :badge="badge?.icon" :badge-variant="badge?.variant" />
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
            {{ $t('%a4F') }}: {{ log.ip }}
        </p>

        <PatchListText v-if="log.patchList" :items="log.patchList" :custom-renderers="customRenderers" />
    </STListItem>
</template>

<script setup lang="ts">
import type { AuditLog } from '@stamhoofd/structures';
import { AuditLogReplacement, AuditLogReplacementType, AuditLogSource, AuditLogType } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';
import type { ThumbnailBadge } from '@stamhoofd/ui/typography/ThumbnailBadge.ts';
import STThumbnail from '@stamhoofd/ui/typography/STThumbnail.vue';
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

/** The log has a legacy icon class, such as 'trash red stroke'. */
const badge = computed<ThumbnailBadge | null>(() => {
    if (!props.log.subIcon) {
        return null;
    }
    const [icon, ...classes] = props.log.subIcon.split(' ');
    if (classes.includes('primary')) {
        return { icon, variant: 'primary' };
    }
    if (classes.includes('green')) {
        return { icon, variant: 'success' };
    }
    if (classes.includes('red')) {
        return { icon, variant: 'error' };
    }
    return { icon };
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
