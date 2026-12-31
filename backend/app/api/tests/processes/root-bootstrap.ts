import { Platform } from '@stamhoofd/models';
import { Database } from '@stamhoofd/node-database';
import type { Scenario } from './pair.js';

/** Coordinate root tenant creation and report which persisted tenant each API loaded. */
export function setup({ side, pause }: Scenario) {
    // Only these two children use the empty copy. Leave the managed root in place.
    Platform.table = 'test_root_bootstrap';
    const save = Platform.prototype.save;
    Platform.prototype.save = async function (...args) {
        this.uri = `bootstrap-${side}`;
        await pause('before root insert');
        return save.apply(this, args);
    };

    const load = () => Platform.getForEditing();
    const result = new URL(import.meta.url).searchParams.has('transaction')
        ? Database.beginTransaction(load)
        : load();
    void result.then(
        (root) =>
            pause('root result', { id: root.id, uri: root.uri, saved: root.existsInDatabase }),
        (error) => pause('root result', { error: error.code }),
    );
}
