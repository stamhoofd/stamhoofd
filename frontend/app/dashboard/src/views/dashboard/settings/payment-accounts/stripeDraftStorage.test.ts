import { Storage } from '@stamhoofd/frontend-storage/Storage';
import { stripeDraftKey } from '@stamhoofd/frontend-storage/storageKeys';
import { CompanyLegalForm } from '@stamhoofd/structures/CompanyLegalForm.js';
import { ConnectStripeBody, StripePerson } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';
import { afterEach, expect, test, vi } from 'vitest';
import { loadStripeDraft, removeExpiredStripeDraft, removeStripeDraft, saveStripeDraft, StripeDraft } from './stripeDraftStorage';

afterEach(async () => {
    vi.useRealTimers();
    await removeStripeDraft();
});

async function save() {
    await saveStripeDraft(StripeDraft.create({
        organizationId: 'organization',
        userId: 'user',
        body: ConnectStripeBody.create({
            companyId: 'company',
            website: 'https://www.example.com',
            persons: [StripePerson.create({ firstName: 'Alex', birthDay: new Date('1990-02-28T12:00:00Z') })],
        }),
        legalForm: CompanyLegalForm.Association,
        isOtherCategory: true,
    }));
}

test('restores everything that was filled in', async () => {
    await save();
    const draft = await loadStripeDraft('organization', 'user');
    expect(draft).toMatchObject({
        body: { companyId: 'company', website: 'https://www.example.com' },
        legalForm: CompanyLegalForm.Association,
        isOtherCategory: true,
    });
    expect(draft!.body.persons[0].birthDay).toEqual(new Date('1990-02-28T12:00:00Z'));
});

test('does not show the draft of another administrator or organization', async () => {
    await save();
    expect(await loadStripeDraft('organization', 'other')).toBeNull();
    expect(await loadStripeDraft('other', 'user')).toBeNull();
    expect(await loadStripeDraft('organization', 'user')).not.toBeNull();
});

test('removes a draft after two weeks', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-01T12:00:00Z') });
    await save();
    vi.setSystemTime(new Date('2026-01-14T12:00:00Z'));
    await removeExpiredStripeDraft();
    expect(await loadStripeDraft('organization', 'user')).not.toBeNull();

    vi.setSystemTime(new Date('2026-01-16T12:00:00Z'));
    // Also when nobody opens the steps again
    await removeExpiredStripeDraft();
    expect(await Storage.keyValue.getItem(stripeDraftKey)).toBeNull();
});

test('removes a draft that can not be read anymore', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await save();
    const json = (await Storage.keyValue.getItem(stripeDraftKey))!;
    const removedLegalForm = json.replace(`"${CompanyLegalForm.Association}"`, '"RemovedLegalForm"');
    expect(removedLegalForm).not.toBe(json);
    await Storage.keyValue.setItem(stripeDraftKey, removedLegalForm);
    expect(await loadStripeDraft('organization', 'user')).toBeNull();
    expect(await Storage.keyValue.getItem(stripeDraftKey)).toBeNull();
});
