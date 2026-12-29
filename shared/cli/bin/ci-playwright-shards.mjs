#!/usr/bin/env node

// Divides the Playwright test files over the CI shards by how long they took in earlier runs.
// Only uses Node built-ins: the job that stores the durations does not install dependencies.
import { execFileSync } from 'node:child_process';
import { appendFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** Installing the system packages of WebKit takes about 20 seconds, in which 2 workers could run tests. */
const webkitSetupSeconds = 40;

/** Phone tests also run in WebKit, see playwright.config.ts */
const isPhoneTest = (file) => file.includes('.phone.spec.');

/** Need an emulator or simulator, and run in their own jobs. */
const isRealPhoneTest = (file) => /\.(?:android|ios)(?:-app)?\.spec\./.test(file);

async function readTimings(file) {
    try {
        const timings = JSON.parse(await readFile(file, 'utf8'));
        return Object.fromEntries(
            Object.entries(timings).filter(([, seconds]) => Number.isFinite(seconds)),
        );
    } catch (error) {
        console.log(`No usable durations in ${file}: ${error.message}`);
        return {};
    }
}

async function findTests(directory) {
    const tests = [];
    for (const entry of await readdir(directory, { recursive: true })) {
        // The default `testMatch` of Playwright: any other file would never run in CI.
        if (!/\.(?:spec|test)\.[cm]?[jt]sx?$/.test(entry) || isRealPhoneTest(entry)) {
            continue;
        }
        const content = await readFile(path.join(directory, entry), 'utf8');
        tests.push({ file: entry.split(path.sep).join('/'), size: content.length });
    }
    return tests.sort((a, b) => a.file.localeCompare(b.file));
}

/** Files without a known duration are estimated by their size. */
function estimateSeconds(tests, timings) {
    const known = tests.filter(({ file }) => timings[file] !== undefined);
    const sum = (values) => values.reduce((total, value) => total + value, 0);
    const secondsPerCharacter = known.length
        ? sum(known.map(({ file }) => timings[file])) / sum(known.map(({ size }) => size))
        : 1;
    return new Map(
        tests.map(({ file, size }) => [file, timings[file] ?? size * secondsPerCharacter]),
    );
}

/** Assigns the longest files first, each to the shard with the least work. */
function divide(seconds, total) {
    const files = [...seconds.keys()];
    const phoneTests = files.filter(isPhoneTest);
    // Together in one shard, so the other shards do not need WebKit.
    const groups = [phoneTests, ...files.filter((file) => !isPhoneTest(file)).map((file) => [file])]
        .filter((group) => group.length > 0)
        .map((group) => ({
            files: group,
            seconds:
                group.reduce((sum, file) => sum + seconds.get(file), 0) +
                (group === phoneTests ? webkitSetupSeconds : 0),
        }))
        .sort((a, b) => b.seconds - a.seconds);

    const shards = Array.from({ length: total }, () => ({ files: [], seconds: 0 }));
    for (const group of groups) {
        const shard = shards.reduce((least, other) =>
            other.seconds < least.seconds ? other : least,
        );
        shard.files.push(...group.files);
        shard.seconds += group.seconds;
    }
    return shards.map(({ files, seconds }) => ({
        files,
        seconds: Math.round(seconds),
        webkit: files.some(isPhoneTest),
    }));
}

async function plan(testDirectory, timingsFile, total, output) {
    const tests = await findTests(testDirectory);
    const timings = await readTimings(timingsFile);
    const shards = divide(estimateSeconds(tests, timings), Number(total));
    // Playwright runs every test when it gets no files.
    if (shards.length === 0 || shards.some(({ files }) => files.length === 0)) {
        throw new Error(`Cannot divide ${tests.length} test files over ${total} shards`);
    }
    for (const [index, shard] of shards.entries()) {
        console.log(
            `Shard ${index + 1}: ${shard.files.length} files, about ${shard.seconds}s${shard.webkit ? ', WebKit' : ''}`,
        );
    }
    await mkdir(path.dirname(output), { recursive: true });
    await writeFile(output, JSON.stringify(shards, null, 4));
}

/** Sets the step outputs `files` and `webkit` of one shard. */
async function shard(planFile, position) {
    const [index, total] = position.split('/').map(Number);
    const shards = JSON.parse(await readFile(planFile, 'utf8'));
    // Otherwise the tests of some shards would never run.
    if (shards.length !== total) {
        throw new Error(`The plan has ${shards.length} shards, but CI runs ${total}`);
    }
    const { files, webkit } = shards[index - 1];
    // Playwright finds the source files of the compiled tests with their source maps.
    const filters = files.map((file) => `/src/tests/${file}`).join(' ');
    console.log(filters);
    await appendFile(process.env.GITHUB_OUTPUT, `files=${filters}\nwebkit=${webkit}\n`);
}

function readReport(zip) {
    const events = execFileSync('unzip', ['-p', zip, 'report.jsonl'], {
        encoding: 'utf8',
        maxBuffer: 1024 ** 3,
    });
    return events
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line));
}

/** Seconds per test file, from the blob reports of all shards. */
function measure(reports) {
    const seconds = {};
    for (const events of reports) {
        const fileOfTest = new Map();
        const testOfResult = new Map();
        const visit = (suite, file) => {
            for (const entry of suite.entries) {
                if (entry.testId) {
                    fileOfTest.set(entry.testId, file);
                } else {
                    visit(entry, file);
                }
            }
        };
        for (const { method, params } of events) {
            if (method === 'onProject') {
                for (const suite of params.project.suites) {
                    // The reports use the names of the compiled files.
                    visit(suite, suite.title.replace(/\.js$/, '.ts'));
                }
            } else if (method === 'onTestBegin') {
                testOfResult.set(params.result.id, params.testId);
            } else if (method === 'onTestEnd') {
                const file = fileOfTest.get(testOfResult.get(params.result.id));
                seconds[file] = (seconds[file] ?? 0) + params.result.duration / 1000;
            }
        }
    }
    return seconds;
}

/** Averages the durations with the earlier ones, so one slow runner has less influence. */
async function timings(reportDirectory, testDirectory, timingsFile) {
    const zips = (await readdir(reportDirectory)).filter((file) => file.endsWith('.zip'));
    const measured = measure(zips.map((zip) => readReport(path.join(reportDirectory, zip))));
    if (Object.keys(measured).length === 0) {
        throw new Error('The reports contain no tests');
    }
    const previous = await readTimings(timingsFile);
    const averaged = (await findTests(testDirectory)).map(({ file }) => {
        // Files of which every test is skipped, for example with @extra, are not in the reports.
        const seconds = measured[file] ?? 0;
        return [file, Math.round(((seconds + (previous[file] ?? seconds)) / 2) * 10) / 10];
    });
    await mkdir(path.dirname(timingsFile), { recursive: true });
    await writeFile(timingsFile, JSON.stringify(Object.fromEntries(averaged), null, 4));
    console.log(`Stored the durations of ${averaged.length} test files`);
}

const commands = { plan, shard, timings };
const [command, ...args] = process.argv.slice(2);
if (!Object.hasOwn(commands, command)) {
    throw new Error(`Unknown command: ${command}. Use ${Object.keys(commands).join(', ')}`);
}
await commands[command](...args);
