import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const script = fileURLToPath(new URL('../../bin/ci-playwright-shards.mjs', import.meta.url));

type Shard = { files: string[]; seconds: number; webkit: boolean };

describe('Playwright CI shards', () => {
    let directory: string;

    beforeEach(async () => {
        directory = await mkdtemp(path.join(os.tmpdir(), 'ci-playwright-shards-test-'));
        await mkdir(path.join(directory, 'tests/nested'), { recursive: true });
    });

    afterEach(async () => {
        await rm(directory, { recursive: true, force: true });
    });

    it('divides the files evenly by their duration, and runs every file once', async () => {
        const timings = {
            'a.spec.ts': 100,
            'b.spec.ts': 60,
            'nested/c.spec.ts': 50,
            'd.spec.ts': 5,
        };
        await writeTests(Object.keys(timings));
        await writeTimings(timings);

        const shards = await plan(2);

        expect(shards.map(({ seconds }) => seconds)).toEqual([105, 110]);
        expect(shards.flatMap(({ files }) => files).sort()).toEqual(Object.keys(timings).sort());
    });

    it('keeps the phone tests in one shard, which is the only one with WebKit', async () => {
        await writeTests(['a.phone.spec.ts', 'b.phone.spec.ts', 'c.spec.ts', 'd.spec.ts']);
        await writeTimings({
            'a.phone.spec.ts': 30,
            'b.phone.spec.ts': 30,
            'c.spec.ts': 90,
            'd.spec.ts': 80,
        });

        const shards = await plan(3);

        expect(shards.filter(({ webkit }) => webkit).map(({ files }) => files)).toEqual([
            ['a.phone.spec.ts', 'b.phone.spec.ts'],
        ]);
    });

    it('estimates files without a duration by their size', async () => {
        await writeTests(['known.spec.ts'], 'x'.repeat(100));
        await writeTests(['new.spec.ts'], 'x'.repeat(300));
        await writeTimings({ 'known.spec.ts': 10, 'deleted.spec.ts': 500 });

        expect((await plan(2)).map(({ seconds }) => seconds)).toEqual([30, 10]);
    });

    it.each([undefined, 'not json'])('works with unusable durations: %s', async (content) => {
        await writeTests(['a.spec.ts', 'b.spec.ts']);
        if (content) {
            await writeFile(path.join(directory, 'timings.json'), content);
        }

        expect((await plan(2)).map(({ files }) => files.length)).toEqual([1, 1]);
    });

    it('only divides the files with the given tag', async () => {
        await writeTests(['a.spec.ts', 'b.spec.ts']);
        await writeTests(['slow.spec.ts', 'slower.spec.ts'], `test('x @extra')`);

        const files = (await plan(2, '@extra')).flatMap((shard) => shard.files);

        expect(files.sort()).toEqual(['slow.spec.ts', 'slower.spec.ts']);
    });

    it('does not use the durations for tagged tests, because they skip those tests', async () => {
        await writeTests(['slow.spec.ts'], `@extra${'x'.repeat(294)}`);
        await writeTests(['slower.spec.ts'], `@extra${'x'.repeat(594)}`);
        await writeTimings({ 'slow.spec.ts': 0, 'slower.spec.ts': 0 });

        expect((await plan(2, '@extra')).map(({ seconds }) => seconds)).toEqual([600, 300]);
    });

    it('includes every file that Playwright sees as a test', async () => {
        const files = ['a.spec.ts', 'b.test.ts', 'nested/c.test.tsx'];
        await writeTests([...files, 'helper.ts']);

        expect((await plan(1)).flatMap((shard) => shard.files).sort()).toEqual(files);
    });

    it('fails when a shard would get no files, because Playwright then runs every test', async () => {
        await writeTests(['a.spec.ts']);

        await expect(plan(2)).rejects.toThrow('Cannot divide 1 test files over 2 shards');
    });

    it('outputs the files of a shard, and rejects another number of shards', async () => {
        await writeTests(['a.phone.spec.ts', 'nested/b.spec.ts']);
        await writeTimings({ 'a.phone.spec.ts': 50, 'nested/b.spec.ts': 10 });
        await plan(2);

        run('shard', path.join(directory, 'plan.json'), '2/2');

        expect(await readFile(path.join(directory, 'output'), 'utf8')).toBe(
            'files=/src/tests/nested/b.spec.ts\nwebkit=false\n',
        );
        expect(() => run('shard', path.join(directory, 'plan.json'), '1/3')).toThrow(
            'The plan has 2 shards, but CI runs 3',
        );
    });

    it('averages the measured durations with the earlier ones', async () => {
        await writeTests(['a.spec.ts', 'nested/b.spec.ts', 'extra.spec.ts']);
        await writeTimings({ 'a.spec.ts': 20, 'deleted.spec.ts': 5 });
        await writeReport('report-1', 'a.spec.js', [4000, 6000]);
        await writeReport('report-2', 'nested/b.spec.js', [3000]);

        run(
            'timings',
            directory,
            path.join(directory, 'tests'),
            path.join(directory, 'timings.json'),
        );

        expect(JSON.parse(await readFile(path.join(directory, 'timings.json'), 'utf8'))).toEqual({
            'a.spec.ts': 15,
            'extra.spec.ts': 0,
            'nested/b.spec.ts': 3,
        });
    });

    /** A blob report with one test that ran once for every duration (in ms). */
    async function writeReport(name: string, file: string, durations: number[]) {
        const suites = [{ title: file, entries: [{ title: 'group', entries: [{ testId: 't' }] }] }];
        const events = [
            { method: 'onProject', params: { project: { suites } } },
            ...durations.flatMap((duration, id) => [
                { method: 'onTestBegin', params: { testId: 't', result: { id } } },
                { method: 'onTestEnd', params: { result: { id, duration } } },
            ]),
        ];
        const report = path.join(directory, 'report.jsonl');
        await writeFile(report, events.map((event) => JSON.stringify(event)).join('\n'));
        execFileSync('zip', ['-j', '-q', path.join(directory, `${name}.zip`), report]);
    }

    async function writeTests(files: string[], content = 'test') {
        for (const file of files) {
            await writeFile(path.join(directory, 'tests', file), content);
        }
    }

    async function writeTimings(timings: Record<string, number>) {
        await writeFile(path.join(directory, 'timings.json'), JSON.stringify(timings));
    }

    async function plan(total: number, tag = ''): Promise<Shard[]> {
        const output = path.join(directory, 'plan.json');
        run(
            'plan',
            path.join(directory, 'tests'),
            path.join(directory, 'timings.json'),
            String(total),
            output,
            tag,
        );
        return JSON.parse(await readFile(output, 'utf8'));
    }

    function run(...args: string[]) {
        execFileSync(process.execPath, [script, ...args], {
            env: { ...process.env, GITHUB_OUTPUT: path.join(directory, 'output') },
            stdio: 'pipe',
        });
    }
});
