import type { AppType, PlatformMember } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { reactive } from 'vue';
import Checkbox from '#inputs/Checkbox.vue';
import STErrorsDefault from '../../../errors/STErrorsDefault.vue';
import { Validator } from '../../../errors/Validator';
import type { FinancialSupportAnswer } from '../../testing/createFinancialSupportFamily';
import { createFinancialSupportFamily } from '../../testing/createFinancialSupportFamily';
import EditMemberFinancialSupportBox from './EditMemberFinancialSupportBox.vue';

const NOW = new Date('2026-06-15T12:00:00.000Z');
const TWO_YEARS_AGO = new Date('2024-06-15T12:00:00.000Z');

/** Renders the box for the first member of a family, clicks the checkbox the given number of times (default: never), and saves it */
async function save(answers: FinancialSupportAnswer[], options: { app?: AppType; willMarkReviewed?: boolean; preventSelfAssignment?: boolean; clicks?: number } = {}) {
    const { platform, members } = createFinancialSupportFamily(answers, { preventSelfAssignment: options.preventSelfAssignment });
    const validator = new Validator();

    const screen = render(EditMemberFinancialSupportBox, {
        props: {
            member: reactive(members[0]) as PlatformMember,
            validator,
            willMarkReviewed: options.willMarkReviewed ?? true,
        },
        global: {
            components: {
                Checkbox,
                STErrorsDefault,
            },
            provide: {
                $context: {
                    platform,
                    organization: null,
                    user: null,
                },
                stamhoofd_app: options.app ?? 'registration',
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                    formatDate: (date: Date) => date.toISOString(),
                } as any,
            },
            directives: {
                tooltip: {},
            },
        },
    });

    for (let i = 0; i < (options.clicks ?? 0); i++) {
        await screen.getByTestId('financial-support-box').getByRole('checkbox').click({ force: true });
    }

    expect(await validator.validate()).toBe(true);

    return members.map(member => member.patchedMember.details.requiresFinancialSupport);
}

describe('EditMemberFinancialSupportBox', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(NOW);
        TestUtils.setEnvironment('userMode', 'platform');
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    describe('saved by a member', () => {
        test('saves an answer when never answered', async () => {
            const [answer] = await save([null]);

            expect(answer?.value).toBe(false);
            expect(answer?.date).toEqual(NOW);
        });

        // Otherwise an outdated answer stays outdated, and the question is repeated at every registration
        test.each([false, true])('increases the date of the unchanged answer %s', async (value) => {
            const [answer] = await save([{ value, date: TWO_YEARS_AGO }]);

            expect(answer?.value).toBe(value);
            expect(answer?.date).toEqual(NOW);
        });

        test.each([false, true])('also increases the date of family members with the same answer %s', async (value) => {
            const [, sibling] = await save([{ value, date: TWO_YEARS_AGO }, { value, date: TWO_YEARS_AGO }]);

            expect(sibling?.value).toBe(value);
            expect(sibling?.date).toEqual(NOW);
        });

        test('uses a confirmed answer with financial support for the whole family', async () => {
            const [answer, sibling] = await save([{ value: true, date: TWO_YEARS_AGO }, { value: false, date: TWO_YEARS_AGO }]);

            expect(answer?.date).toEqual(NOW);
            expect(sibling?.value).toBe(true);
            expect(sibling?.date).toEqual(NOW);
        });

        // The backend rejects saving it
        test('keeps an answer with financial support untouched when self assignment is prevented', async () => {
            const [answer, sibling] = await save([{ value: true, date: TWO_YEARS_AGO }, { value: true, date: TWO_YEARS_AGO }], { preventSelfAssignment: true });

            expect(answer?.value).toBe(true);
            expect(answer?.date).toEqual(TWO_YEARS_AGO);
            expect(sibling?.value).toBe(true);
            expect(sibling?.date).toEqual(TWO_YEARS_AGO);
        });

        test.each([
            { sibling: null },
            { sibling: { value: false, date: TWO_YEARS_AGO } },
        ])('does not assign financial support to a family member with answer $sibling when self assignment is prevented', async ({ sibling: siblingAnswer }) => {
            const [answer, sibling] = await save([{ value: true, date: TWO_YEARS_AGO }, siblingAnswer], { preventSelfAssignment: true });

            expect(answer?.value).toBe(true);
            expect(sibling?.value).toBe(siblingAnswer?.value);
            expect(sibling?.date).toEqual(siblingAnswer?.date);
        });

        // The member can't restore it
        test.each([
            { current: null },
            { current: { value: false, date: TWO_YEARS_AGO } },
        ])('keeps the financial support of a family member when confirming $current and self assignment is prevented', async ({ current }) => {
            const [answer, sibling] = await save([current, { value: true, date: TWO_YEARS_AGO }], { preventSelfAssignment: true });

            expect(answer?.value).toBe(false);
            expect(answer?.date).toEqual(NOW);
            expect(sibling?.value).toBe(true);
            expect(sibling?.date).toEqual(TWO_YEARS_AGO);
        });

        test('removes financial support for the whole family when unticked and self assignment is prevented', async () => {
            const [answer, sibling] = await save([{ value: true, date: TWO_YEARS_AGO }, { value: true, date: TWO_YEARS_AGO }], { preventSelfAssignment: true, clicks: 1 });

            expect(answer?.value).toBe(false);
            expect(sibling?.value).toBe(false);
        });

        test('keeps the stored answer when unticked and ticked again and self assignment is prevented', async () => {
            const [answer] = await save([{ value: true, date: TWO_YEARS_AGO }], { preventSelfAssignment: true, clicks: 2 });

            expect(answer?.value).toBe(true);
            expect(answer?.date).toEqual(TWO_YEARS_AGO);
        });

        test('uses a confirmed answer without financial support for the whole family when self assignment is allowed', async () => {
            const [, sibling] = await save([{ value: false, date: TWO_YEARS_AGO }, { value: true, date: TWO_YEARS_AGO }]);

            expect(sibling?.value).toBe(false);
        });
    });

    // Administrators do not mark the data as reviewed
    describe('saved by an administrator', () => {
        test('keeps an unchanged answer untouched', async () => {
            const [answer, sibling] = await save([{ value: false, date: TWO_YEARS_AGO }, { value: false, date: TWO_YEARS_AGO }], { app: 'dashboard', willMarkReviewed: false });

            expect(answer?.date).toEqual(TWO_YEARS_AGO);
            expect(sibling?.date).toEqual(TWO_YEARS_AGO);
        });

        test('does not save an answer when never answered', async () => {
            const [answer] = await save([null], { app: 'dashboard', willMarkReviewed: false });

            expect(answer).toBeNull();
        });

        test.each([true, false])('uses the changed answer %s for the whole family, also when self assignment is prevented', async (value) => {
            const stored = { value: !value, date: TWO_YEARS_AGO };
            const [answer, sibling] = await save([stored, stored], { app: 'dashboard', willMarkReviewed: false, preventSelfAssignment: true, clicks: 1 });

            expect(answer?.value).toBe(value);
            expect(sibling?.value).toBe(value);
        });
    });
});
