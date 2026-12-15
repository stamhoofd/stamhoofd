import { logs } from '@opentelemetry/api';
import { reportException } from '@stamhoofd/common-errors';

const logger = logs.getLogger('@stamhoofd/browser-navigation');

export function reportNavigationException(boundary: `browser.navigation.${string}`, error: unknown): void {
    void reportException({ error, boundary, logger });
}
