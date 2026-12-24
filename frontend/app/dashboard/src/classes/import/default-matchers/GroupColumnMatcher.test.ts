import { Group, GroupSettings, GroupType, TranslatedString } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import type XLSX from 'xlsx';
import type { ImportMemberResult } from '../ImportMemberResult';
import { ImportRegistrationResult } from '../ImportRegistrationResult';
import { GroupColumnMatcher } from './GroupColumnMatcher';

function createGroup(name: string, type = GroupType.Membership) {
    return Group.create({ type, settings: GroupSettings.create({ name: new TranslatedString(name) }) });
}

function match(groups: Group[], value: string | number) {
    const importResult = { importRegistrationResult: new ImportRegistrationResult() } as ImportMemberResult;
    const cell: XLSX.CellObject = typeof value === 'number' ? { t: 'n', v: value } : { t: 's', v: value };
    new GroupColumnMatcher(() => groups).setValue(cell, importResult);
    return importResult.importRegistrationResult.group;
}

test('picks the group with the exact name when an earlier group is one typo away', () => {
    const groups = [createGroup('Groep 1'), createGroup('Groep 2'), createGroup('Groep 3')];

    expect(match(groups, 'Groep 2')).toBe(groups[1]);
    expect(match(groups, ' groep 3 ')).toBe(groups[2]);
});

test('a typo never changes the number in the name', () => {
    expect(() => match([createGroup('Groep 1')], 'Groep 2')).toThrow();
    expect(() => match([createGroup('U8')], 'U9')).toThrow();
});

test('still matches a name with a typo', () => {
    const groups = [createGroup('Welpen'), createGroup('Kapoenen')];

    expect(match(groups, 'Kapoenne')).toBe(groups[1]);
    expect(match([createGroup('Groep 1')], 'Grep 1')).not.toBeNull();
});

test('does not guess when two groups have the same name', () => {
    const groups = [createGroup('Groep 1'), createGroup('groep 1 ')];

    expect(() => match(groups, 'Groep 1')).toThrow();
});

test('matches a waiting list with the exact name', () => {
    const groups = [createGroup('Kapoenen'), createGroup('Wachtlijst kapoenen', GroupType.WaitingList)];

    expect(match(groups, ' wachtlijst Kapoenen ')).toBe(groups[1]);
});

test('picks the registration group when a waiting list has the same name', () => {
    const groups = [createGroup('Kapoenen', GroupType.WaitingList), createGroup('Kapoenen')];

    expect(match(groups, 'Kapoenen')).toBe(groups[1]);
});

test('a typo never selects a waiting list', () => {
    const waitingList = createGroup('Wachtlijst', GroupType.WaitingList);

    expect(() => match([waitingList], 'Wachtlijts')).toThrow();
    // The typo matching between registration groups ignores the waiting list
    const groups = [createGroup('Kapoenen', GroupType.WaitingList), createGroup('Kapoenen 1')];
    expect(match(groups, 'Kapoenn 1')).toBe(groups[1]);
});

test('does not guess between names that are used twice', () => {
    expect(() => match([createGroup('Wachtlijst', GroupType.WaitingList), createGroup('Wachtlijst', GroupType.WaitingList)], 'Wachtlijst')).toThrow();
    expect(() => match([createGroup('Kapoenen'), createGroup('Kapoenen'), createGroup('Kapoenen', GroupType.WaitingList)], 'Kapoenen')).toThrow();
});

test('matches a numeric cell with a group that has a number as name', () => {
    const groups = [createGroup('2015'), createGroup('2016')];

    expect(match(groups, 2016)).toBe(groups[1]);
});

test('does not guess when two groups are equally close', () => {
    const groups = [createGroup('Kapoenen A'), createGroup('Kapoenen B')];

    expect(() => match(groups, 'Kapoenen C')).toThrow();
});

test('fails when no group is close enough', () => {
    const groups = [createGroup('Groep 1'), createGroup('Groep 2')];

    expect(() => match(groups, 'Leiding')).toThrow();
});
