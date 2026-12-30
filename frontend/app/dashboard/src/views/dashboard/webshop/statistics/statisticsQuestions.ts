import { MultipleChoiceFilterBuilder, MultipleChoiceUIFilterOption } from '@stamhoofd/components/filters/MultipleChoiceUIFilter.ts';
import type { InMemoryFilterCompiler, InMemoryFilterDefinitions, PrivateOrderWithTickets, PrivateWebshop, RecordSettings, WebshopPreview } from '@stamhoofd/structures';
import { compileToInMemoryFilter, createInMemoryFilterCompiler, FilterWrapperMarker, privateOrderWithTicketsFilterCompilers, RecordCheckboxAnswer, RecordChooseOneAnswer, RecordIntegerAnswer, RecordMultipleChoiceAnswer, RecordTextAnswer, RecordType } from '@stamhoofd/structures';
import { StringCompare } from '@stamhoofd/utility';
import { markRaw } from 'vue';
import type { ItemScope } from './webshopStatistics';
import type { StatisticsRow } from './statisticsRows';
import { formatPart } from './formatStatistics';
import { getRevenue } from './webshopStatistics';

/** A question of the order details, such as the class of a pupil. The filter chooses the orders with some of its answers. */
export type StatisticsQuestion = { record: RecordSettings; builder: MultipleChoiceFilterBuilder };

type Answer = { id: string; name: string };

const choiceTypes = [RecordType.ChooseOne, RecordType.MultipleChoice, RecordType.Checkbox];
/** Everyone can answer these differently, so they are only useful when answers come back. */
const openTypes = [RecordType.Text, RecordType.Integer];
const noAnswer = '-';
const filterKey = 'statisticsAnswers';

/** The questions whose answers can be counted. Not those with contact details, long texts, dates, files or sensitive data. */
export function getStatisticsQuestions(webshop: PrivateWebshop | WebshopPreview): StatisticsQuestion[] {
    return webshop.meta.allRecordCategories
        .flatMap(category => category.getAllRecords())
        .filter(record => !record.sensitive && [...choiceTypes, ...openTypes].includes(record.type))
        .map(record => ({
            record,
            // Raw, so the builder of a filter in a ref is still this one and not a reactive copy
            builder: markRaw(new MultipleChoiceFilterBuilder({
                name: record.name.toString(),
                icon: 'check-list',
                options: [],
                wrapper: { [filterKey]: { [record.id]: { $in: FilterWrapperMarker } } },
            })),
        }));
}

/** Only keeps punctuation between digits: “1,5” is not “15”. */
function normalizeAnswer(text: string) {
    return StringCompare.normalize(text).replace(/[^\p{L}\p{N}]+/gu, (separator: string, index: number, all: string) => {
        return /\d/.test(all.charAt(index - 1)) && /\d/.test(all.charAt(index + separator.length)) ? separator.trim() || ' ' : '';
    });
}

/** The answers of one order. Texts that only differ in capitals, spaces or punctuation, such as “3A” and “3 a”, are the same. */
function getAnswers(order: PrivateOrderWithTickets, record: RecordSettings): Answer[] {
    const answer = order.data.recordAnswers.get(record.id);
    if (answer instanceof RecordCheckboxAnswer) {
        return [answer.selected ? { id: 'true', name: $t('%BM') } : { id: 'false', name: $t('%BN') }];
    }
    if ((answer instanceof RecordChooseOneAnswer || answer instanceof RecordMultipleChoiceAnswer) && answer.selectedChoices.length) {
        return answer.selectedChoices.map(({ id, name }) => ({ id, name: (record.choices.find(choice => choice.id === id)?.name ?? name).toString() }));
    }
    if (answer instanceof RecordIntegerAnswer && answer.value !== null) {
        return [{ id: answer.value.toString(), name: answer.value.toString() }];
    }
    if (answer instanceof RecordTextAnswer && answer.value !== null) {
        const name = answer.value.trim();
        const id = normalizeAnswer(name);
        if (id) {
            return [{ id, name }];
        }
    }
    return [{ id: noAnswer, name: $t('%1CJ') }];
}

/**
 * The different answers in these orders, each with the way it is written most. Empty when they say nothing: everyone
 * answered the same, or an open question has mostly different answers, such as a name.
 */
export function getAnswerOptions(orders: PrivateOrderWithTickets[], record: RecordSettings): Answer[] {
    const answers = new Map<string, Map<string, number>>();
    let count = 0;
    for (const { id, name } of orders.flatMap(order => getAnswers(order, record))) {
        const names = answers.get(id) ?? new Map<string, number>();
        names.set(name, (names.get(name) ?? 0) + 1);
        answers.set(id, names);
        count += id === noAnswer ? 0 : 1;
    }
    const different = answers.size - (answers.has(noAnswer) ? 1 : 0);
    if (answers.size < 2 || (openTypes.includes(record.type) && count < different * 2)) {
        return [];
    }
    // Choices in the order of the question, other answers by name: class 2 before class 10
    const order = record.choices.map(choice => choice.id);
    return [...answers]
        .map(([id, names]) => ({ id, name: [...names].reduce((most, name) => name[1] > most[1] ? name : most)[0] }))
        .sort((a, b) => Number(a.id === noAnswer) - Number(b.id === noAnswer) || order.indexOf(a.id) - order.indexOf(b.id) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** The orders per answer, those without an answer last. */
export function getAnswerRows(orders: PrivateOrderWithTickets[], { record, builder }: StatisticsQuestion, scope: ItemScope, sortBy: 'amount' | 'price'): StatisticsRow[] {
    const totals = new Map<string, { amount: number; price: number }>();
    for (const order of orders) {
        for (const { id } of getAnswers(order, record)) {
            const total = totals.get(id) ?? { amount: 0, price: 0 };
            total.amount += 1;
            total.price += getRevenue(order, scope);
            totals.set(id, total);
        }
    }
    return builder.multipleChoiceOptions
        .flatMap(({ name, value }) => {
            const total = totals.get(value as string);
            return total ? [{ id: value as string, name, description: $t('{percentage} van de bestellingen', { percentage: formatPart(total.amount / orders.length) }), ...total }] : [];
        })
        .sort((a, b) => Number(a.id === noAnswer) - Number(b.id === noAnswer) || b[sortBy] - a[sortBy]);
}

export function getAnswerFilterOptions(answers: Answer[]) {
    return answers.map(({ id, name }) => new MultipleChoiceUIFilterOption(name, id));
}

/** The filters on orders, and those on the answers to these questions. */
export function getStatisticsFilterCompilers(questions: StatisticsQuestion[]): InMemoryFilterDefinitions {
    const compileAnswers: InMemoryFilterCompiler = (filter) => {
        const matches = compileToInMemoryFilter(filter, new Map(questions.map(({ record }) => [record.id, createInMemoryFilterCompiler(record.id)])));
        return (order: PrivateOrderWithTickets) => matches(Object.fromEntries(questions.map(({ record }) => [record.id, getAnswers(order, record).map(({ id }) => id)])));
    };
    return new Map([...privateOrderWithTicketsFilterCompilers, [filterKey, compileAnswers]]);
}
