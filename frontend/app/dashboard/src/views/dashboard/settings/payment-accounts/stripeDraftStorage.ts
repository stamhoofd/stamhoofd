import type { Decoder } from '@stamhoofd/common-encoding';
import { AutoEncoder, DateDecoder, EnumDecoder, field, ObjectData, VersionBox, VersionBoxDecoder } from '@stamhoofd/common-encoding';
import { Storage } from '@stamhoofd/frontend-storage/Storage';
import { Version } from '@stamhoofd/structures';
import { CompanyLegalForm } from '@stamhoofd/structures/CompanyLegalForm.js';
import { ConnectStripeBody } from '@stamhoofd/structures/endpoints/ConnectStripeBody.js';

/** The draft contains personal data, so don't keep it longer than needed. */
const maximumAge = 14 * 24 * 60 * 60 * 1000;

/**
 * What an administrator already filled in for a new Stripe account. Only kept in the browser, until the account is
 * created: an account that already exists at Stripe is harder to change and asks for attention.
 */
export class SavedStripeDraft extends AutoEncoder {
    @field({ decoder: ConnectStripeBody })
    body: ConnectStripeBody;

    /** Another legal form has other directors. */
    @field({ decoder: new EnumDecoder(CompanyLegalForm), nullable: true })
    legalForm: CompanyLegalForm | null = null;

    @field({ decoder: DateDecoder })
    savedAt = new Date();
}

/** Administrators who share a computer don't see each other's draft. */
function getKey(organizationId: string, userId: string) {
    return `stripe-draft-${organizationId}-${userId}`;
}

export async function loadStripeDraft(organizationId: string, userId: string): Promise<SavedStripeDraft | null> {
    const key = getKey(organizationId, userId);
    const json = await Storage.keyValue.getItem(key);
    if (!json) {
        return null;
    }
    try {
        const saved = new VersionBoxDecoder(SavedStripeDraft as Decoder<SavedStripeDraft>).decode(new ObjectData(JSON.parse(json), { version: Version })).data;
        if (saved.savedAt.getTime() > Date.now() - maximumAge) {
            return saved;
        }
    } catch (e) {
        // For example a category that doesn't exist anymore
        console.error('Failed to read the saved Stripe draft', e);
    }
    await Storage.keyValue.removeItem(key);
    return null;
}

export async function saveStripeDraft(organizationId: string, userId: string, draft: SavedStripeDraft) {
    await Storage.keyValue.setItem(getKey(organizationId, userId), JSON.stringify(new VersionBox(draft).encode({ version: Version })));
}

export async function removeStripeDraft(organizationId: string, userId: string) {
    await Storage.keyValue.removeItem(getKey(organizationId, userId));
}
