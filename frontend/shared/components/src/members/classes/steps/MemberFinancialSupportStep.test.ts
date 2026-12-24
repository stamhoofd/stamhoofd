import { UitpasNumberDetails, UitpasSocialTariff, UitpasSocialTariffStatus } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { FinancialSupportAnswer } from '../../testing/createFinancialSupportFamily';
import { createFinancialSupportFamily } from '../../testing/createFinancialSupportFamily';
import type { MemberStepManager } from '../MemberStepManager';
import { getAllMemberSteps } from './getAllMemberSteps';
import { MemberFinancialSupportStep } from './MemberFinancialSupportStep';
import { MemberUitpasStep } from './MemberUitpasStep';

const THREE_MONTHS = 60 * 1000 * 60 * 24 * 31 * 3;
const THREE_YEARS = 60 * 1000 * 60 * 24 * 365 * 3;

const NOW = new Date('2026-06-15T12:00:00.000Z');
const FOUR_MONTHS_AGO = new Date('2026-02-15T12:00:00.000Z');
const ELEVEN_MONTHS_AGO = new Date('2025-07-15T12:00:00.000Z');
const JUST_UNDER_A_YEAR_AGO = new Date('2025-06-15T12:00:01.000Z');
const JUST_OVER_A_YEAR_AGO = new Date('2025-06-15T11:59:59.000Z');
const TWO_YEARS_AGO = new Date('2024-06-15T12:00:00.000Z');

function createManager(answer: FinancialSupportAnswer, { uitpasReviewedAt, preventSelfAssignment }: { uitpasReviewedAt?: Date; preventSelfAssignment?: boolean } = {}) {
    const { members: [member] } = createFinancialSupportFamily([answer], { preventSelfAssignment });

    if (uitpasReviewedAt) {
        member.patchedMember.details.reviewTimes.markReviewed('uitpasNumber', uitpasReviewedAt);
    }

    return { member, context: { user: null } } as unknown as MemberStepManager;
}

function isEnabled(answer: FinancialSupportAnswer, outdatedTime: number | null = THREE_MONTHS, preventSelfAssignment = false) {
    return new MemberFinancialSupportStep({ outdatedTime }).isEnabled(createManager(answer, { preventSelfAssignment }));
}

describe('MemberFinancialSupportStep.isEnabled', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(NOW);
        TestUtils.setEnvironment('userMode', 'platform');
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    test('asked when never answered', () => {
        expect(isEnabled(null)).toBe(true);
        expect(isEnabled(null, null)).toBe(true);
    });

    describe.each([false, true])('member who answered %s', (value) => {
        test('skipped when answered recently', () => {
            expect(isEnabled({ value, date: NOW })).toBe(false);
        });

        test('skipped when the answer is older than 3 months, but younger than a year', () => {
            expect(isEnabled({ value, date: FOUR_MONTHS_AGO })).toBe(false);
            expect(isEnabled({ value, date: ELEVEN_MONTHS_AGO })).toBe(false);
            expect(isEnabled({ value, date: JUST_UNDER_A_YEAR_AGO })).toBe(false);
        });

        test('asked again when the answer is older than a year', () => {
            expect(isEnabled({ value, date: JUST_OVER_A_YEAR_AGO })).toBe(true);
            expect(isEnabled({ value, date: TWO_YEARS_AGO })).toBe(true);
        });

        test('a longer outdated time is kept', () => {
            expect(isEnabled({ value, date: TWO_YEARS_AGO }, THREE_YEARS)).toBe(false);
        });

        test('never asked again for administrators', () => {
            expect(isEnabled({ value, date: TWO_YEARS_AGO }, null)).toBe(false);
        });
    });

    describe('self assignment is prevented', () => {
        test('never asked again with financial support', () => {
            expect(isEnabled({ value: true, date: TWO_YEARS_AGO }, THREE_MONTHS, true)).toBe(false);
        });

        test('asked again without financial support', () => {
            expect(isEnabled({ value: false, date: TWO_YEARS_AGO }, THREE_MONTHS, true)).toBe(true);
        });
    });

    test('never asked again with an active social tariff of UiTPAS', () => {
        const manager = createManager({ value: true, date: TWO_YEARS_AGO });
        manager.member.addDetailsPatch({
            uitpasNumberDetails: UitpasNumberDetails.create({
                uitpasNumber: '0900000031618',
                socialTariff: UitpasSocialTariff.create({ status: UitpasSocialTariffStatus.Active }),
            }),
        });

        expect(new MemberFinancialSupportStep({ outdatedTime: THREE_MONTHS }).isEnabled(manager)).toBe(false);
    });

    test('the other steps are still asked again after 3 months', () => {
        const manager = createManager({ value: false, date: FOUR_MONTHS_AGO }, { uitpasReviewedAt: FOUR_MONTHS_AGO });
        const steps = getAllMemberSteps(manager.member, null);

        const enabled = (type: typeof MemberFinancialSupportStep | typeof MemberUitpasStep) => steps.find(step => step instanceof type)!.isEnabled(manager);

        expect(enabled(MemberUitpasStep)).toBe(true);
        expect(enabled(MemberFinancialSupportStep)).toBe(false);
    });
});
