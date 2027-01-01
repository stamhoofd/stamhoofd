import '@stamhoofd/types/global';
import type { ReservationsEnvironment } from '@stamhoofd/types/Environment';

export {};

/**
 * Stamhoofd uses a global variable to store some configurations, see the other backend applications.
 */
declare global {
    const STAMHOOFD: ReservationsEnvironment;
}
