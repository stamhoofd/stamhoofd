import { addMissingKeys } from './add-missing-keys.js';
import { compressUuids } from './compress-uuids.js';
import { replaceKeysWithUuid } from './replace-keys-with-uuid.js';
import type { ProgressCallback } from '../shared/progress.js';

export async function replaceKeys(onProgress?: ProgressCallback, onSourceWrite?: (file: string) => void) {
    await replaceKeysWithUuid(onProgress, onSourceWrite);
    const added = await addMissingKeys(onProgress, onSourceWrite);
    await compressUuids(onProgress, onSourceWrite);
    return added;
}
