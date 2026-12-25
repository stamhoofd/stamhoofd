import { MemberNumberService } from '../../src/services/MemberNumberService.js';
import type { Scenario } from './pair.js';

/** Hold a stale member instance while the other API assigns its number. */
export function setup({ pause, side }: Scenario) {
    if (side === 'a') {
        const assign = MemberNumberService.assignMemberNumber;
        MemberNumberService.assignMemberNumber = async function (...args) {
            await pause('before assignment');
            return assign(...args);
        };
    }
}
