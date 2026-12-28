import { execFile, spawn } from 'node:child_process';
import { copyFile, mkdtemp, readdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { PhoneFailure } from './PhoneFailure.js';

const exec = promisify(execFile);

/** From the compiled file in dist/src/helpers */
const project = fileURLToPath(new URL('../../../ios/SafariTests.xcodeproj', import.meta.url));

/** Building and starting take a few minutes on the runners in CI. */
const timeoutMinutes = 18;

/**
 * An iPhone in the iOS simulator. Playwright cannot control Safari on iOS, and only a tap from Xcode opens the real keyboard.
 * The steps are therefore in UI tests of the Xcode project in `ios`, which save the screen of a failure in the folder of
 * the Playwright test.
 */
export class IPhone {
    /** The identifier of the simulator */
    private readonly device: string;
    private readonly folder: string;

    constructor(device: string, folder: string) {
        this.device = device;
        this.folder = folder;
    }

    /** Has the video and steps of the test. Open it with Xcode. */
    private get resultPath() {
        return path.join(this.folder, 'safari.xcresult');
    }

    /**
     * @param test `<class>/<method>` in `ios/SafariTests`
     * @param env Environment variables for the test
     */
    async runTest(test: string, env: Record<string, string>) {
        const variables = { ...env, OUTPUT_FOLDER: this.folder };
        const child = spawn('xcodebuild', [
            'test',
            '-project', project,
            '-scheme', 'SafariTests',
            '-destination', `id=${this.device}`,
            '-only-testing', `SafariTests/${test}`,
            '-resultBundlePath', this.resultPath,
        ], {
            // Xcode gives these to the test, without the prefix
            env: { ...process.env, ...Object.fromEntries(Object.entries(variables).map(([name, value]) => [`TEST_RUNNER_${name}`, value])) },
            stdio: ['ignore', 'pipe', 'pipe'],
        });

        let output = '';
        for (const stream of [child.stdout, child.stderr]) {
            stream.setEncoding('utf8').on('data', (data: string) => {
                output += data;
            });
        }
        // Xcode still saves the video after an interrupt. It sometimes waits forever for a simulator.
        let timedOut = false;
        const interrupt = setTimeout(() => {
            timedOut = true;
            child.kill('SIGINT');
        }, timeoutMinutes * 60_000);
        const kill = setTimeout(() => child.kill('SIGKILL'), (timeoutMinutes + 1) * 60_000);

        const code = await new Promise<number | null>((resolve, reject) => {
            child.once('error', reject);
            child.once('close', resolve);
        }).finally(() => {
            clearTimeout(interrupt);
            clearTimeout(kill);
        });
        await writeFile(path.join(this.folder, 'xcodebuild.log'), output);
        if (timedOut) {
            throw new Error(`The test in Safari did not end in ${timeoutMinutes} minutes:\n${output.slice(-3000)}`);
        }
        if (code !== 0) {
            // <file>:<line>: error: -[<test>] : <message>
            const errors = output.split('\n').filter(line => /error:/.test(line)).map(line => line.replace(/^.*\/ios\//, '').replace(/-\[.*?\] : (?:failed - )?/, ''));
            throw new Error(errors.length ? errors.join('\n') : output.slice(-3000));
        }
    }

    /** Adds the video. The UI test already saved the screenshot, unless it did not start or did not fail itself. */
    async saveDiagnostics(message: string) {
        const files = await readdir(this.folder);
        if (!files.includes('failure.png')) {
            await exec('xcrun', ['simctl', 'io', this.device, 'screenshot', path.join(this.folder, 'failure.png')]);
            const failure: PhoneFailure = { message, pixelRatio: 1, keyboardTop: null, elements: [] };
            await writeFile(path.join(this.folder, 'failure.json'), JSON.stringify(failure));
        }
        if (files.includes('safari.xcresult')) {
            const folder = await mkdtemp(path.join(os.tmpdir(), 'safari-'));
            await exec('xcrun', ['xcresulttool', 'export', 'attachments', '--path', this.resultPath, '--output-path', folder]);
            const videos = (await readdir(folder)).filter(file => file.endsWith('.mp4'));
            for (const [index, video] of videos.entries()) {
                await copyFile(path.join(folder, video), path.join(this.folder, `phone-${index + 1}.mp4`));
            }
        }
    }
}
