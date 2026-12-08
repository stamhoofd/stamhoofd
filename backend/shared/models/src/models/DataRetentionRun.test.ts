import { v4 as uuidv4 } from 'uuid';

import { DataRetentionRun, DataRetentionRunPhase } from './DataRetentionRun.js';

describe('DataRetentionRun', () => {
    test('getOrCreate returns the same run for a tenant, and a separate run for another tenant', async () => {
        const tenantId = uuidv4();
        const run = await DataRetentionRun.getOrCreate(tenantId);
        run.phase = DataRetentionRunPhase.Members;
        run.cursor = 'abc';
        await run.save();

        const again = await DataRetentionRun.getOrCreate(tenantId);
        expect(again.id).toBe(run.id);
        expect(again.phase).toBe(DataRetentionRunPhase.Members);
        expect(again.cursor).toBe('abc');

        const other = await DataRetentionRun.getOrCreate(uuidv4());
        expect(other.id).not.toBe(run.id);
        expect(other.phase).toBeNull();
    });
});
