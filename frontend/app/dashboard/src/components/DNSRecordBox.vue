<template>
    <div>
        <div class="dns-records" :class="{ success: record.status === 'Valid' }">
            <STDefinitionList>
                <STDefinitionListItem v-if="record.optional" :label="$t('%14p')" :value="$t('%1bo')" />
                <STDefinitionListItem :label="$t('%1B')" :value="record.type" />
                <STDefinitionListItem :label="$t('%1Os')" :value="record.name" copyable />
                <STDefinitionListItem :label="$t('%Iq')" :value="record.value" copyable />
                <STDefinitionListItem :label="$t('%U')" value="3600" copyable />
            </STDefinitionList>

            <span v-if="record.status === 'Valid'" class="icon green success" />
            <span v-if="record.status === 'Failed'" class="icon error" />
        </div>
        <div v-if="record.description" class="info-box" style="word-wrap: break-word">
            {{ record.description }}
        </div>
        <template v-if="record.errors">
            <div v-for="error in record.errors.errors" :key="error.id" class="error-box" style="word-wrap: break-word">
                {{ error.human || error.message }}
            </div>
        </template>
    </div>
</template>

<script lang="ts" setup>
import type { DNSRecord } from '@stamhoofd/structures';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';

defineProps<{
    record: DNSRecord;
}>();
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;

.dns-records {
    padding: 11px 20px;
    margin: 15px 0;
    border-radius: $border-radius;
    background: $color-background-shade;

    &.success {
        background: $color-success-background;
        color: $color-success-dark;
    }

    position: relative;

    // Shows the difference between similar characters
    dd {
        font-family: monospace;
    }

    @media (max-width: 450px) {
        margin: 15px calc(-1 * var(--st-horizontal-padding, 40px));
        padding: 11px var(--st-horizontal-padding, 40px);
    }

    > .icon {
        position: absolute;
        right: 10px;
        top: 10px;
    }
}

</style>
