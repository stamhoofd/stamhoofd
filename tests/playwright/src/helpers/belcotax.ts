import { belcotaxWorkerEmail } from '@stamhoofd/cli';
import { WorkerData } from './worker/WorkerData.js';

/**
 * The copy of a representative in the Belcotax realm that belongs to this worker (see `belcotaxWorkerEmail`)
 */
export function fodLoginEmail(email: string) {
    if (WorkerData.id === undefined) {
        throw new Error('WorkerData.id is not set');
    }
    return belcotaxWorkerEmail(email, WorkerData.id);
}
