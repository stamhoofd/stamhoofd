<template>
    <SaveView :title="$t('%1dm')" :disabled="selectedIds.size === 0" :action="{ type: 'action', text: $t('%R7') }" @save="save">
        <h1>{{ $t('%1dm') }}</h1>
        <p>{{ $t('%1dv', { code: discountCode.code }) }}</p>

        <div v-if="candidates.length > 5">
            <form class="input-icon-container icon search gray" @submit.prevent>
                <input v-model="searchQuery" class="input" name="search" type="search" inputmode="search" enterkeyhint="search" autocorrect="off" autocomplete="off" :spellcheck="false" autocapitalize="off" :placeholder="$t(`%KC`)">
            </form>
        </div>

        <STList v-if="filteredCandidates.length">
            <STListItem :selectable="true" element-name="label">
                <template #left>
                    <Checkbox :model-value="allSelected" :indeterminate="someSelected && !allSelected" @update:model-value="toggleAll" />
                </template>

                <h3 class="style-title-list">
                    {{ $t('%17d') }}
                </h3>
            </STListItem>

            <STListItem v-for="code of filteredCandidates.slice(0, maxVisible)" :key="code.id" class="left-center" :selectable="true" element-name="label">
                <template #left>
                    <Checkbox :model-value="selectedIds.has(code.id)" @update:model-value="(value: boolean) => toggle(code.id, value)" />
                </template>

                <h3 class="style-title-list">
                    <span class="style-discount-code">{{ code.code }}</span>
                </h3>
                <p v-if="code.description" class="style-description-small">
                    {{ code.description }}
                </p>
            </STListItem>
        </STList>
        <p v-if="filteredCandidates.length > maxVisible" class="info-box">
            {{ $t('Je ziet de eerste {visible} van {total} kortingscodes. Zoek om andere te vinden.', { visible: maxVisible.toString(), total: Formatter.integer(filteredCandidates.length) }) }}
        </p>

        <p v-if="candidates.length === 0" class="info-box">
            {{ $t('%1ed') }}
        </p>
        <p v-else-if="filteredCandidates.length === 0" class="info-box">
            {{ $t('%1eF') }}
        </p>
    </SaveView>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import type { PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import { usePop } from '@stamhoofd/browser-navigation';
import Checkbox from '@stamhoofd/components/inputs/Checkbox.vue';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import type { Discount } from '@stamhoofd/structures';
import { PrivateDiscountCode } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { v4 as uuidv4 } from 'uuid';
import { computed, ref } from 'vue';

const props = defineProps<{
    discountCode: PrivateDiscountCode;
    discountCodes: PrivateDiscountCode[];
    saveHandler: (patch: PatchableArrayAutoEncoder<PrivateDiscountCode>) => void;
}>();

// Thousands of rows would freeze the page
const maxVisible = 100;

const pop = usePop();
const selectedIds = ref<Set<string>>(new Set());
const searchQuery = ref('');

const candidates = computed(() => props.discountCodes.filter(c => c.id !== props.discountCode.id));
const filteredCandidates = computed(() => {
    const query = searchQuery.value.trim().toLowerCase();
    if (!query) {
        return candidates.value;
    }

    return candidates.value.filter(c =>
        c.code.toLowerCase().includes(query)
        || c.description.toLowerCase().includes(query)
        || (c.email ?? '').toLowerCase().includes(query),
    );
});

const allSelected = computed(() => filteredCandidates.value.length > 0 && filteredCandidates.value.every(c => selectedIds.value.has(c.id)));
const someSelected = computed(() => filteredCandidates.value.some(c => selectedIds.value.has(c.id)));

function toggle(id: string, value: boolean) {
    const next = new Set(selectedIds.value);
    if (value) {
        next.add(id);
    } else {
        next.delete(id);
    }
    selectedIds.value = next;
}

function toggleAll(value: boolean) {
    const next = new Set(selectedIds.value);
    for (const c of filteredCandidates.value) {
        if (value) {
            next.add(c.id);
        } else {
            next.delete(c.id);
        }
    }
    selectedIds.value = next;
}

function save() {
    // Not with addPatch: that searches all earlier changes, which freezes the page for thousands of codes
    const changes: PatchableArrayAutoEncoder<PrivateDiscountCode>['changes'] = [];

    for (const target of candidates.value) {
        if (!selectedIds.value.has(target.id)) {
            continue;
        }

        // Replace the target's discounts with a copy of the source's discounts (new ids).
        const discounts = new PatchableArray() as PatchableArrayAutoEncoder<Discount>;
        for (const existing of target.discounts) {
            discounts.addDelete(existing.id);
        }
        for (const discount of props.discountCode.discounts) {
            const cloned = discount.clone();
            cloned.id = uuidv4();
            discounts.addPut(cloned);
        }

        changes.push({ patch: PrivateDiscountCode.patch({
            id: target.id,
            description: props.discountCode.description,
            maximumUsage: props.discountCode.maximumUsage,
            discounts,
            unlockedProductIds: [...props.discountCode.unlockedProductIds] as any,
            unlockedSeatCategories: props.discountCode.unlockedSeatCategories,
        }) });
    }

    props.saveHandler(new PatchableArray(changes));
    pop({ force: true })?.catch(reportCaughtException('browser.navigation.pop'));
}
</script>
