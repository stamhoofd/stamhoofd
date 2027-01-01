<template>
    <STView :title="$t('Aanwezigheden opnemen')" data-testid="take-attendance-view">
        <template #title>
            <STTitle>
                {{ $t('Aanwezigheden opnemen') }}
                <template v-if="people.length" #suffix>
                    <span data-testid="attendance-count">{{ $t('{count} van {total} aanwezig', { count: count.toString(), total: people.length.toString() }) }}</span>
                </template>
            </STTitle>
        </template>
        <STErrorsDefault :error-box="errors.errorBox" />
        <LoadingBox v-if="!attendances.list && !errors.errorBox" />
        <template v-if="attendances.list">
            <STMessageBox v-if="!people.length">
                {{ $t('Er zijn geen leden voor wie deze activiteit bedoeld is.') }}
            </STMessageBox>
            <template v-else>
                <STSecondaryText
                    class="intro"
                    :label="$isIOS || $isAndroid
                        ? $t('Tik op wie er is, of houd ingedrukt voor andere opties. De rest telt als afwezig of verontschuldigd. Alles wordt meteen bewaard.')
                        : $t('Klik op wie er is, of klik met de rechtermuisknop voor andere opties. De rest telt als afwezig of verontschuldigd. Alles wordt meteen bewaard.')"
                />
                <STSearchBar v-model="query" class="search" />
                <STMessageBox v-if="!groups.length">
                    {{ $t('Geen leden gevonden') }}
                </STMessageBox>
                <template v-for="group of groups" :key="group.key ?? 'unanswered'">
                    <STTitle :level="2" class="group-title">
                        {{ group.name }}
                        <template #suffix>
                            {{ group.people.length }}
                        </template>
                        <template v-if="group.canMarkAll && !query && (marked?.key === group.key || (!markedGroups.has(group.key) && getUnmarked(group.people).length))" #actions>
                            <STButton v-if="marked?.key === group.key" variant="text" icon="undo" data-testid="undo-mark-all" @click="undoMarkAll">
                                {{ $t('Ongedaan maken') }}
                            </STButton>
                            <STButton v-else class="mark-all" variant="text" icon="success" icon-variant="success" data-testid="mark-all" @click="markAll(group.key, getUnmarked(group.people))">
                                {{ getMarkAllText(group.people) }}
                            </STButton>
                        </template>
                    </STTitle>
                    <div class="grid">
                        <STCheckTile
                            v-for="person of group.people"
                            :key="person.id"
                            v-long-press="(event: MouseEvent) => showMenu(person.id, event)"
                            :model-value="recorder.isPresent(person.id)"
                            :title="person.nickname || person.firstName || person.lastName"
                            :description="person.nickname ? person.name : (person.firstName ? person.lastName : undefined)"
                            :error="recorder.hasFailed(person.id) ? $t('Nog niet bewaard') : null"
                            data-testid="attendance-tile"
                            @update:model-value="toggle(person, $event)"
                            @contextmenu.prevent="showMenu(person.id, $event)"
                        >
                            <AttendanceThumbnail :person="person" variant="success" :pixels="64" />
                        </STCheckTile>
                    </div>
                </template>
            </template>
        </template>
    </STView>
</template>

