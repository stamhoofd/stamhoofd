import { logger } from '@stamhoofd/node-logging';

export function loadLogger() {
    logger.infectConsole();

    logger.hideTags('silent-seed');

    // Migrations and seeds
    logger.addClassStyle(['migration', 'prefix'], ['yellow']);
    logger.addClassStyle(['migration', 'name'], ['bold']);
    logger.addClassStyle(['migration', 'success', 'tag'], ['green', 'bold']);
    logger.addClassStyle(['migration', 'success', 'text'], ['dim']);

    logger.addClassStyle(['migration', 'failed', 'tag'], ['red', 'bold']);
    logger.addClassStyle(['migration', 'failed', 'text'], ['red', 'bold']);

    // Errors
    logger.addClassStyle(['error'], ['red']);

    // I18n
    logger.addClassStyle(['i18n', 'tag'], ['blue']);
    logger.addClassAfterStyle(['i18n', 'tag'], ['dim']);

    // UniqueUserService
    logger.addClassStyle(['unique-user-service', 'tag'], ['yellow']);
}
