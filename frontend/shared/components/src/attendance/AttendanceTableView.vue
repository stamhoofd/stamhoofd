<template>
    <ModernTableView
        :table-object-fetcher="fetcher"
        :title="$t('Aanwezigheden')"
        :column-configuration-id="isTaken ? 'attendance-results' : 'attendance-answers'"
        :all-columns="columns"
        :list-fields="columns"
        :list-row="listRow"
        list-always-available
        :default-group-column="statusColumn"
        :actions="actions"
        :filter-builders="filterBuilders"
        v-on="canWrite ? { click: edit } : {}"
    >
        <template #list-row-left="{ row }">
            <AttendanceThumbnail :person="row" :badge="isTaken ? getResult(row).icon : undefined" :badge-variant="isTaken ? getResult(row).variant : undefined" :data-attendance-id="row.id" />
        </template>
        <template #empty>
            {{ $t('Er zijn geen leden voor wie deze activiteit bedoeld is.') }}
        </template>
    </ModernTableView>
</template>

<script setup lang="ts">
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import type { UIFilterBuilder } from '#filters/UIFilter.ts';
import { GroupUIFilterBuilder } from '#filters/GroupUIFilter.ts';
import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from '#filters/MultipleChoiceUIFilter.ts';
import { StringFilterBuilder } from '#filters/StringUIFilter.ts';
import { Column } from '#tables/classes/Column.ts';
import type { ListRow } from '#tables/classes/ListRow.ts';
import type { TableAction } from '#tables/classes/TableAction.ts';
import { InMemoryTableAction, MenuTableAction } from '#tables/classes/TableAction.ts';
import { useTableObjectFetcher } from '#tables/classes/TableObjectFetcher.ts';
import ModernTableView from '#tables/ModernTableView.vue';
import { usePositionableSheet } from '#tables/usePositionableSheet.ts';
import { useShow } from '@stamhoofd/browser-navigation';
import { Request } from '@stamhoofd/common-networking';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { FilterWrapperMarker } from '@stamhoofd/structures';
import type { EventAttendance } from '@stamhoofd/structures/attendance/Attendance.js';
import { AttendanceAnswer, AttendanceChange, AttendanceResult } from '@stamhoofd/structures/attendance/Attendance.js';
import { Formatter } from '@stamhoofd/utility';
import { createAttendancesObjectFetcher, resultKeys, answerKeys } from './attendancesObjectFetcher.ts';
import { getAnswerOptions, getAnswerStatus, getResultOptions, getResultStatus } from './attendanceStatus.ts';
import { confirmTakeAttendance } from './confirmTakeAttendance.ts';
import AttendanceThumbnail from './AttendanceThumbnail.vue';
import type { EventAttendances } from './useEventAttendances.ts';
import { createResultChange } from './useEventAttendances.ts';
import { onActivated } from 'vue';

const props = defineProps<{
    attendances: EventAttendances;
    allowMaybe: boolean;
    canWrite: boolean;
    /** Opens an email to these members. Not set if the administrator can't send emails. */
    onEmail?: (attendances: EventAttendance[]) => Promise<void>;
}>();

const show = useShow();
const { presentPositionableSheet } = usePositionableSheet();
// Decides the columns, which can't change while the table is open
const isTaken = props.attendances.isTaken;
const fetcher = useTableObjectFetcher<EventAttendance>(createAttendancesObjectFetcher(props.attendances));
// After recording: also the first time, when this table was made below that view
onActivated(() => fetcher.reset(true, true));
const getResult = (attendance: EventAttendance) => getResultStatus(attendance.result!);

const compareText = (a: string, b: string) => a.localeCompare(b);
const statusColumn = isTaken
    ? new Column<EventAttendance, number>({
            id: 'result',
            name: $t('Aanwezigheid'),
            getValue: a => resultKeys.indexOf(a.result!),
            format: index => getResultStatus(resultKeys[index]).label,
            compare: (a, b) => a - b,
            group: {
                replacesField: true,
                isValidKey: key => typeof key === 'number' && key in resultKeys,
                getName: index => getResultStatus(resultKeys[index]).label,
                getFilter: index => ({ result: resultKeys[index] }),
                getStyle: index => getGroupStyle(getResultStatus(resultKeys[index])),
            },
        })
    : new Column<EventAttendance, number>({
            id: 'answer',
            name: $t('Antwoord'),
            getValue: a => answerKeys.indexOf(a.answer),
            format: index => getAnswerStatus(answerKeys[index]).label,
            compare: (a, b) => a - b,
            group: {
                replacesField: true,
                isValidKey: key => typeof key === 'number' && key in answerKeys,
                getName: index => getAnswerStatus(answerKeys[index]).label,
                getFilter: index => ({ answer: answerKeys[index] }),
                getStyle: index => getGroupStyle(getAnswerStatus(answerKeys[index])),
            },
        });

function getGroupStyle({ icon, variant }: { icon: string; variant: string }) {
    return { icon, color: variant };
}

const columns: Column<EventAttendance, any>[] = [
    new Column<EventAttendance, string>({ id: 'name', name: $t('Naam'), getValue: a => a.nameWithNickname, compare: compareText }),
    new Column<EventAttendance, string>({
        id: 'groups',
        name: $t('Groep'),
        getValue: a => Formatter.joinLast(a.groups, ', ', ' ' + $t('en') + ' '),
        compare: compareText,
        group: {
            replacesField: true,
            getName: name => name || $t('Geen groep'),
            getFilter: name => ({ groups: name }),
        },
    }),
    statusColumn,
    new Column<EventAttendance, string>({ id: 'reason', name: $t('Reden'), getValue: a => a.reason ?? '', compare: compareText }),
];

