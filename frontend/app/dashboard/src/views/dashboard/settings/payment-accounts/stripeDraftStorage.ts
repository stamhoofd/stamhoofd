import type { Decoder } from '@stamhoofd/common-encoding';
import { AutoEncoder, BooleanDecoder, DateDecoder, EnumDecoder, field, ObjectData, StringDecoder, VersionBox, VersionBoxDecoder } from '@stamhoofd/common-encoding';
import { Storage } from '@stamhoofd/frontend-storage/Storage';
import { stripeDraftKey } from '@stamhoofd/frontend-storage/storageKeys';
import { Version } from '@stamhoofd/structures';
import { CompanyLegalForm } from '@stamhoofd/structures/CompanyLegalForm.js';
import { ConnectStripeBody } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';

/** The draft contains personal data, so don't keep it longer than needed. */
const maximumAge = 14 * 24 * 60 * 60 * 1000;

/**
 * What an administrator already filled in for a new Stripe account. Only kept in the browser, until the account is
 * created: an account that already exists at Stripe is harder to change and asks for attention. It is removed when
 * signing out, but not when the session expired: the same administrator can continue after signing in again.
 */
export class StripeDraft extends AutoEncoder {
    @field({ decoder: StringDecoder })
    organizationId: string;

    /** Administrators who share a computer don't see each other's draft. */
    @field({ decoder: StringDecoder })
    userId: string;

    @field({ decoder: ConnectStripeBody })
    body: ConnectStripeBody;

    /** Another legal form has other directors. */
    @field({ decoder: new EnumDecoder(CompanyLegalForm), nullable: true })
    legalForm: CompanyLegalForm | null = null;

    /** The administrator chose that no category fits. Otherwise a missing category still has to be chosen. */
    @field({ decoder: BooleanDecoder })
    isOtherCategory = false;

    @field({ decoder: DateDecoder })
    savedAt = new Date();
}

/** Also removes the draft when it is too old or can't be read anymore. */
async function readStripeDraft(): Promise<StripeDraft | null> {
    const json = await Storage.keyValue.getItem(stripeDraftKey);
    if (!json) {
        return null;
    }
    try {
        const draft = new VersionBoxDecoder(StripeDraft as Decoder<StripeDraft>).decode(new ObjectData(JSON.parse(json), { version: Version })).data;
        if (draft.savedAt.getTime() > Date.now() - maximumAge) {
            return draft;
        }
    } catch (e) {
        // For example a category that doesn't exist anymore
        console.error('Failed to read the saved Stripe draft', e);
    }
    await removeStripeDraft();
    return null;
}

/** Only the last draft is kept, so it is also removed when somebody else starts. */
export async function loadStripeDraft(organizationId: string, userId: string): Promise<StripeDraft | null> {
    const draft = await readStripeDraft();
    return draft?.organizationId === organizationId && draft.userId === userId ? draft : null;
}

/** Runs when the dashboard opens, for somebody who doesn't open the steps again. */
export async function removeExpiredStripeDraft() {
    await readStripeDraft();
}

export async function saveStripeDraft(draft: StripeDraft) {
    const saved = StripeDraft.create({ ...draft, savedAt: new Date() });
    await Storage.keyValue.setItem(stripeDraftKey, JSON.stringify(new VersionBox(saved).encode({ version: Version })));
}

export async function removeStripeDraft() {
    await Storage.keyValue.removeItem(stripeDraftKey);
}
