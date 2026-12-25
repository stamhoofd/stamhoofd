<template>
    <div class="hover-box container">
        <hr>
        <h2 class="style-with-button">
            <div>{{ emergencyContact.title || emergencyContact.name }}</div>
        </h2>

        <STDefinitionList>
            <STDefinitionListItem :label="$t('%1Os')" :value="emergencyContact.name" copyable />
            <STDefinitionListItem :label="$t('%2k')" :value="emergencyContact.phone" copyable />
        </STDefinitionList>
    </div>
</template>

<script setup lang="ts">
import type { EmergencyContact, PlatformMember } from '@stamhoofd/structures';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';

defineOptions({
    inheritAttrs: false,
});

defineProps<{
    emergencyContact: EmergencyContact;
    member: PlatformMember;
}>();

</script>
