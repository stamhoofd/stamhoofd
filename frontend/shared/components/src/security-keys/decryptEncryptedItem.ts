import { SimpleError } from '@stamhoofd/common-errors';
import type { Bytes, UnlockedPrivateKey } from '@stamhoofd/encryption';
import { decodeBase64Url, decryptItem, EncryptionError } from '@stamhoofd/encryption';
import type { EncryptedItem, EncryptedItemKeys } from '@stamhoofd/structures';

/**
 * Decrypt an item that a feature endpoint returned, with the private key that was unlocked by a
 * touch (see `useSecurityKeyUnlock`).
 *
 * Pass an `EncryptedItem`, or its `EncryptedItemKeys` together with the ciphertext bytes when the
 * feature serves the ciphertext in another way (for example a file).
 *
 * @throws security_key_cannot_open_item when the item has no wrap for the unlocked key: another key
 * may still open it
 * @throws encrypted_item_unreadable when the item does not open
 */
export async function decryptEncryptedItem(input: { item: EncryptedItem; privateKey: UnlockedPrivateKey } | { item: EncryptedItemKeys; ciphertext: Bytes; privateKey: UnlockedPrivateKey }): Promise<Uint8Array<ArrayBuffer>> {
    const { item, privateKey } = input;
    const wrappedKey = item.wrappedKeys.find(wrap => wrap.keyId === privateKey.keyId);
    if (!wrappedKey) {
        throw new SimpleError({
            code: 'security_key_cannot_open_item',
            message: 'The item has no wrapped key for the unlocked security key',
            human: $t('Deze gegevens kunnen niet geopend worden met de beveiligingssleutel die je gebruikte. Probeer een andere beveiligingssleutel.'),
        });
    }

    try {
        return await decryptItem({
            ciphertext: 'ciphertext' in input ? input.ciphertext : decodeBase64Url((input.item as EncryptedItem).ciphertext, 'ciphertext'),
            organizationId: item.organizationId,
            dataId: item.dataId,
            wrappedKey,
            privateKey,
        });
    } catch (error) {
        if (error instanceof EncryptionError) {
            throw new SimpleError({
                code: 'encrypted_item_unreadable',
                message: `The item could not be decrypted (${error.code})`,
                human: error.code === 'unsupported_algorithm'
                    ? $t('Deze versie van de app kan deze gegevens niet openen. Herlaad de pagina en probeer opnieuw.')
                    : $t('Deze versleutelde gegevens konden niet geopend worden. Ze zijn beschadigd of gewijzigd.'),
            });
        }
        throw error;
    }
}
