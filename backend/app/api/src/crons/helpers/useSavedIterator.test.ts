import { Organization, OrganizationFactory } from '@stamhoofd/models';
import { useSavedIterator } from './useSavedIterator.js';

it('completes an empty scan and resumes a full page until the final empty query', async () => {
    const organization = await new OrganizationFactory({}).create();
    let id = '00000000-0000-0000-0000-000000000000';
    const scan = useSavedIterator(() => Organization.select().where('id', id), { limit: 1 });
    const tick = async (): Promise<string[]> => {
        const ids: string[] = [];
        for await (const row of scan.iterate()) ids.push(row.id);
        return ids;
    };

    expect(await tick()).toEqual([]);
    const firstCompletion = scan.lastFullRun;
    expect(firstCompletion.getTime()).toBeGreaterThan(0);

    id = organization.id;
    expect(await tick()).toEqual([id]);
    expect(scan.lastFullRun).toBe(firstCompletion);
    expect(await tick()).toEqual([]);
    expect(scan.lastFullRun).not.toBe(firstCompletion);
    expect(await tick()).toEqual([id]);
});
