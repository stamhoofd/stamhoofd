<template>
    <SaveView :title="title" :save-text="$t('%19q')" save-icon-right="arrow-right" :loading="saving" :prefer-large-button="true" @save="goNext">
        <aside class="style-title-prefix">
            {{ $t('%1WP', { current: props.stepNumber.toString(), total: props.stepCount.toString() }) }}
        </aside>
        <h1>
            {{ title }}
        </h1>
        <p>
            {{ $t('%1WY') }}
        </p>

        <STErrorsDefault :error-box="errors.errorBox" />

        <STList>
            <STListItem :selectable="true" element-name="label">
                <template #left>
                    <Radio v-model="configType" value="year" />
                </template>
                <h3 class="style-title-list">
                    {{ $t('%1VO') }}
                </h3>
                <p class="style-description-small">
                    {{ $t('%1Zt') }}
                </p>
            </STListItem>

            <STListItem :selectable="true" element-name="label">
                <template #left>
                    <Radio v-model="configType" value="semester" />
                </template>
                <h3 class="style-title-list">
                    {{ $t('%1Zf') }}
                </h3>
                <p class="style-description-small">
                    {{ $t('%1d8') }}
                </p>
            </STListItem>

            <STListItem :selectable="true" element-name="label">
                <template #left>
                    <Radio v-model="configType" value="custom" />
                </template>
                <h3 class="style-title-list">
                    {{ $t('%1cz') }}
                </h3>
                <p class="style-description-small">
                    {{ $t('%1Yi') }}
                </p>
            </STListItem>
        </STList>

        <STInputBox v-if="configType === 'year'" :title="$t('%1XA')" class="max">
            <Dropdown v-model="startMonth">
                <option v-for="month in 12" :key="month" :value="month - 1">
                    {{ capitalizeFirstLetter(Formatter.month(month)) }}
                </option>
            </Dropdown>
        </STInputBox>

        <STInputBox v-if="configType === 'semester'" :title="$t('%1Vw')" class="max">
            <Dropdown v-model="semester">
                <option :value="1">
                    {{ $t('%1Z4') }}
                </option>
                <option :value="2">
                    {{ $t('%1co') }}
                </option>
            </Dropdown>
        </STInputBox>

        <div v-if="configType === 'custom'" class="split-inputs">
            <STInputBox error-fields="startDate" :error-box="errors.errorBox" :title="$t('%1Of')">
                <DateSelection v-model="customStartDate" :time="{ hours: 0, minutes: 0, seconds: 0 }" />
            </STInputBox>

            <STInputBox error-fields="endDate" :error-box="errors.errorBox" :title="$t('%1P8')">
                <DateSelection v-model="customEndDate" :time="{ hours: 23, minutes: 59, seconds: 59 }" :min="customStartDate" />
            </STInputBox>
        </div>

        <p class="style-description-small">
            {{ Formatter.dateRange(effectiveStart, effectiveEnd) }} ({{ previewName }})
        </p>
    </SaveView>
</template>

