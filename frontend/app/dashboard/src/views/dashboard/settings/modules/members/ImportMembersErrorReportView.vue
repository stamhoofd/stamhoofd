<template>
    <SaveView :title="$t('%18e')" :loading="saving" :action="{ type: 'action', text: $t('%18f') }" @save="goNext">
        <h1>{{ $t('%18g') }}</h1>

        <STList>
            <STListItem v-for="report in reports" :key="report.row">
                <template #left>
                    <span v-if="report.errorMessage" class="icon error" />
                    <span v-else class="icon success" />
                </template>

                <h3 class="style-title-list">
                    {{ report.name }}
                </h3>

                <p v-if="report.errorMessage" class="style-description-small">
                    {{ report.errorMessage }}
                </p>
            </STListItem>
        </STList>

        <STErrorsDefault :error-box="errors.errorBox" />
    </SaveView>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { usePop } from '@stamhoofd/browser-navigation';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors.ts';
import { ref } from 'vue';
import type { MemberImportReport } from './MemberImportReport';

const props = defineProps<{
    reports: MemberImportReport[];
    onNext: () => void;
}>();

const pop = usePop();

const errors = useErrors();

const saving = ref(false);

function goNext() {
    pop()?.then(() => props.onNext()).catch(reportCaughtException('browser.navigation.pop'));
}
</script>
