import { reportException } from '@stamhoofd/common-errors';

export function reportNavigationException(boundary: `browser.navigation.${string}`, error: unknown): void {
    void reportException(boundary, error);
}
