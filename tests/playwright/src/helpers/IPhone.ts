import { execFile, spawn } from 'node:child_process';
import { copyFile, cp, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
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

/** Runs in the app. Only text is visible for the UI tests of Xcode. */
function countInput() {
    const counters = document.createElement('div');
    // Halfway: iOS can move the top of the page off the screen while the keyboard is open
    counters.style.cssText = 'position: fixed; top: 50%; left: 0; font-size: 1px; color: transparent; pointer-events: none;';

    for (const [name, event] of [['Touches', 'touchstart'], ['Keys', 'keydown']]) {
        let count = 0;
        const counter = document.createElement('div');
        counter.textContent = `${name}: 0`;
        counters.append(counter);
        window.addEventListener(event, () => {
            count++;
            counter.textContent = `${name}: ${count}`;
        }, { capture: true, passive: true });
    }

    // While a sheet is open, iOS only sees what is in that sheet
    setInterval(() => {
        const sheet = '[aria-modal="true"]';
        const parent = document.activeElement?.closest(sheet) ?? [...document.querySelectorAll(sheet)].at(-1) ?? document.body;
        if (parent && counters.parentElement !== parent) {
            parent.append(counters);
        }
    }, 100);
}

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
     * Installs our own app, without the data of an earlier test. It counts the touches and keys that it gets, see `Phone.swift`.
     *
     * @param app The folder of the app that Xcode built for the simulator
     * @param script Runs before the scripts of the app
     */
    async installApp(app: string, script: string) {
        const folder = await mkdtemp(path.join(os.tmpdir(), 'app-'));
        try {
            const copy = path.join(folder, 'App.app');
            await cp(app, copy, { recursive: true, verbatimSymlinks: true });
            const index = path.join(copy, 'public/index.html');
            const html = await readFile(index, 'utf8');
            if (!html.includes('<body')) {
                throw new Error(`${index} has no body`);
            }
            await writeFile(index, html.replace('<body', '<script src="/test-environment.js"></script><body'));
            await writeFile(path.join(copy, 'public/test-environment.js'), `${script}\n(${countInput.toString()})();`);
            await exec('xcrun', ['simctl', 'uninstall', this.device, 'com.stamhoofd.stamhoofd']);
            await exec('xcrun', ['simctl', 'install', this.device, copy]);
        } finally {
            await rm(folder, { recursive: true });
        }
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
            throw new Error(`The test on the iPhone did not end in ${timeoutMinutes} minutes:\n${output.slice(-3000)}`);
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
