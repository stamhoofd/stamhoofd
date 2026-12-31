import type { PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import { PrivateDiscountCode } from '@stamhoofd/structures';
import { expect, test, vi } from 'vitest';
import { saveDiscountCodes } from './saveDiscountCodes';

function setup(failingRequest?: number) {
    const patch: PatchableArrayAutoEncoder<PrivateDiscountCode> = new PatchableArray();
    const discountCodes = Array.from({ length: 450 }, (_, i) => PrivateDiscountCode.create({ code: 'CODE-' + i }));
    for (const discountCode of discountCodes) {
        patch.addPut(discountCode);
    }
    patch.addDelete('deleted');

    const request = vi.fn(async ({ body }: { body: PatchableArrayAutoEncoder<PrivateDiscountCode> }) => {
        if (request.mock.calls.length === failingRequest) {
            throw new Error('No connection');
        }
        return { data: body.getPuts().map(p => p.put) };
    });
    const afterSave = vi.fn();
    const save = () => saveDiscountCodes({ context: { authenticatedServer: { request } } as any, webshopId: 'webshop', patch, owner: {}, afterSave });
    return { save, request, afterSave, discountCodes };
}

test('saves many codes in several requests', async () => {
    const { save, request, afterSave, discountCodes } = setup();
    await save();
    expect(request.mock.calls.map(([{ body }]) => body.changes.length)).toEqual([200, 200, 51]);
    expect(afterSave).toHaveBeenCalledTimes(1);
    expect(afterSave).toHaveBeenCalledWith(discountCodes, [{ id: 'deleted' }]);
});

test('reports the codes that were saved before a request failed', async () => {
    const { save, request, afterSave, discountCodes } = setup(2);
    await expect(save()).rejects.toThrow('No connection');
    expect(request).toHaveBeenCalledTimes(2);
    expect(afterSave).toHaveBeenCalledWith(discountCodes.slice(0, 200), []);
});

test('reports nothing when nothing was saved', async () => {
    const { save, afterSave } = setup(1);
    await expect(save()).rejects.toThrow('No connection');
    expect(afterSave).not.toHaveBeenCalled();
});
