import fs from 'fs';
import path from 'path';
import { describe, expect, test } from 'vitest';
import { getMovedComponentSource } from './movedComponentPlugin.ts';

const componentsSrc = path.resolve(import.meta.dirname, '../components/src');

describe('getMovedComponentSource', () => {
    test('detects the re-export files of components that moved to @stamhoofd/ui', () => {
        const code = fs.readFileSync(path.join(componentsSrc, 'layout/STList.vue'), 'utf8');
        expect(getMovedComponentSource(code)).toBe('@stamhoofd/ui/layout/STList.vue');
    });

    test('ignores components with their own implementation', () => {
        const code = fs.readFileSync(path.join(componentsSrc, 'containers/TabBarController.vue'), 'utf8');
        expect(getMovedComponentSource(code)).toBeNull();
    });
});
