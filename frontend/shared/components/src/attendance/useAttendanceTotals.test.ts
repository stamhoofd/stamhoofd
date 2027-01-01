import { SimpleError } from '@stamhoofd/common-errors';
import { AttendanceTotals } from '@stamhoofd/structures/attendance/Attendance.js';
import { beforeEach, expect, test, vi } from 'vitest';
import { useAttendanceTotals } from './useAttendanceTotals.ts';

const request = vi.hoisted(() => vi.fn());
vi.mock('#hooks/useContext.ts', () => ({ useContext: () => ({ value: { authenticatedServer: { request } } }) }));
vi.mock('#hooks/networking/useRequestOwner.ts', () => ({ useRequestOwner: () => ({}) }));

beforeEach(() => {
    request.mockReset();
});

test.each(['fails', 'succeeds'])('an older load that still %s does not change the new totals', async (outcome) => {
    const { totals, error, load } = useAttendanceTotals(['amira']);
    let finish = () => {};
    request.mockReturnValueOnce(new Promise((resolve, reject) => {
        finish = () => outcome === 'succeeds' ? resolve({ data: [] }) : reject(new SimpleError({ code: 'network_error', message: 'Network error' }));
    })).mockResolvedValueOnce({ data: [AttendanceTotals.create({ id: 'amira' })] });
    const old = load({ name: 'old' });
    await load({ name: 'new' });
    finish();
    await old;
    expect(error.value).toBeNull();
    expect([...totals.value!.keys()]).toEqual(['amira']);
});