<script setup lang="ts">
import LoadingBox from '#containers/LoadingBox.vue';
import { ErrorBox } from '#errors/ErrorBox.ts';
import STErrorsDefault from '#errors/STErrorsDefault.vue';
import { useErrors } from '#errors/useErrors.ts';
import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import { ContextMenu, ContextMenuItem } from '#overlays/ContextMenu.ts';
import { Request } from '@stamhoofd/common-networking';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { EventAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { AttendanceAnswer, AttendanceChange } from '@stamhoofd/structures/attendance/Attendance.js';
import { hasAttendanceAnswers } from '@stamhoofd/structures/attendance/attendanceAnswerPeriod.js';
import STButton from '@stamhoofd/ui/actions/STButton.vue';
import STMessageBox from '@stamhoofd/ui/feedback/STMessageBox.vue';
import STCheckTile from '@stamhoofd/ui/inputs/STCheckTile.vue';
import STSearchBar from '@stamhoofd/ui/inputs/STSearchBar.vue';
import STView from '@stamhoofd/ui/layout/STView.vue';
import STSecondaryText from '@stamhoofd/ui/typography/STSecondaryText.vue';
import STTitle from '@stamhoofd/ui/typography/STTitle.vue';
import { StringCompare } from '@stamhoofd/utility';
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { askReason } from './askAttendanceReason.ts';
import { AttendanceRecorder } from './AttendanceRecorder.ts';
import AttendanceThumbnail from './AttendanceThumbnail.vue';
import type { EventAttendances } from './useEventAttendances.ts';

const props = defineProps<{
    attendances: EventAttendances;
    allowMaybe: boolean;
}>();

const errors = useErrors();
const recorder = reactive(new AttendanceRecorder(props.attendances, error => Toast.fromError(error).show())) as AttendanceRecorder;
const query = ref('');
/** Marked with one tap, until the first tap on a person: undoing later would also undo the exceptions. */
const marked = ref<{ key: AttendanceAnswer | null; ids: string[] } | null>(null);

/** The button does not come back afterwards: who is not marked then was unmarked on purpose. */
const markedGroups = ref(new Set<AttendanceAnswer | null>());

const people = computed(() => props.attendances.attendances);
const count = computed(() => people.value.filter(p => recorder.isPresent(p.id)).length);
const hasFailed = computed(() => people.value.some(p => recorder.hasFailed(p.id)));

// Not above the people: they would move while someone taps on them
const unsavedToast = Toast.warning($t('Nog niet alles is bewaard. We proberen het opnieuw zodra je terug verbinding hebt.')).setHide(null).setTestId('attendance-unsaved');
watch(hasFailed, failed => failed ? unsavedToast.show() : unsavedToast.hide());

const groups = computed(() => {
    const membersCouldAnswer = hasAttendanceAnswers(props.attendances.event);
    return [
        { key: AttendanceAnswer.Present, name: $t('Zou komen'), canMarkAll: true },
        { key: AttendanceAnswer.Maybe, name: $t('Misschien'), canMarkAll: false },
        // Without answers of members, everyone is expected
        { key: null, name: membersCouldAnswer ? $t('Nog geen antwoord') : $t('Leden'), canMarkAll: !membersCouldAnswer },
        { key: AttendanceAnswer.Absent, name: $t('Verontschuldigd'), canMarkAll: false },
    ].map(group => ({
        ...group,
        people: people.value.filter(p => p.answer === group.key && (!query.value || StringCompare.contains(p.nameWithNickname, query.value))),
    })).filter(group => group.people.length);
});

function toggle(person: EventAttendance, isPresent: boolean) {
    marked.value = null;
    recorder.set([person.id], isPresent);
}

/** What someone said before the event decides whether they are absent or excused. By id: the list can load again before a long press. */
async function showMenu(memberId: string, event: MouseEvent) {
    const person = people.value.find(p => p.id === memberId);
    if (!person) {
        return;
    }
    const answerItem = (answer: AttendanceAnswer | null, name: string) => new ContextMenuItem({
        name,
        selected: person.answer === answer,
        action: async () => await setAnswer(person, answer),
    });
    const canHaveReason = person.answer === AttendanceAnswer.Maybe || person.answer === AttendanceAnswer.Absent;

    await new ContextMenu([
        [
            answerItem(AttendanceAnswer.Present, $t('Zou komen')),
            ...(props.allowMaybe ? [answerItem(AttendanceAnswer.Maybe, $t('Misschien'))] : []),
            answerItem(AttendanceAnswer.Absent, $t('Verontschuldigd')),
            // To undo a choice for the wrong person
            answerItem(null, $t('Geen antwoord')),
        ],
        canHaveReason
            ? [new ContextMenuItem({
                    name: person.reason ? $t('Reden aanpassen') : $t('Reden invullen'),
                    description: person.reason ?? undefined,
                    icon: 'edit',
                    action: () => askReasonOf(person),
                })]
            : [],
    ]).show({ clickEvent: event });
}

async function setAnswer(person: EventAttendance, answer: AttendanceAnswer | null) {
    const isExcused = answer === AttendanceAnswer.Absent;
    try {
        await recorder.change(AttendanceChange.create({
            memberId: person.id,
            answer,
            // Someone who is excused is not there. Before the first person is present, nobody has a result.
            ...(isExcused && (props.attendances.isTaken || recorder.isPresent(person.id)) ? { result: null } : {}),
        }));
    } catch (error) {
        Toast.fromError(error).show();
        return;
    }
    if (isExcused) {
        askReasonOf(person);
    }
}

function askReasonOf(person: EventAttendance) {
    askReason($t('Waarom is {name} er niet bij?', { name: person.firstName }), person.reason, {
        save: async reason => await recorder.change(AttendanceChange.create({ memberId: person.id, reason })),
    });
}

function getUnmarked(group: EventAttendance[]) {
    return group.filter(p => !recorder.isPresent(p.id));
}

function getMarkAllText(group: EventAttendance[]) {
    if (group.length === 1) {
        return $t('Aanduiden');
    }
    const count = getUnmarked(group).length;
    return count === group.length
        ? $t('Alle {count} aanduiden', { count: count.toString() })
        : $t('Overige {count} aanduiden', { count: count.toString() });
}

function markAll(key: AttendanceAnswer | null, group: EventAttendance[]) {
    markedGroups.value.add(key);
    marked.value = { key, ids: group.map(p => p.id) };
    recorder.set(marked.value.ids, true);
}

function undoMarkAll() {
    if (!marked.value) {
        return;
    }
    recorder.set(marked.value.ids, false);
    markedGroups.value.delete(marked.value.key);
    marked.value = null;
}

async function load() {
    try {
        await props.attendances.load();
    } catch (error) {
        if (!Request.isAbortError(error) && !props.attendances.list) {
            errors.errorBox = new ErrorBox(error);
        }
    }
}

onMounted(load);
onBeforeUnmount(() => {
    recorder.destroy();
    unsavedToast.hide();
});

async function shouldNavigateAway() {
    await recorder.save();
    if (!recorder.hasUnsavedChanges) {
        return true;
    }
    return await CenteredMessage.confirm({
        title: $t('Nog niet alles is bewaard'),
        description: $t('Je hebt geen verbinding. Sluit je dit scherm nu, dan verlies je wie nog niet bewaard is.'),
        confirmText: $t('Toch sluiten'),
        destructive: true,
    });
}

defineExpose({ shouldNavigateAway });
</script>

<style scoped lang="scss">
@use '@stamhoofd/scss/base/variables' as *;

.intro {
    margin: 0 0 16px;
}

.search {
    margin-bottom: 20px;
}

// The actions of a group can disappear while people are marked: a title without them has less space below it
:deep(.group-title:not(.style-with-button)) {
    padding-bottom: 12px;
}

.mark-all.button {
    color: $color-success-dark;
}

.grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(84px, 1fr));
    gap: 10px 4px;
    margin: 0 -6px 26px;
}
</style>
