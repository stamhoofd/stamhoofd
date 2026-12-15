import { subscribeToExceptions } from '@stamhoofd/common-errors';
import { expect, it, vi } from 'vitest';
import { Column } from './Column.js';

it('reports unreadable JSON without including stored values and keeps the fallback', ({
    onTestFinished,
}) => {
    const report = vi.fn();
    onTestFinished(subscribeToExceptions(report));
    const column = new Column('json', 'settings');
    expect(column.from('private-value')).toEqual({});
    expect(report).toHaveBeenCalledExactlyOnceWith(
        'backend.database.json',
        expect.objectContaining({ message: 'Unreadable JSON column' }),
    );
});
