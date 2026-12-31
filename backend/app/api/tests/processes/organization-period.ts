import { Organization, OrganizationRegistrationPeriod } from '@stamhoofd/models';
import { Database } from '@stamhoofd/node-database';
import type { Scenario } from './pair.js';

/** Pause the first writer before insertion so its peer can create the same period. */
export function setup({ pause, side }: Scenario) {
    if (side === 'a') {
        if (new URL(import.meta.url).searchParams.has('transaction')) {
            const getPeriod = Organization.prototype.getPeriod;
            Organization.prototype.getPeriod = function () {
                return Database.beginTransaction(() => getPeriod.call(this));
            };
        }
        const save = OrganizationRegistrationPeriod.prototype.save;
        OrganizationRegistrationPeriod.prototype.save = async function (...args) {
            await pause('before organization period insert');
            return save.apply(this, args);
        };
    }
}
