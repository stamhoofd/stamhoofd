import { GetUserEndpoint } from '../../src/endpoints/auth/GetUserEndpoint.js';
import type { Scenario } from './pair.js';

export function setup({ pause, side }: Scenario) {
    const original = GetUserEndpoint.prototype.handle;
    let count = 0;
    GetUserEndpoint.prototype.handle = async function (...args) {
        if (side === 'a') {
            await pause('before authentication', ++count);
        }
        return original.apply(this, args);
    };
}
