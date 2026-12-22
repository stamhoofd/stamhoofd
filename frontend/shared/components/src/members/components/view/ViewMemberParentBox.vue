<template>
    <div class="hover-box container">
        <hr>
        <h2 class="style-with-button">
            <div>{{ ParentTypeHelper.getName(parent.type) }}</div>
        </h2>

        <STDefinitionList>
            <STDefinitionListItem :label="$t('%1Os')">
                <Copyable>{{ parent.name }}</Copyable>
            </STDefinitionListItem>

            <STDefinitionListItem v-if="parent.phone" :label="$t('%2k')">
                <Copyable>{{ parent.phone }}</Copyable>
            </STDefinitionListItem>

            <STDefinitionListItem v-if="parent.email" :label="$t('%1FK') + (parent.alternativeEmails.length ? ' 1' : '')">
                <EmailAddress :email="parent.email" />
            </STDefinitionListItem>

            <STDefinitionListItem v-for="(email, index) of parent.alternativeEmails" :key="index" :label="$t('%1FK') + ' ' + (index + 2)">
                <EmailAddress :email="email" />
            </STDefinitionListItem>

            <STDefinitionListItem v-if="parent.address" :label="$t('%Cn')">
                <Copyable>
                    {{ parent.address.street }} {{ parent.address.number }}<br>
                    {{ parent.address.postalCode }} {{ parent.address.city }}
                    <template v-if="parent.address.country !== currentCountry">
                        <br>{{ formatCountry(parent.address.country) }}
                    </template>
                </Copyable>
            </STDefinitionListItem>

            <STDefinitionListItem v-if="parent.nationalRegisterNumber && parent.nationalRegisterNumber !== NationalRegisterNumberOptOut" :label="$t('%wK')">
                <Copyable>{{ parent.nationalRegisterNumber }}</Copyable>
            </STDefinitionListItem>
        </STDefinitionList>
    </div>
</template>

<script setup lang="ts">
import type { Parent, PlatformMember } from '@stamhoofd/structures';
import { NationalRegisterNumberOptOut, ParentTypeHelper } from '@stamhoofd/structures';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import EmailAddress from '../../../email/EmailAddress.vue';
import Copyable from '../../../typography/Copyable.vue';
import { useCountry } from '#hooks/useCountry.ts';

defineOptions({
    inheritAttrs: false,
});

defineProps<{
    parent: Parent;
    member: PlatformMember;
}>();

const currentCountry = useCountry();

</script>