<script setup lang="ts">
import type { Decoder } from '@stamhoofd/common-encoding';
import { ArrayDecoder, PatchableArray } from '@stamhoofd/common-encoding';
import type { PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import { ErrorBox } from '@stamhoofd/components/errors/ErrorBox';
import STErrorsDefault from '@stamhoofd/components/errors/STErrorsDefault.vue';
import { useErrors } from '@stamhoofd/components/errors/useErrors';
import { useContext } from '@stamhoofd/components/hooks/useContext';
import DateSelection from '@stamhoofd/components/inputs/DateSelection.vue';
import Dropdown from '@stamhoofd/components/inputs/Dropdown.vue';
import Radio from '@stamhoofd/components/inputs/Radio.vue';
import STInputBox from '@stamhoofd/components/inputs/STInputBox.vue';
import STList from '@stamhoofd/components/layout/STList.vue';
import STListItem from '@stamhoofd/components/layout/STListItem.vue';
import SaveView from '@stamhoofd/components/navigation/SaveView.vue';
import { useNavigationActions } from '@stamhoofd/components/types/NavigationActions';
import { useRequestOwner } from '@stamhoofd/components/hooks/networking/useRequestOwner';
import { RegistrationPeriod } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { computed, ref, watch } from 'vue';
import type { OnboardingStepProps } from './OnboardingStepProps';
import { clearOrganizationPeriodsCache } from '@stamhoofd/components/hooks/networking/useFetchOrganizationRegistrationPeriods';
import { clearRegistrationPeriodsCache } from '@stamhoofd/components/hooks/networking/useFetchRegistrationPeriods';

type ConfigType = 'year' | 'semester' | 'custom';

const props = defineProps<OnboardingStepProps>();
const navigationActions = useNavigationActions();
const context = useContext();
const owner = useRequestOwner();
const errors = useErrors();
const saving = ref(false);

const title = $t('%1bV');

const period = props.viewModel.period.period;

const initialMonths = (period.endDate.getTime() - period.startDate.getTime()) / (1000 * 60 * 60 * 24 * 30.44);

// Default to a year based configuration for long periods, otherwise start from the existing dates.
const configType = ref<ConfigType>(initialMonths > 7 ? 'year' : 'custom');
const startMonth = ref<number>(Formatter.luxon(period.startDate).month - 1);
const currentMonth = Formatter.luxon().month;
// From February until May the first semester is over and the second one is running
const semester = ref<1 | 2>(currentMonth >= 2 && currentMonth <= 5 ? 2 : 1);
const customStartDate = ref<Date>(new Date(period.startDate.getTime()));
const customEndDate = ref<Date>(new Date(period.endDate.getTime()));

function capitalizeFirstLetter(value: string) {
    return value.charAt(0).toUpperCase() + value.slice(1);
}

/**
 * The year based period: a full year starting on the chosen month. The year is picked so the
 * period contains today (the most recent occurrence of that start month). All dates are built
 * in the timezone configured in Formatter.
 */
function yearDates(month: number): { start: Date; end: Date } {
    const luxonMonth = month + 1; // Formatter/luxon months are 1-based
    const now = Formatter.luxon();
    const year = now.month >= luxonMonth ? now.year : now.year - 1;
    const start = Formatter.luxon().set({ year, month: luxonMonth, day: 1 }).startOf('day');
    const end = start.plus({ years: 1 }).minus({ days: 1 }).endOf('day');
    return { start: start.toJSDate(), end: end.toJSDate() };
}

/**
 * School semester period within the current academic year (which starts in September).
 * 1st semester: September - January, 2nd semester: February - May. Built in the timezone
 * configured in Formatter.
 */
function semesterDates(value: 1 | 2): { start: Date; end: Date } {
    const now = Formatter.luxon();
    const academicStartYear = now.month >= 9 ? now.year : now.year - 1;

    if (value === 1) {
        return {
            start: Formatter.luxon().set({ year: academicStartYear, month: 9, day: 1 }).startOf('day').toJSDate(), // 1 September
            end: Formatter.luxon().set({ year: academicStartYear + 1, month: 1, day: 1 }).endOf('month').toJSDate(), // 31 January
        };
    }
    return {
        start: Formatter.luxon().set({ year: academicStartYear + 1, month: 2, day: 1 }).startOf('day').toJSDate(), // 1 February
        end: Formatter.luxon().set({ year: academicStartYear + 1, month: 5, day: 1 }).endOf('month').toJSDate(), // 31 May
    };
}

function datesForType(type: ConfigType): { start: Date; end: Date } {
    if (type === 'year') {
        return yearDates(startMonth.value);
    }
    if (type === 'semester') {
        return semesterDates(semester.value);
    }
    return { start: customStartDate.value, end: customEndDate.value };
}

// When switching to custom, seed the custom dates with the values from the previous option.
watch(configType, (newType, oldType) => {
    if (newType === 'custom' && oldType !== 'custom') {
        const { start, end } = datesForType(oldType);
        customStartDate.value = start;
        customEndDate.value = end;
    }
});

const effectiveStart = computed(() => datesForType(configType.value).start);
const effectiveEnd = computed(() => datesForType(configType.value).end);

/**
 * The name we store, based on the chosen configuration:
 * - year: the default work year name ("Werkjaar JJJJ - JJJJ")
 * - semester: "Semester {number} - {year}"
 * - custom: guessed from the length of the period
 */
const customName = computed<string | null>(() => {
    if (configType.value === 'year') {
        return null;
    }
    if (configType.value === 'semester') {
        return $t('%1bk', { number: semester.value.toString(), year: Formatter.luxon(effectiveStart.value).year.toString() });
    }
    return guessCustomName(effectiveStart.value, effectiveEnd.value);
});

/**
 * For a custom period, guess a name based on its length (semester ≈ 6 months,
 * trimester ≈ 4 months, quarter ≈ 3 months). Returns null for a regular work year.
 */
function guessCustomName(start: Date, end: Date): string | null {
    const months = (end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24 * 30.44);
    const luxonStart = Formatter.luxon(start);
    const month0 = luxonStart.month - 1; // 0-based month
    const year = luxonStart.year.toString();

    if (months > 7) {
        return null;
    }
    if (months >= 5) {
        return $t('%1bk', { number: (Math.floor(month0 / 6) + 1).toString(), year });
    }
    if (months >= 3.5) {
        return $t('%1ZP', { number: (Math.floor(month0 / 4) + 1).toString(), year });
    }
    return $t('%1cb', { number: (Math.floor(month0 / 3) + 1).toString(), year });
}

const previewName = computed(() => RegistrationPeriod.create({ startDate: effectiveStart.value, endDate: effectiveEnd.value, customName: customName.value }).name);

async function goNext() {
    if (saving.value) {
        return;
    }
    saving.value = true;
    errors.errorBox = null;

    try {
        if (effectiveEnd.value.getTime() < effectiveStart.value.getTime()) {
            throw new SimpleError({
                code: 'invalid_field',
                field: 'endDate',
                message: $t('%1Gv'),
            });
        }

        const arr = new PatchableArray() as PatchableArrayAutoEncoder<RegistrationPeriod>;
        arr.addPatch(RegistrationPeriod.patch({
            id: period.id,
            customName: customName.value,
            startDate: effectiveStart.value,
            endDate: effectiveEnd.value,
        }));

        const response = await context.value.authenticatedServer.request({
            method: 'PATCH',
            path: '/registration-periods',
            body: arr,
            decoder: new ArrayDecoder(RegistrationPeriod as Decoder<RegistrationPeriod>),
            owner,
            shouldRetry: false,
        });
        clearOrganizationPeriodsCache();
        clearRegistrationPeriodsCache();

        // Keep the in-memory organization in sync so the user resumes with the saved values.
        const updated = response.data.find(p => p.id === period.id);
        if (updated) {
            period.deepSet(updated);
        }

        await props.saveHandler(navigationActions);
    } catch (e) {
        errors.errorBox = new ErrorBox(e);
    } finally {
        saving.value = false;
    }
}
</script>
