<template>
    <div v-if="shouldShow">
        <div class="container">
            <STSeparator />
            <STTitle :level="2">
                {{ $t('%f0') }}
            </STTitle>
            <p>{{ $t('%g4') }}</p>
            <STDefinitionList>
                <STDefinitionListItem v-for="email of unverifiedEmails" :key="email" :label="$t('%1FK')" :value="email" copyable>
                    <template v-if="auth.hasFullAccess()" #actions>
                        <STButton variant="icon" size="small" icon="trash" :label="$t('%CJ')" :loading="deleting.has(email)" @click="deleteEmail(email)" />
                    </template>
                </STDefinitionListItem>
                <STDefinitionListItem v-for="phone of unverifiedPhones" :key="phone" :label="$t('%2k')" :value="phone" copyable>
                    <template v-if="auth.hasFullAccess()" #actions>
                        <STButton variant="icon" size="small" icon="trash" :label="$t('%CJ')" :loading="deleting.has(phone)" @click="deletePhone(phone)" />
                    </template>
                </STDefinitionListItem>
                <STDefinitionListItem v-for="address of unverifiedAddresses" :key="address.id" :label="$t('%Cn')" :value="formatAddress(address)" copyable>
                    <template v-if="auth.hasFullAccess()" #actions>
                        <STButton variant="icon" size="small" icon="trash" :label="$t('%CJ')" :loading="deleting.has(address.id)" @click="deleteAddress(address)" />
                    </template>
                </STDefinitionListItem>
            </STDefinitionList>
        </div>
    </div>
</template>

<script setup lang="ts">
import type { AutoEncoder, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import type { Address, PlatformMember } from '@stamhoofd/structures';
import { MemberDetails, MemberWithRegistrationsBlob } from '@stamhoofd/structures';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STSeparator from '@stamhoofd/ui/layout/STSeparator.vue';
import STDefinitionList from '@stamhoofd/ui/typography/STDefinitionList.vue';
import STDefinitionListItem from '@stamhoofd/ui/typography/STDefinitionListItem.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { Formatter } from '@stamhoofd/utility';
import { computed, ref } from 'vue';
import { useAuth } from '#hooks/useAuth.ts';
import { useFormatAddress } from '#hooks/useFormatAddress.ts';
import { CenteredMessage } from '../../../overlays/CenteredMessage';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { usePlatformFamilyManager } from '../../PlatformFamilyManager';

defineOptions({
    inheritAttrs: false,
});

const props = defineProps<{
    member: PlatformMember;
}>();

const platformFamilyManager = usePlatformFamilyManager();

const auth = useAuth();
const formatAddress = useFormatAddress();
/** The values that are being deleted: an email address, phone number or the id of an address. */
const deleting = ref(new Set<string>());

const memberDetails = computed(() => props.member.patchedMember.details);
const unverifiedAddresses = computed(() => memberDetails.value.unverifiedAddresses ?? []);
const unverifiedPhones = computed(() => Formatter.uniqueArray(memberDetails.value.unverifiedPhones ?? []));
const unverifiedEmails = computed(() => Formatter.uniqueArray(memberDetails.value.unverifiedEmails ?? []));

const shouldShow = computed(() => unverifiedAddresses.value.length > 0 || unverifiedPhones.value.length > 0 || unverifiedEmails.value.length > 0);

async function deletePhone(phone: string) {
    await deleteFromMemberDetails({
        valueToDelete: phone,
        confirmMessage: $t('%10L', { phone }),
        key: 'unverifiedPhones',
    });
}

async function deleteEmail(email: string) {
    await deleteFromMemberDetails({
        valueToDelete: email,
        confirmMessage: $t('%10M', { email }),
        key: 'unverifiedEmails',
    });
}

async function deleteAddress(address: Address) {
    await deleteFromMemberDetails({
        valueToDelete: address,
        confirmMessage: $t('%10N', { address: address.toString() }),
        key: 'unverifiedAddresses',
    });
}

async function deleteFromMemberDetails<T extends string | number | (AutoEncoder & { id: string })>({ valueToDelete, key, confirmMessage, confirmButtonText }: { valueToDelete: T; confirmMessage: string; confirmButtonText?: string; key: keyof MemberDetails }) {
    const isConfirm = await CenteredMessage.confirm({
        title: confirmMessage,
        confirmText: confirmButtonText ?? $t('%CJ'),
        destructive: true,
        availabilityDelay: 2_000,
    });
    if (isConfirm) {
        const member = props.member;
        const membersPatch = new PatchableArray() as PatchableArrayAutoEncoder<MemberWithRegistrationsBlob>;

        let detailsPatch: PatchableArray<any, any, any>;

        if (typeof valueToDelete === 'string' || typeof valueToDelete === 'number') {
            const arrayPatch = new PatchableArray<typeof valueToDelete, typeof valueToDelete, typeof valueToDelete>();
            // One delete only removes the first of equal values, and they are shown as one row
            for (const value of memberDetails.value[key] as unknown[]) {
                if (value === valueToDelete) {
                    arrayPatch.addDelete(valueToDelete);
                }
            }
            detailsPatch = arrayPatch;
        } else {
            const arrayPatch = new PatchableArray() as PatchableArrayAutoEncoder<AutoEncoder & { id: string }>;
            arrayPatch.addDelete(valueToDelete.id);
            detailsPatch = arrayPatch;
        }

        membersPatch.addPatch(MemberWithRegistrationsBlob.patch({
            id: member.id,
            details: MemberDetails.patch({ [key]: detailsPatch }),
        }));

        const deletingKey = typeof valueToDelete === 'object' ? valueToDelete.id : valueToDelete.toString();
        deleting.value.add(deletingKey);
        try {
            await platformFamilyManager.isolatedPatch([member], membersPatch);
        } catch (error) {
            Toast.fromError(error).show();
        } finally {
            deleting.value.delete(deletingKey);
        }
    }
}
</script>
