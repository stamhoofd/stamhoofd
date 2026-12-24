import type { AppType } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import Checkbox from '#inputs/Checkbox.vue';
import STErrorsDefault from '../../../errors/STErrorsDefault.vue';
import { Validator } from '../../../errors/Validator';
import type { FinancialSupportAnswer } from '../../testing/createFinancialSupportFamily';
import { createFinancialSupportFamily } from '../../testing/createFinancialSupportFamily';
import EditMemberFinancialSupportBox from './EditMemberFinancialSupportBox.vue';

const NOW = new Date('2026-06-15T12:00:00.000Z');
const TWO_YEARS_AGO = new Date('2024-06-15T12:00:00.000Z');

/** Renders the box for the first member of a family, and saves it without changing the answer */
async function save(answers: FinancialSupportAnswer[], options: { app?: AppType; willMarkReviewed?: boolean; preventSelfAssignment?: boolean } = {}) {
    const { platform, members } = createFinancialSupportFamily(answers, { preventSelfAssignment: options.preventSelfAssignment });
    const validator = new Validator();

    render(EditMemberFinancialSupportBox, {
        props: {
            member: members[0],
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
    });
});
