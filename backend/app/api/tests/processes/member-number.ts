import { Member, SequenceCounter } from '@stamhoofd/models';
import type { Scenario } from './pair.js';

/** Hold A's series lock until B starts allocating from the same series. */
export function setup({ pause, side }: Scenario) {
    if (side === 'b') {
        const next = SequenceCounter.next.bind(SequenceCounter);
        SequenceCounter.next = async (...args) => {
            SequenceCounter.next = next;
            const result = next(...args);
            void pause('allocating');
            return result;
        };
    } else {
        const save = Member.prototype.save;
        let paused = false;
        Member.prototype.save = async function (...args) {
            if (!paused && this.details.memberNumber) {
                paused = true;
                await pause('number selected', this.details.memberNumber);
            }
            return save.apply(this, args);
        };
    }
}
