import { useAppContext } from '#context/appContext.ts';
import type { File, ObjectWithRecords, RecordAnswer, RecordCategory, RecordFilterOptions, RecordSettings } from '@stamhoofd/structures';
import { RecordCheckboxAnswer, RecordFileAnswer, RecordImageAnswer, RecordType } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import type { ComputedRef } from 'vue';
import { computed } from 'vue';

export type RecordAnswerRow = {
    id: string;
    label: string;
} & ({
    /** One question with its answer. */
    record: RecordSettings;
    answer: RecordAnswer | undefined;
    /** The uploaded file or image that can be downloaded. */
    file: File | null;
} | {
    /** A subcategory with only answered checkboxes: one question with the ticked checkboxes as the answer. */
    record: null;
    selected: { value: string; description?: string }[];
});

export type RecordAnswerSection = {
    id: string;
    /** The name of the category, and of the subcategory if it has one. */
    title: string;
    /** Only the name of the category or subcategory of this section. */
    name: string;
    rows: RecordAnswerRow[];
    /** Questions are often long, so they get the full width. The name of a subcategory fits next to its answers. */
    layout: 'default' | 'stacked';
};

function getFile(answer: RecordAnswer | undefined): File | null {
    if (answer instanceof RecordFileAnswer) {
        return answer.file;
    }
    if (answer instanceof RecordImageAnswer) {
        return answer.image?.resolutions[0]?.file ?? null;
    }
    return null;
}

/**
 * Splits the answers of a category in sections without titles inside them: the questions of the category itself with its
 * checkbox subcategories, and then one section per subcategory with other questions.
 */
export function getRecordAnswerSections<T extends ObjectWithRecords>(category: RecordCategory, value: T, filterOptions?: RecordFilterOptions): RecordAnswerSection[] {
    const answers = value.getRecordAnswers();

    const getQuestions = (records: RecordSettings[]): RecordAnswerRow[] => records.map(record => ({
        id: record.id,
        label: record.name.toString(),
        record,
        answer: answers.get(record.id),
        file: getFile(answers.get(record.id)),
    }));

    const questions = getQuestions(category.filterRecords(value, filterOptions));
    const checkboxRows: RecordAnswerRow[] = [];
    const childSections: RecordAnswerSection[] = [];

    for (const child of category.filterChildCategories(value, filterOptions)) {
        const records = child.filterRecords(value, filterOptions);
        if (records.length === 0) {
            continue;
        }

        // With an unanswered checkbox, every checkbox gets its own row: not ticked and never answered are different
        if (records.every(record => record.type === RecordType.Checkbox && answers.has(record.id))) {
            checkboxRows.push({
                id: child.id,
                label: child.name.toString(),
                record: null,
                selected: records.flatMap((record) => {
                    const answer = answers.get(record.id);
                    return answer instanceof RecordCheckboxAnswer && answer.selected ? [{ value: record.name.toString(), description: answer.comments }] : [];
                }),
            });
            continue;
        }

        childSections.push({
            id: child.id,
            title: `${category.name.toString()}: ${child.name.toString()}`,
            name: child.name.toString(),
            rows: getQuestions(records),
            layout: 'stacked',
        });
    }

    const rows = [...questions, ...checkboxRows];
    if (rows.length === 0) {
        return childSections;
    }

    return [
        {
            id: category.id,
            title: category.name.toString(),
            name: category.name.toString(),
            rows,
            layout: questions.length > 0 ? 'stacked' : 'default',
        },
        ...childSections,
    ];
}

/** The sections with the answers the user can read. Administrators can read all answers that reach them. */
export function useRecordAnswerSections(props: { value: ObjectWithRecords; category: RecordCategory; isAdmin?: boolean | null }): ComputedRef<RecordAnswerSection[]> {
    const app = useAppContext();

    return computed(() => {
        const isAdmin = props.isAdmin ?? (app === 'dashboard' || app === 'admin');
        return getRecordAnswerSections(props.category, props.value, isAdmin ? undefined : { level: PermissionLevel.Read });
    });
}
