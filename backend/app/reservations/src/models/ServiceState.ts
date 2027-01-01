import { column } from '@stamhoofd/node-database';
import { QueryableModel } from '@stamhoofd/node-sql';

/** One row, shared by all processes. */
export class ServiceState extends QueryableModel {
    static table = 'reservation_service_state';

    @column({ primary: true, type: 'integer' })
    id: number;

    /** Last round of the release job */
    @column({ type: 'datetime' })
    heartbeatAt: Date;
}
