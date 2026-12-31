import { CenteredMessage } from '#overlays/CenteredMessage.ts';
import { Event } from '@stamhoofd/structures';
import { afterEach, expect, test, vi } from 'vitest';
import { confirmTakeAttendance } from './confirmTakeAttendance.ts';

afterEach(() => {
    vi.restoreAllMocks();
});

const hour = 60 * 60 * 1000;

test.each([
    ['long before the event', 24, false, true],
    ['just before the event', 1, false, false],
    ['when attendance is already recorded', 24, true, false],
])('%s', async (_, startsIn, isTaken, isAsked) => {
    const confirm = vi.spyOn(CenteredMessage, 'confirm').mockResolvedValue(false);
    const event = Event.create({ typeId: '', startDate: new Date(Date.now() + startsIn * hour), endDate: new Date(Date.now() + 48 * hour) });
    expect(await confirmTakeAttendance({ event, isTaken })).toBe(!isAsked);
    expect(confirm).toHaveBeenCalledTimes(isAsked ? 1 : 0);
});