const listRow: ListRow<EventAttendance> = {
    getTitle: a => a.nameWithNickname,
    titleFields: ['name'],
    isDefaultField: () => true,
    getContent(a, fields) {
        const pills = [];
        if (isTaken) {
            if (fields.has('result')) {
                pills.push({ ...getResultPill(a), filled: true });
            } else if (a.result === AttendanceResult.Absent && a.answer && a.answer !== AttendanceAnswer.Absent) {
                // Only what differs from what the member said
                pills.push({ ...getPill(getAnswerStatus(a.answer)), label: a.answer === AttendanceAnswer.Present ? $t('Zou komen') : $t('Zou misschien komen'), filled: true });
            }
        } else if (fields.has('answer')) {
            pills.push({ ...getPill(getAnswerStatus(a.answer)), filled: true });
        }
        // Someone who was there anyway had no reason to be absent
        const wasPresent = isTaken && a.result === AttendanceResult.Present;
        // Always read, because the row adds the fields that are not read
        const reason = fields.text('reason');
        return { facts: [fields.text('groups'), wasPresent ? '' : reason], pills };
    },
};

function getPill({ label, icon, variant }: ReturnType<typeof getAnswerStatus>) {
    return { label, icon, variant: variant === 'gray' ? undefined : variant };
}

function getResultPill(attendance: EventAttendance) {
    return getPill(getResult(attendance));
}

const builders: UIFilterBuilder[] = [
    isTaken
        ? new MultipleChoiceFilterBuilder({
                name: $t('Aanwezigheid'),
                icon: 'check-list-filled',
                options: getResultOptions().map(({ label, value }) => new MultipleChoiceUIFilterOption(label, value)),
                wrapper: { result: { $in: FilterWrapperMarker } },
            })
        : new MultipleChoiceFilterBuilder({
                name: $t('Antwoord'),
                icon: 'check-list-filled',
                options: answerKeys.map(answer => new MultipleChoiceUIFilterOption(getAnswerStatus(answer).label, answer)),
                wrapper: { answer: { $in: FilterWrapperMarker } },
            }),
    new StringFilterBuilder({ name: $t('Naam'), icon: 'text-style', key: 'name' }),
    new StringFilterBuilder({ name: $t('Groep'), icon: 'group', key: 'groups' }),
];
const filterBuilders = [new GroupUIFilterBuilder({ builders }), ...builders];

const actions: TableAction<EventAttendance>[] = [
    new InMemoryTableAction<EventAttendance>({
        name: isTaken ? $t('Aanwezigheden aanpassen') : $t('Aanwezigheden opnemen'),
        icon: 'check-list-filled',
        priority: 10,
        needsSelection: false,
        enabled: () => props.canWrite,
        handler: async () => {
            if (!await confirmTakeAttendance(props.attendances)) {
                return;
            }
            await show({
                components: [AsyncComponent(() => import('./TakeAttendanceView.vue'), {
                    attendances: props.attendances,
                    allowMaybe: props.allowMaybe,
                })],
            });
        },
    }),
    new InMemoryTableAction<EventAttendance>({
        name: $t('E-mailen'),
        icon: 'email',
        priority: 9,
        enabled: () => !!props.onEmail,
        handler: async attendances => await props.onEmail?.(attendances),
    }),
    new MenuTableAction<EventAttendance>({
        name: isTaken ? $t('Aanwezigheid aanpassen') : $t('Antwoord aanpassen'),
        icon: 'edit',
        priority: 8,
        groupIndex: 1,
        allowAutoSelectAll: false,
        enabled: () => props.canWrite,
        childActions: (isTaken ? getResultOptions() : getAnswerOptions({ allowMaybe: props.allowMaybe })).map(option => new InMemoryTableAction<EventAttendance>({
            name: option.label,
            icon: option.icon,
            allowAutoSelectAll: false,
            handler: async attendances => await changeAll(attendances, option.value),
        })),
    }),
];

async function changeAll(attendances: EventAttendance[], value: AttendanceAnswer | AttendanceResult) {
    try {
        await props.attendances.change(attendances.map(attendance => isTaken
            ? createResultChange(attendance, value as AttendanceResult)
            : AttendanceChange.create({ memberId: attendance.id, answer: value as AttendanceAnswer }),
        ));
        fetcher.reset(true, true);
    } catch (error) {
        if (Request.isNetworkError(error)) {
            // The server can have saved it, without us getting the response
            fetcher.reset(true, true);
        }
        Toast.fromError(error).show();
    }
}

async function edit(attendance: EventAttendance) {
    // In the column view there is no thumbnail
    const anchor = document.querySelector<HTMLElement>(`[data-attendance-id="${attendance.id}"]`) ?? document.activeElement as HTMLElement;
    await presentPositionableSheet({ currentTarget: anchor } as unknown as MouseEvent, {
        components: [AsyncComponent(() => import('./EditAttendanceView.vue'), {
            attendances: props.attendances,
            attendance,
            allowMaybe: props.allowMaybe,
            onSaved: () => fetcher.reset(true, true),
        })],
        // Leaves room for the reason, which only shows for some choices
    }, { width: 440, padding: 4, minimumHeight: 400 });
}
</script>
