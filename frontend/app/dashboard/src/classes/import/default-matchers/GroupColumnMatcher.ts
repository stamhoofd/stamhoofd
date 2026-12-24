import { SimpleError } from '@stamhoofd/common-errors';
import type { Group } from '@stamhoofd/structures';
import { GroupType } from '@stamhoofd/structures';
import { StringCompare } from '@stamhoofd/utility';
import type XLSX from 'xlsx';
import type { ColumnMatcher } from '../ColumnMatcher';
import type { ImportMemberResult } from '../ImportMemberResult';
import { MemberDetailsMatcherCategory } from '../MemberDetailsMatcherCategory';

export class GroupColumnMatcher implements ColumnMatcher {
    id = 'GroupColumnMatcher';
    category: MemberDetailsMatcherCategory = MemberDetailsMatcherCategory.Member;

    constructor(private readonly getGroups: () => Group[]) {

    }

    getName(): string {
        return 'Inschrijvingsgroep';
    }

    doesMatch(columnName: string, _examples: string[]): boolean {
        const cleaned = columnName.trim().toLowerCase();

        const possibleMatch = ['groep', 'tak', 'indeling', 'categorie', 'ploeg'];

        for (const word of possibleMatch) {
            if (cleaned.includes(word)) {
                // check if the full name was really used, and not only the first or last name
                return true;
            }
        }
        return false;
    }

    private getDigits(value: string): string {
        return value.replace(/\D/g, '');
    }

    private getExactMatches(groups: Group[], value: string): Group[] {
        const cleaned = value.trim().toLowerCase();
        return groups.filter(group => group.settings.name.toString().trim().toLowerCase() === cleaned);
    }

    setValue(cell: XLSX.CellObject | undefined, importResult: ImportMemberResult) {
        if (!cell) {
            throw new SimpleError({
                code: 'invalid_type',
                message: $t('%18S'),
            });
        }

        // A group name that is a number is stored as a numeric cell
        const value = typeof cell.v === 'number' ? cell.v.toString() : cell.v;

        if (typeof value !== 'string' || !value) {
            throw new SimpleError({
                code: 'invalid_type',
                message: $t('%18T'),
            });
        }

        const groups = this.getGroups().filter(group => group.type === GroupType.Membership);
        const waitingLists = this.getGroups().filter(group => group.type === GroupType.WaitingList);
        const exactMatches = this.getExactMatches(groups, value);
        const exactWaitingLists = this.getExactMatches(waitingLists, value);
        let matchedGroup: Group | null = null;

        if (exactMatches.length === 1) {
            matchedGroup = exactMatches[0];
        } else if (exactMatches.length === 0 && exactWaitingLists.length === 1) {
            matchedGroup = exactWaitingLists[0];
        } else if (exactMatches.length === 0) {
            // A typo never selects a waiting list
            const digits = this.getDigits(value);
            let minError = 2;
            let ambiguous = false;

            for (const group of groups) {
                const name = group.settings.name.toString();
                if (this.getDigits(name) !== digits) {
                    // A different number is a different group, not a typo
                    continue;
                }

                const err = StringCompare.typoCount(name, value);
                if (err < minError) {
                    matchedGroup = group;
                    minError = err;
                    ambiguous = false;
                } else if (err === minError && matchedGroup) {
                    ambiguous = true;
                }
            }

            if (ambiguous) {
                // Two groups are equally close: do not guess
                matchedGroup = null;
            }
        }
        importResult.importRegistrationResult.group = matchedGroup;

        if (!matchedGroup) {
            throw new SimpleError({
                code: 'invalid_type',
                message: $t('%18U', { group: value }),
            });
        }
    }
}
