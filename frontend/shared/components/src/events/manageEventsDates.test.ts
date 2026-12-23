import { afterEach, describe, expect, test, vi } from 'vitest';
import { getNewEventDates, getUpcomingEventsFilter } from './manageEventsDates';

describe('manageEventsDates', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    describe('getUpcomingEventsFilter', () => {
        test('keeps activities that end today or later, also when they already started', () => {
            // 00:30 in Brussels on 15 June, still 14 June in UTC
            const now = new Date('2026-06-14T22:30:00.000Z');

            expect(getUpcomingEventsFilter(now)).toEqual({
                endDate: {
                    $gte: new Date('2026-06-14T22:00:00.000Z'),
                },
                startDate: {
                    $gte: new Date('2025-06-14T22:00:00.000Z'),
                },
            });
        });

        test('uses the Brussels day just before midnight', () => {
            // 23:30 in Brussels on 14 June
            const now = new Date('2026-06-14T21:30:00.000Z');

            expect(getUpcomingEventsFilter(now)).toEqual({
                endDate: {
                    $gte: new Date('2026-06-13T22:00:00.000Z'),
                },
                startDate: {
                    $gte: new Date('2025-06-13T22:00:00.000Z'),
                },
            });
        });
    });

    describe('getNewEventDates', () => {
        test('keeps the day of a suggestion', () => {
            vi.useFakeTimers({ now: new Date('2026-06-10T08:00:00.000Z') });

            // Sunday 21 June, 00:30 in Brussels
            const suggestion = new Date('2026-06-20T22:30:00.000Z');

            expect(getNewEventDates(suggestion)).toEqual({
                startDate: new Date('2026-06-21T10:00:00.000Z'),
                endDate: new Date('2026-06-21T12:00:00.000Z'),
            });
        });

        test('defaults to tomorrow', () => {
            // 00:30 in Brussels on 15 June
            vi.useFakeTimers({ now: new Date('2026-06-14T22:30:00.000Z') });

            expect(getNewEventDates()).toEqual({
                startDate: new Date('2026-06-16T10:00:00.000Z'),
                endDate: new Date('2026-06-16T12:00:00.000Z'),
            });
        });
    });
});
