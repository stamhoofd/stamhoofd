import type { AndroidDevice, Locator, Page } from '@playwright/test';
import { _android, expect } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import type { PhoneFailure } from './PhoneFailure.js';

/** Android stops a recording after this time. */
const recordingSeconds = 180;

const startSeconds = 180;

const hardKeyboardSetting = 'secure show_ime_with_hard_keyboard';

const webViewFlagsPath = '/data/local/tmp/webview-command-line';

/** 10.0.2.2 is the computer that runs the emulator. */
const chromiumFlags = ['--ignore-certificate-errors', '--host-resolver-rules="MAP *.stamhoofd 10.0.2.2"'];

/** Playwright waits forever when the browser crashes. */
async function limitTime<T>(promise: Promise<T>, message: string): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${message} in ${startSeconds} seconds`)), startSeconds * 1000);
    });
    return await Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export type ElementLayout = {
    left: number;
    right: number;
    top: number;
    bottom: number;
    /** Something else is drawn over the middle of the element. */
    covered: boolean;
};

type Layout<T> = {
    /** Null when the keyboard is closed. */
    keyboardTop: number | null;
    /** Where the page starts, below the bars of Android and the browser. */
    pageTop: number;
    pageBottom: number;
    /** How far the browser moved the whole page up. */
    pageScroll: number;
    elements: { [K in keyof T]: ElementLayout };
};

/**
 * A browser or our own app in an Android emulator, with the real keyboard. The user is simulated with `adb`, not with the events of
 * Playwright: only a real tap opens the keyboard.
 *
 * Positions are in pixels of the screen. Android tells where the keyboard is: what the browser tells the page about it can
 * be wrong, and that is one of the things to test.
 */
export class AndroidPhone {
    private readonly device: AndroidDevice;
    /** The name of the package of the browser or the app */
    private readonly app: string;
    private openedPage: Page | null = null;
    private pageTop = 0;
    private pixelRatio = 1;
    private hardKeyboard = 'null';
    private lastLayout: Layout<Record<string, unknown>> | null = null;
    private recording: { files: string[]; stop: () => Promise<void> } | null = null;

    private constructor(device: AndroidDevice, app: string) {
        this.device = device;
        this.app = app;
    }

    /**
     * @param app Package name of our own app or a browser based on Chromium that is installed in the emulator.
     */
    static async connect(app: string): Promise<AndroidPhone> {
        const devices = await _android.devices();
        // Not a phone that happens to be connected: this changes settings
        const emulators = devices.filter(device => device.serial().startsWith('emulator-'));
        // The same variable as adb, for when more than one runs
        const device = emulators.find(device => !process.env.ANDROID_SERIAL || device.serial() === process.env.ANDROID_SERIAL);
        if (!device) {
            throw new Error('No Android emulator is running. See the README of the Playwright tests.');
        }
        return new AndroidPhone(device, app);
    }

    get page(): Page {
        if (!this.openedPage) {
            throw new Error('Call openBrowser or openApp first');
        }
        return this.openedPage;
    }

    /** Records the screen and changes the settings that the tests need. Always call `close` afterwards, also when this fails. */
    async start() {
        this.record();
        this.hardKeyboard = (await this.shell(`settings get ${hardKeyboardSetting}`)).trim();
        await this.shell(`settings put ${hardKeyboardSetting} 1`);
        // Android asks to wait or close when the slow emulator does not respond, over everything else
        await this.shell('settings put global hide_error_dialogs 1');
    }

    async openBrowser() {
        // Only the debug app reads the command line flags
        await this.shell(`am set-debug-app --persistent ${this.app}`);
        // Chrome asks for the notifications on top of the first page. Android 17 and later need the local network permission
        // to reach the computer. Older versions ignore a permission they do not know.
        for (const permission of ['POST_NOTIFICATIONS', 'ACCESS_LOCAL_NETWORK']) {
            await this.shell(`pm grant ${this.app} android.permission.${permission}`);
        }
        const context = await limitTime(this.device.launchBrowser({ pkg: this.app, args: chromiumFlags }), `${this.app} did not start`);
        // The browser opens the tabs of an earlier test again
        const tabs = context.pages();
        this.openedPage = await context.newPage();
        for (const tab of tabs) {
            await tab.close();
        }
        await this.ignoreStylus();
    }

    /** The screen of an emulator is also a stylus. Older versions of Chromium then act as if there is a mouse, unlike on a phone. */
    private async ignoreStylus() {
        const session = await this.page.context().newCDPSession(this.page);
        await session.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    }

    /**
     * Installs and opens our own app, without the data of an earlier test.
     *
     * @param apk The debug version of the app
     * @param script Runs before the scripts of the app
     */
    async openApp(apk: string, script: string) {
        await this.shell(`pm uninstall ${this.app}`);
        await this.device.installApk(apk);
        // Playwright does not tell when it fails
        expect(await this.shell(`pm path ${this.app}`), `${apk} is installed`).toContain('package:');
        // Every app reads these flags for its web view, but only in an emulator
        await this.shell(`echo '_ ${chromiumFlags.join(' ')}' > ${webViewFlagsPath}`);
        await this.shell(`am start -W -n ${this.app}/.MainActivity`);
        const webView = await this.device.webView({ pkg: this.app }, { timeout: startSeconds * 1000 });
        this.openedPage = await limitTime(webView.page(), 'The web view did not start');
        await this.page.addInitScript(script);
        await this.ignoreStylus();
        await this.page.reload({ timeout: 60_000 });
        await this.measurePage();
    }

    /** Puts everything back that `start` changed. */
    async close() {
        try {
            await this.shell(`am force-stop ${this.app}`);
            await this.shell('am clear-debug-app');
            await this.shell('settings delete global hide_error_dialogs');
            await this.shell(`rm -f /data/local/tmp/chrome-command-line ${webViewFlagsPath}`);
            await this.shell(this.hardKeyboard === 'null'
                ? `settings delete ${hardKeyboardSetting}`
                : `settings put ${hardKeyboardSetting} ${this.hardKeyboard}`);
            await this.recording?.stop();
            for (const file of this.recording?.files ?? []) {
                await this.shell(`rm -f ${file}`);
            }
        } finally {
            await this.device.close();
        }
    }

    async goto(url: string) {
        await this.page.goto(url, { timeout: 60_000 });
        await this.waitForMessages();
        await this.measurePage();
    }

    /** Chrome warns about the command line flags for a while, with a message over the bottom of the page. */
    private async waitForMessages() {
        const hasMessage = async () => {
            const screen = await this.shell('uiautomator dump /dev/tty');
            expect(screen).toContain('</hierarchy>');
            return screen.includes(':id/snackbar');
        };
        // It can still have to appear. Not every version has it.
        await expect(async () => expect(await hasMessage()).toBe(true)).toPass({ timeout: 10_000 }).catch(() => {});
        await expect(async () => expect(await hasMessage(), 'The message of the browser is gone').toBe(false)).toPass({ timeout: 60_000 });
    }

    /** Finds out where the page is on the screen with a tap that the page does not notice. */
    private async measurePage() {
        const [width, height] = (await this.shell('wm size')).match(/(\d+)x(\d+)/)!.slice(1).map(Number);
        const tap = { x: Math.round(width / 2), y: Math.round(height / 2) };

        const overlay = await this.page.evaluateHandle(() => {
            const element = document.createElement('div');
            element.style.cssText = 'position: fixed; inset: 0; z-index: 2147483647;';
            const result: { element: HTMLElement; y: number | null } = { element, y: null };
            element.addEventListener('click', (event) => {
                event.stopPropagation();
                result.y = event.clientY;
            });
            document.body.append(element);
            return result;
        });
        let y = 0;
        await expect(async () => {
            // In case a tab of an earlier test opened later
            await this.page.bringToFront();
            await this.shell(`input tap ${tap.x} ${tap.y}`);
            await expect.poll(() => overlay.evaluate(({ y }) => y), { message: 'The page got the tap', timeout: 5000 }).not.toBeNull();
            y = (await overlay.evaluate(({ y }) => y))!;
        }).toPass({ timeout: 60_000 });
        await overlay.evaluate(({ element }) => element.remove());
        this.pixelRatio = await this.page.evaluate(() => window.devicePixelRatio);
        this.pageTop = Math.round(tap.y - y * this.pixelRatio);
    }

    /**
     * Taps an element with a finger, as soon as it does not move and nothing lies over it. Not with a (trial) click of
     * Playwright: that moves a mouse, which opens the keyboard again when a field still has the focus.
     */
    async tap(locator: Locator) {
        // The report would show the positions of an earlier step
        this.lastLayout = null;
        await locator.scrollIntoViewIfNeeded();
        await expect(async () => {
            const before = await locator.boundingBox();
            await this.page.waitForTimeout(100);
            expect(await locator.boundingBox()).toEqual(before);
            expect(await this.isCovered(locator), `Something lies over ${locator.toString()}`).toBe(false);
        }).toPass({ timeout: 30_000 });

        const box = (await locator.boundingBox())!;
        const x = Math.round((box.x + box.width / 2) * this.pixelRatio);
        const y = Math.round(this.pageTop + (box.y + box.height / 2) * this.pixelRatio);
        await this.shell(`input tap ${x} ${y}`);
    }

    /** Types in an empty field that was just tapped, and checks what is in it. */
    async type(field: Locator, text: string) {
        await expect(field).toBeFocused();
        await expect.poll(() => this.getKeyboardTop(), 'The keyboard is open').not.toBeNull();
        await this.shell(`input text '${text.replaceAll(' ', '%s')}'`);
        await expect(field).toHaveValue(text);
    }

    /** Removes everything from the field that has the focus. */
    async erase(field: Locator) {
        const { length } = await field.inputValue();
        await this.shell(`input keyevent ${Array.from({ length }, () => 'KEYCODE_DEL').join(' ')}`);
        await expect(field).toHaveValue('');
    }

    /** Closes a sheet at the bottom of the screen with a tap on the page behind it. */
    async closeSheet() {
        const sheet = (await this.page.getByRole('dialog').boundingBox())!;
        await this.shell(`input tap ${Math.round((sheet.x + sheet.width / 2) * this.pixelRatio)} ${Math.round(this.pageTop + sheet.y / 2 * this.pixelRatio)}`);
    }

    /** Closes the keyboard with the back button of Android. */
    async closeKeyboard() {
        // Otherwise the browser would go back to the previous page
        expect(await this.getKeyboardTop(), 'The keyboard is open').not.toBeNull();
        await expect(async () => {
            // A slow emulator sometimes loses the button right after typing
            if (await this.getKeyboardTop() !== null) {
                await this.shell('input keyevent KEYCODE_BACK');
            }
            await expect.poll(() => this.getKeyboardTop(), { message: 'The keyboard closes', timeout: 5000 }).toBeNull();
        }).toPass({ timeout: 30_000 });
    }

    /**
     * Waits until the keyboard and these elements stay at the same place, and are where they should be. The page only
     * follows the keyboard after a while, so a wrong layout is only an error when it stays wrong.
     */
    async expectLayout<T extends Record<string, Locator>>(elements: T, check: (layout: Layout<T>) => void): Promise<Layout<T>> {
        let layout!: Layout<T>;
        await expect(async () => {
            const before = await this.measure(elements);
            await this.page.waitForTimeout(500);
            layout = await this.measure(elements);
            expect(layout, 'Nothing moves').toEqual(before);
            check(layout);
        }).toPass({ timeout: 30_000 });
        return layout;
    }

    private async measure<T extends Record<string, Locator>>(elements: T): Promise<Layout<T>> {
        this.lastLayout = null;
        const layouts = await Promise.all(Object.entries(elements).map(async ([name, locator]) => {
            const box = await locator.boundingBox();
            if (!box) {
                throw new Error(`${locator.toString()} is not visible`);
            }
            return [name, {
                left: Math.round(box.x * this.pixelRatio),
                right: Math.round((box.x + box.width) * this.pixelRatio),
                top: Math.round(this.pageTop + box.y * this.pixelRatio),
                bottom: Math.round(this.pageTop + (box.y + box.height) * this.pixelRatio),
                covered: await this.isCovered(locator),
            }];
        }));
        const layout = {
            keyboardTop: await this.getKeyboardTop(),
            pageTop: this.pageTop,
            pageBottom: Math.round(this.pageTop + await this.page.evaluate(() => window.innerHeight) * this.pixelRatio),
            pageScroll: await this.page.evaluate(() => Math.round(window.scrollY + (window.visualViewport?.offsetTop ?? 0))),
            elements: Object.fromEntries(layouts) as Layout<T>['elements'],
        };
        this.lastLayout = layout;
        return layout;
    }

    private async isCovered(locator: Locator) {
        return await locator.evaluate((element) => {
            const { left, top, width, height } = element.getBoundingClientRect();
            return !element.contains(document.elementFromPoint(left + width / 2, top + height / 2));
        });
    }

    private async getKeyboardTop(): Promise<number | null> {
        const windows = await this.shell('dumpsys window displays');
        const source = windows.match(/type=ime frame=\[\d+,(\d+)\]\[\d+,(\d+)\](?: visibleFrame=\S+)? visible=true/);
        return source && Number(source[2]) > Number(source[1]) ? Number(source[1]) : null;
    }

    private record() {
        const files: string[] = [];
        let stopped = false;
        let finished = false;
        const recording = (async () => {
            while (!stopped) {
                const file = `/sdcard/playwright-${files.length}.mp4`;
                files.push(file);
                const start = Date.now();
                await this.shell(`screenrecord --time-limit ${recordingSeconds} --size 540x1200 --bit-rate 4000000 ${file}`);
                if (Date.now() - start < 2000) {
                    // Recording does not work here
                    break;
                }
            }
        })().catch(console.error).finally(() => {
            finished = true;
        });
        this.recording = {
            files,
            stop: async () => {
                stopped = true;
                // Repeated: the next recording can just be starting
                while (!finished) {
                    await this.shell('pkill -INT screenrecord');
                    await Promise.race([recording, new Promise(resolve => setTimeout(resolve, 500))]);
                }
            },
        };
    }

    /** Saves what was on the screen and where everything was, a video, and the crashes of the browser. */
    async saveDiagnostics(message: string, getPath: (name: string) => string) {
        await writeFile(getPath('failure.png'), await this.device.screenshot());
        const failure: PhoneFailure = {
            message,
            pixelRatio: 1,
            keyboardTop: this.lastLayout?.keyboardTop ?? null,
            elements: Object.entries(this.lastLayout?.elements ?? {}).map(([name, { left, right, top, bottom }]) => ({ name, left, right, top, bottom })),
        };
        await writeFile(getPath('failure.json'), JSON.stringify(failure));
        await writeFile(getPath('crashes.txt'), await this.shell('logcat -d -b crash'));
        await this.recording?.stop();
        for (const [index, file] of (this.recording?.files ?? []).entries()) {
            await writeFile(getPath(`phone-${index + 1}.mp4`), await this.device.shell(`cat ${file}`));
        }
    }

    private async shell(command: string) {
        return (await this.device.shell(command)).toString();
    }
}
