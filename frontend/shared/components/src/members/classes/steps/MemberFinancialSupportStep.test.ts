import { BooleanStatus, MemberDetails, MemberWithRegistrationsBlob, OrganizationRecordsConfiguration, Platform, PlatformConfig, PlatformFamily, PlatformMember, PropertyFilter } from '@stamhoofd/structures';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { MemberStepManager } from '../MemberStepManager';
import { getAllMemberSteps } from './getAllMemberSteps';
import { MemberFinancialSupportStep } from './MemberFinancialSupportStep';
import { MemberUitpasStep } from './MemberUitpasStep';

const THREE_MONTHS = 60 * 1000 * 60 * 24 * 31 * 3;

const NOW = new Date('2026-06-15T12:00:00.000Z');
const FOUR_MONTHS_AGO = new Date('2026-02-15T12:00:00.000Z');
const ELEVEN_MONTHS_AGO = new Date('2025-07-15T12:00:00.000Z');
const JUST_UNDER_A_YEAR_AGO = new Date('2025-06-15T12:00:01.000Z');
const JUST_OVER_A_YEAR_AGO = new Date('2025-06-15T11:59:59.000Z');
const TWO_YEARS_AGO = new Date('2024-06-15T12:00:00.000Z');

type Answer = { value: boolean; date: Date } | null;

/** A platform member (userMode platform) where the platform asks for financial support and the UiTPAS number */
function createManager(answer: Answer, uitpasReviewedAt?: Date) {
    const platform = Platform.create({
        config: PlatformConfig.create({
            recordsConfiguration: OrganizationRecordsConfiguration.create({
                financialSupport: true,
                uitpasNumber: PropertyFilter.createDefault(),
            }),
        }),
    });
    const family = new PlatformFamily({ platform, contextOrganization: null });

    const member = new PlatformMember({
        family,
        member: MemberWithRegistrationsBlob.create({
            details: MemberDetails.create({
                firstName: 'Jan',
                lastName: 'Peeters',
                requiresFinancialSupport: answer ? BooleanStatus.create(answer) : null,
            }),
        }),
    });
    family.add(member);

    if (uitpasReviewedAt) {
        member.patchedMember.details.reviewTimes.markReviewed('uitpasNumber', uitpasReviewedAt);
    }

    return { member, context: { user: null } } as unknown as MemberStepManager;
}

function isEnabled(answer: Answer, outdatedTime: number | null = THREE_MONTHS) {
    return new MemberFinancialSupportStep({ outdatedTime }).isEnabled(createManager(answer));
}

describe('MemberFinancialSupportStep.isEnabled', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(NOW);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    test('asked when never answered', () => {
        expect(isEnabled(null)).toBe(true);
        expect(isEnabled(null, null)).toBe(true);
    });

    describe('member without financial support', () => {
        test('skipped when answered recently', () => {
            expect(isEnabled({ value: false, date: NOW })).toBe(false);
        });

        test('skipped when the answer is older than 3 months, but younger than a year', () => {
            expect(isEnabled({ value: false, date: FOUR_MONTHS_AGO })).toBe(false);
            expect(isEnabled({ value: false, date: ELEVEN_MONTHS_AGO })).toBe(false);
            expect(isEnabled({ value: false, date: JUST_UNDER_A_YEAR_AGO })).toBe(false);
        });

        test('asked again when the answer is older than a year', () => {
            expect(isEnabled({ value: false, date: JUST_OVER_A_YEAR_AGO })).toBe(true);
            expect(isEnabled({ value: false, date: TWO_YEARS_AGO })).toBe(true);
        });

        test('never asked again for administrators', () => {
            expect(isEnabled({ value: false, date: TWO_YEARS_AGO }, null)).toBe(false);
        });
    });

    describe('member with financial support', () => {
        test('never asked again', () => {
            expect(isEnabled({ value: true, date: NOW })).toBe(false);
            expect(isEnabled({ value: true, date: FOUR_MONTHS_AGO })).toBe(false);
            expect(isEnabled({ value: true, date: TWO_YEARS_AGO })).toBe(false);
            expect(isEnabled({ value: true, date: TWO_YEARS_AGO }, null)).toBe(false);
        });
    });

    test('the other steps are still asked again after 3 months', () => {
        const manager = createManager({ value: false, date: FOUR_MONTHS_AGO }, FOUR_MONTHS_AGO);
        const steps = getAllMemberSteps(manager.member, null);

        const enabled = (type: typeof MemberFinancialSupportStep | typeof MemberUitpasStep) => steps.find(step => step instanceof type)!.isEnabled(manager);

        expect(enabled(MemberUitpasStep)).toBe(true);
        expect(enabled(MemberFinancialSupportStep)).toBe(false);
    });
});
