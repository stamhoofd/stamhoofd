import { Document } from '@stamhoofd/models';
import { DocumentStatus } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';

import { initBelcotaxOrganization } from '../../tests/init/initBelcotax.js';
import {
    createBelcotaxDocument,
    createBelcotaxTemplate,
} from '../../tests/init/initBelcotaxTemplate.js';
import { BelcotaxDocumentStateService } from '../services/belcotax/BelcotaxDocumentStateService.js';
import { setBelcotaxExpectedHashes } from './1796148101-belcotax-expected-hashes.js';

// Without the listener of BelcotaxDocumentStateService, like the documents that existed before it
describe('Migration.belcotax-expected-hashes', () => {
    beforeEach(() => {
        TestUtils.setEnvironment('userMode', 'organization');
    });

    const updatedAt = new Date(2026, 10, 1, 12, 0, 0);

    async function createDocument(...args: Parameters<typeof createBelcotaxDocument>) {
        const document = await createBelcotaxDocument(...args);
        await Document.update().set('updatedAt', updatedAt).where('id', document.id).update();
        return document;
    }

    async function reload(document: Document) {
        return (await Document.getByID(document.id))!;
    }

    test('sets the expected hash of the existing documents without touching them', async () => {
        const { organization } = await initBelcotaxOrganization();
        const template = await createBelcotaxTemplate(organization.id);
        const document = await createDocument(template);
        const deleted = await createDocument(template, { 'member.firstName': 'Lena' });
        await Document.update()
            .set('status', DocumentStatus.Deleted)
            .where('id', deleted.id)
            .update();
        expect((await reload(document)).belcotaxExpectedHash).toBeNull();

        await setBelcotaxExpectedHashes();

        const reloaded = await reload(document);
        const expected = BelcotaxDocumentStateService.getExpectedHashes(template, [reloaded]);
        expect(reloaded.belcotaxExpectedHash).toBe(expected.get(document.id));
        expect(reloaded.belcotaxExpectedHash).toMatch(/^[0-9a-f]{64}$/);
        expect(reloaded.isBelcotaxUpToDate).toBe(false);
        expect(reloaded.updatedAt).toEqual(updatedAt);
        expect((await reload(deleted)).belcotaxExpectedHash).toBeNull();

        // Running it again changes nothing
        await setBelcotaxExpectedHashes();
        const again = await reload(document);
        expect(again.belcotaxExpectedHash).toBe(reloaded.belcotaxExpectedHash);
        expect(again.updatedAt).toEqual(updatedAt);
    });

    test('leaves the documents of draft templates and earlier years without hash', async () => {
        const { organization } = await initBelcotaxOrganization();
        const draft = await createBelcotaxTemplate(organization.id, {
            status: DocumentStatus.Draft,
        });
        const draftDocument = await createDocument(draft);
        const earlier = await createBelcotaxTemplate(organization.id);
        earlier.year = 2025;
        await earlier.save();
        const earlierDocument = await createDocument(earlier);

        await setBelcotaxExpectedHashes();

        expect((await reload(draftDocument)).belcotaxExpectedHash).toBeNull();
        expect((await reload(earlierDocument)).belcotaxExpectedHash).toBeNull();
    });
});
