<template>
    <div ref="rootRef" class="st-view full-width scanner-view" data-testid="ticket-scanner-view">
        <STNavigationBar :show-title="false" :title="$t(`%Vu`)" />

        <div class="video-container" :class="{ native: disableWebVideo }">
            <video v-if="!disableWebVideo" ref="videoRef" />
            <div v-if="!disableWebVideo" class="scan-overlay" />

            <div class="video-footer">
                <div class="button-bar">
                    <button v-if="hasFlash" class="round-button" :class="{ selected: isFlashOn }" type="button" @click="toggleFlash">
                        <span class="icon flashlight" />
                    </button>
                    <button v-if="cameras.length > 1" class="round-button" type="button" @click="switchCamera">
                        <span class="icon reverse" />
                    </button>
                    <button v-if="isDevelopment" class="round-button" type="button" :title="$t('%Ztq')" @click="deleteDatabaseAndReload">
                        <span class="icon trash" />
                    </button>
                </div>

                <div class="status-bar">
                    <p v-if="isFetchingFromServer" data-testid="ticket-scanner-checking-ticket">
                        <Spinner class="inline" /> {{ $t('%Zxv') }}
                    </p>
                    <p v-else-if="isCatchingUp" data-testid="ticket-scanner-catching-up">
                        <TicketSyncProgressRing class="inline" :progress-percentage="progressPercentage" /> {{ $t('%Zti') }}<br><span class="style-description-small">{{ $t('%Ztj') }}</span>
                    </p>
                    <p v-else-if="isLoading">
                        <Spinner class="inline" /> {{ $t('%Vp') }}
                    </p>
                    <p v-else-if="hadNetworkError && hasNeverSynced">
                        {{ $t('%Ztp') }}<br><button class="button text" type="button" @click="updateTickets">
                            {{ $t('%1EU') }}
                        </button>
                    </p>
                    <p v-else-if="hadNetworkError">
                        {{ $t('%Vq') }}<br><span class="style-description-small">{{ $t('%Vr') }} {{ lastUpdatedText }}</span><br><button class="button text" type="button" @click="updateTickets">
                            {{ $t('%1EU') }}
                        </button>
                    </p>
                    <p v-else>
                        <template v-if="disableWebVideo">
                            {{ $t('%Vs') }}
                        </template><template v-else>
                            {{ $t('%Vt') }}
                        </template><br><span class="style-description-small">{{ $t('%Vr') }} {{ lastUpdatedText }}</span>
                    </p>
                </div>
            </div>
        </div>
    </div>
</template>

<script lang="ts" setup>
import { reportCaughtException } from '@stamhoofd/components/errors/reportCaughtException';
import { Request } from '@stamhoofd/common-networking';
import { isSyncCancelled } from '../repositories/syncProgress';
import { useDismiss, useShow } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '@stamhoofd/components/containers/AsyncComponent.ts';
import STNavigationBar from '@stamhoofd/components/navigation/STNavigationBar.vue';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import Spinner from '@stamhoofd/components/Spinner.vue';
import type { PluginListenerHandle } from '@stamhoofd/frontend-platform/AppManager';
import { AppManager } from '@stamhoofd/frontend-platform/AppManager';
import type { Order, PrivateOrder, Product, TicketPrivate } from '@stamhoofd/structures';
import { OrderStatus } from '@stamhoofd/structures';
import { sleep } from '@stamhoofd/utility';
// QR-scanner worker
import QrScanner from 'qr-scanner';

import { computed, onActivated, onBeforeUnmount, onDeactivated, ref } from 'vue';
import type { WebshopManager } from '../WebshopManager';
import { createTicketPresenter } from './createTicketPresenter';
import { getTicketOrder } from './getTicketOrder';
import TicketSyncProgressRing from './TicketSyncProgressRing.vue';
import { useTicketSync } from './useTicketSync';

// if you have another AudioContext class use that one, as some browsers have a limit
// var audioCtx = new (window.AudioContext || (window as any).webkitAudioContext || (window as any).audioContext)();

// All arguments are optional:

// duration of the tone in milliseconds. Default is 500
// frequency of the tone in hertz. default is 440
// volume of the tone. Default is 1, off is 0.
// type of tone. Possible values are sine, square, sawtooth, triangle, and custom. Default is sine.
// callback to use on end of tone
// function beep(duration: number, frequency: number, volume: number, type: 'sine' | 'square' | 'sawtooth' | 'triangle' | 'custom', callback: ((this: AudioScheduledSourceNode, ev: Event) => any) | null) {
//     var oscillator = audioCtx.createOscillator();
//     var gainNode = audioCtx.createGain();

//     oscillator.connect(gainNode);
//     gainNode.connect(audioCtx.destination);

//     if (volume) { gainNode.gain.value = volume; }
//     if (frequency) { oscillator.frequency.value = frequency; }
//     if (type) { oscillator.type = type; }
//     if (callback) { oscillator.onended = callback; }

//     oscillator.start(audioCtx.currentTime);
//     oscillator.frequency.exponentialRampToValueAtTime(
//         frequency * 1.5, audioCtx.currentTime + ((duration || 500) / 1000),
//     );
//     gainNode.gain.exponentialRampToValueAtTime(
//         0.00001, audioCtx.currentTime + ((duration || 500) / 1000),
//     );
//     oscillator.stop(audioCtx.currentTime + ((duration || 500) / 1000));
// }

const props = defineProps<{
    webshopManager: WebshopManager;
    disabledProducts: Product[];
}>();

const dismiss = useDismiss();
const show = useShow();

const videoRef = ref<HTMLVideoElement | null>(null);
const rootRef = ref<HTMLElement | null>(null);

const checkingTicket = ref(false);
const isFetchingFromServer = ref(false);
// Disable scanning before this dat
const cooldown = ref<Date | null>(null);
const cooldownResult = ref<string | null>(null);
const cameras = ref<MediaDeviceInfo[]>([]);
const cameraIndex = ref(0);
const hasFlash = ref(false);
const isFlashOn = ref(false);
const stream = ref<MediaStream | null>(null);

const pollInterval = ref<number | null>(null);

const hadNetworkError = ref(false);

const currentDate = ref<Date>(new Date());
const updateCurrentDateInterval = ref<number | null>(null);

const disableWebVideo = ref(false);

let nativeListener: PluginListenerHandle | null = null;
// A permission prompt can outlive the view or an intervening camera switch.
let cameraRequest = 0;
let ticketCheck: AbortController | undefined;

function resetCameraRequest() {
    cameraRequest++;
    readingQR = false;
    ticketCheck?.abort();
    ticketCheck = undefined;
    checkingTicket.value = false;
    return cameraRequest;
}

const { isSyncing: isLoading, hasNeverSynced, isCatchingUp, mightMissTickets, progressPercentage } = useTicketSync(() => props.webshopManager);

const isDevelopment = STAMHOOFD.environment === 'development';

async function deleteDatabaseAndReload() {
    props.webshopManager.closeDatabase();
    try {
        await new Promise<void>((resolve, reject) => {
            const request = window.indexedDB.deleteDatabase(props.webshopManager.database.databaseName);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error ?? new Error('Failed to delete the database'));
            // A running sync can reopen the database before the delete starts
            request.onblocked = () => props.webshopManager.closeDatabase();
        });
    } catch (e) {
        Toast.fromError(e).show();
        return;
    }
    window.location.reload();
}

const lastUpdatedText = computed(() => {
    const min = Math.min(props.webshopManager.tickets.lastUpdated?.getTime() ?? 0, props.webshopManager.orders.lastUpdated?.getTime() ?? 0);
    if (min === 0) {
        return 'nooit';
    }
    const now = currentDate.value.getTime();
    let diff = now - min;

    const days = Math.floor(diff / (60 * 1000 * 60 * 24));

    diff = diff % (60 * 1000 * 60 * 24);
    const hours = Math.floor(diff / (60 * 1000 * 60));
    diff = diff % (60 * 1000 * 60);

    const minutes = Math.floor(diff / (60 * 1000));

    if (days > 0) {
        if (days === 1) {
            return $t('%tk');
        }
        return $t('%tl', { days: days.toString() });
    }

    if (hours > 0) {
        if (hours === 1) {
            return $t('%tm');
        }
        return $t('%tn', { hours: hours.toString() });
    }

    if (minutes > 0) {
        if (minutes === 1) {
            return $t('%to');
        }
        return $t('%tp', { minutes: minutes.toString() });
    }

    return $t('%ts');
});

function switchCamera() {
    cameraIndex.value += 1;
    if (cameraIndex.value > cameras.value.length - 1) {
        cameraIndex.value = 0;
    }
    console.log(cameraIndex.value);
    // this.scanner?.setCamera(cameras.value[cameraIndex.value].id)

    setStream({
        video: { deviceId: cameras.value[cameraIndex.value].deviceId },
        audio: false,
    }, true).catch(console.error);
}

function toggleFlash() {
    if (AppManager.shared.QRScanner) {
        const request = cameraRequest;
        AppManager.shared.QRScanner.toggleTorch().then((torch) => {
            if (request !== cameraRequest) {
                return;
            }
            isFlashOn.value = torch.status;
        }).catch(console.error);
        return;
    }

    if (isFlashOn.value) {
        // this.scanner?.turnFlashOff()
        isFlashOn.value = false;
    } else {
        // this.scanner?.turnFlashOn()
        isFlashOn.value = true;
    }
}

async function updateTickets() {
    const signal = props.webshopManager.syncSignal;
    try {
        await props.webshopManager.syncAll({ verifyOrderAccess: true });
        signal.throwIfAborted();

        hadNetworkError.value = false;

        // Do we still have some missing patches that are not yet synced with the server?
        props.webshopManager.tickets.trySavePatches().catch((e: any) => {
            if (isSyncCancelled(signal, e)) {
                return;
            }
            console.error(e);
            Toast.fromError(e).show();
        });
    } catch (e: any) {
        if (isSyncCancelled(signal, e)) {
            return;
        }
        if (Request.isNetworkError(e as Error)) {
            hadNetworkError.value = true;
        } else {
            Toast.fromError(e).show();
        }
    }
}

let readingQR = false;
const canvas = document.createElement('canvas');

type QrEngine = Awaited<ReturnType<typeof QrScanner.createQrEngine>>;

// Reusing the same worker for every scan randomly breaks on iOS after a certain amount of scans
const QR_ENGINE_MAX_SCANS = 50;
let qrEngine: Promise<QrEngine> | null = null;
let qrEngineScans = 0;

function getQrEngine(): Promise<QrEngine> {
    if (!qrEngine || qrEngineScans >= QR_ENGINE_MAX_SCANS) {
        disposeQrEngine();
        qrEngine = QrScanner.createQrEngine();
    }
    qrEngineScans += 1;
    return qrEngine;
}

function disposeQrEngine() {
    const engine = qrEngine;
    qrEngine = null;
    qrEngineScans = 0;

    engine?.then((e) => {
        if (e instanceof Worker) {
            e.terminate();
        }
    }).catch(console.error);
}

/**
 * Square in the center of the visible part of the video, in pixels of the camera frame (the video uses object-fit: cover).
 */
function getScanRegion(video: HTMLVideoElement): QrScanner.ScanRegion | null {
    const { videoWidth, videoHeight, offsetWidth, offsetHeight } = video;
    if (!videoWidth || !videoHeight || !offsetWidth || !offsetHeight) {
        return null;
    }

    const displayScale = Math.max(offsetWidth / videoWidth, offsetHeight / videoHeight);
    const size = Math.min(offsetWidth * 4 / 5 / displayScale, videoWidth, videoHeight);
    const downScaledSize = Math.min(size, 400);

    return {
        x: Math.round((videoWidth - size) / 2),
        y: Math.round((videoHeight - size) / 2),
        width: Math.round(size),
        height: Math.round(size),
        downScaledWidth: Math.round(downScaledSize),
        downScaledHeight: Math.round(downScaledSize),
    };
}

function pollImage() {
    if (videoRef.value === null) {
        return;
    }

    if (checkingTicket.value || readingQR) {
        // Skip. Already working.
        return;
    }

    const scanRegion = getScanRegion(videoRef.value);
    if (!scanRegion) {
        return;
    }

    const request = cameraRequest;
    const signal = props.webshopManager.syncSignal;
    readingQR = true;

    QrScanner.scanImage(videoRef.value, {
        scanRegion,
        qrEngine: getQrEngine(),
        canvas,
        returnDetailedScanResult: true,
    })
        .then((result) => {
            if (request !== cameraRequest || signal.aborted) {
                return;
            }
            readingQR = false;
            validateQR(result.data);
        })
        .catch((e: unknown) => {
            if (request !== cameraRequest || signal.aborted) {
                return;
            }
            readingQR = false;
            if (e !== QrScanner.NO_QR_CODE_FOUND) {
                console.error(e);
                disposeQrEngine();
            }
        });
}

function validateQR(result: string) {
    console.log('QR-code result: ' + result);
    if (checkingTicket.value || (cooldown.value && cooldownResult.value === result && cooldown.value > new Date()) || !result) {
        // Skip. Already working.
        return;
    }

    console.log('Processing result: ' + result);

    // Wait 2 seconds before rescanning
    cooldown.value = new Date(new Date().getTime() + 2 * 1000);
    cooldownResult.value = result;

    const signal = props.webshopManager.syncSignal;
    if (signal.aborted) {
        return;
    }
    const check = new AbortController();
    const cancel = () => check.abort();
    signal.addEventListener('abort', cancel, { once: true });
    ticketCheck = check;
    checkingTicket.value = true;
    checkTicket(result, check.signal).finally(() => {
        signal.removeEventListener('abort', cancel);
        if (ticketCheck === check) {
            checkingTicket.value = false;
            ticketCheck = undefined;
        }
    }).catch(reportCaughtException('browser.dashboard.ticket_scanner_view'));
}

function stopStream() {
    if (!stream.value) {
        return;
    }

    try {
        // Old browsers use old deprecated stop api on stream
        if (stream.value && (stream.value as any).stop) {
            (stream.value as any).stop();
            stream.value = null;
        } else {
            if (stream.value && stream.value.getTracks) {
                const track = stream.value.getTracks()[0]; // if only one media track
                track.stop();
                stream.value = null;
            }
        }
    } catch (e) {
        console.error(e);
    }
}

async function setStream(constraints: MediaStreamConstraints, force = false) {
    if (videoRef.value === null) {
        return;
    }

    if (pollInterval.value) {
        clearInterval(pollInterval.value);
        pollInterval.value = null;
    }
    const request = resetCameraRequest();
    const video = videoRef.value;
    // iOS fix
    video.setAttribute('autoplay', '');
    video.setAttribute('muted', '');
    video.setAttribute('playsinline', '');

    if (stream.value && stream.value.active && !force) {
        // Keep existing stream
        video.srcObject = stream.value;
    } else {
        stopStream();
        // Not adding `{ audio: true }` since we only want video now
        const mediaStream = await navigator.mediaDevices
            .getUserMedia(constraints);
        if (request !== cameraRequest || videoRef.value !== video) {
            for (const track of mediaStream.getTracks()) {
                track.stop();
            }
            return;
        }
        stream.value = mediaStream;
        video.srcObject = mediaStream;
    }
    video.play().catch(console.error);
    pollInterval.value = window.setInterval(() => pollImage(), 300);

    // Only request camera's after we got permission
    const devices = await navigator.mediaDevices.enumerateDevices();
    if (request !== cameraRequest) {
        return;
    }
    cameras.value = devices.filter(d => d.kind === 'videoinput');
    console.log("Camera's", cameras.value);

    try {
        const deviceId = stream.value.getVideoTracks()[0].getSettings().deviceId;
        const index = cameras.value.findIndex(c => c.deviceId === deviceId);
        if (index !== -1) {
            cameraIndex.value = index;
            console.log('Found camera index ', index);
        }
    } catch (e) {
        console.error(e);
    }
}

async function hasScanConflict(secret: string, signal: AbortSignal) {
    const conflict = await props.webshopManager.tickets.getScanConflict(secret, signal);
    signal.throwIfAborted();
    if (!conflict) {
        return false;
    }
    new Toast(conflict.getHuman(), 'warning yellow').show();
    AppManager.shared.hapticWarning();
    return true;
}

async function checkTicket(result: string, signal: AbortSignal) {
    if (!result.startsWith('https://')) {
        // Invalid ticket
        console.error('Not a url');
        invalidTicket();
        return;
    }

    const parts = result.split('/');
    let next = false;
    let secret: string | null = null;

    for (const part of parts) {
        if (next && part !== 'tickets') {
            secret = part;
            break;
        }
        if (part === 'tickets') {
            next = true;
        }
    }

    if (!secret) {
        console.error('No secret found');
        invalidTicket();
        return;
    }

    const manager = props.webshopManager;
    try {
        await manager.assertCachedOrderAccess(signal);
        manager.tickets.assertCanScan();
        if (await hasScanConflict(secret, signal)) {
            return;
        }
        signal.throwIfAborted();
        const initial = await getTicket(secret, signal);
        signal.throwIfAborted();
        if (initial === 'notDownloaded') {
            notYetDownloadedTicket();
            return;
        }
        if (initial === 'notChecked') {
            notCheckedTicket();
            return;
        }

        if (initial !== 'invalid') {
            const order = await getTicketOrder(manager.orders, initial.orderId, fetchIfOnline, signal);
            signal.throwIfAborted();
            // The order lookup can involve a download. Another tab may have
            // scanned the ticket or a sync may have removed it in the meantime.
            await manager.assertCachedOrderAccess(signal);
            if (await hasScanConflict(secret, signal)) {
                return;
            }
            signal.throwIfAborted();
            const ticket = await manager.tickets.get(secret);
            signal.throwIfAborted();
            manager.tickets.assertCanScan();
            if (!ticket || ticket.id !== initial.id || ticket.orderId !== initial.orderId) {
                canceledTicket();
                return;
            }
            if (!order && mightMissTickets.value) {
                notYetDownloadedTicket();
            } else if (!order) {
                AppManager.shared.hapticError();
                new Toast($t('%Ztl'), 'error red').show();
            } else {
                if (ticket.itemId !== null) {
                    const item = order.data.cart.items.find(i => i.id === ticket.itemId);
                    if (item) {
                        const product = props.disabledProducts.find(p => p.id === item.product.id);
                        if (product) {
                            disabledTicket(product, ticket.scannedAt);
                            return;
                        }
                    }
                }

                if (ticket.deletedAt || order.status === OrderStatus.Canceled || order.status === OrderStatus.Deleted) {
                    canceledTicket();
                } else if (ticket.scannedAt !== null) {
                    alreadyScannedTicket(ticket, order);
                } else {
                    validTicket(ticket, order);
                }
            }
        } else {
            console.error('Ticket not found');
            invalidTicket();
        }
    } catch (e) {
        if (isSyncCancelled(signal, e)) {
            return;
        }
        console.error(e);
        // database error
        Toast.fromError(e).show();

        AppManager.shared.hapticError();
    }
}

/**
 * Get the ticket from the offline database, or from the server if it is not stored (e.g. sold after the last download).
 * - notDownloaded: not stored, but the download is not complete and the server could not be reached
 * - notChecked: not stored, and the server could not be reached although the device has a connection (e.g. too slow)
 */
async function getTicket(secret: string, signal: AbortSignal): Promise<TicketPrivate | 'invalid' | 'notDownloaded' | 'notChecked'> {
    const ticket = await props.webshopManager.tickets.get(secret);
    signal.throwIfAborted();
    if (ticket) {
        return ticket;
    }

    const fetched = await fetchIfOnline(async () => props.webshopManager.tickets.fetchBySecret(secret));
    if (typeof fetched === 'object') {
        return fetched.result ?? 'invalid';
    }
    if (mightMissTickets.value) {
        return 'notDownloaded';
    }
    return fetched === 'offline' ? 'invalid' : 'notChecked';
}

/**
 * @returns offline when the device has no connection, failed when the request failed because of the connection
 */
async function fetchIfOnline<T>(fetch: () => Promise<T>): Promise<{ result: T } | 'offline' | 'failed'> {
    // Only reliable when false: when true, the connection can still be unusable
    if (!navigator.onLine) {
        return 'offline';
    }

    isFetchingFromServer.value = true;
    try {
        return { result: await fetch() };
    } catch (e) {
        if (Request.isNetworkError(e as Error)) {
            return 'failed';
        }
        throw e;
    } finally {
        isFetchingFromServer.value = false;
    }
}

function alreadyScannedTicket(ticket: TicketPrivate, order: Order) {
    AppManager.shared.hapticWarning();

    // Disable scanning same one for 2 seconds
    cooldown.value = new Date(new Date().getTime() + 2 * 1000);

    show(AsyncComponent(() => import('./status/TicketAlreadyScannedView.vue'), {
        webshopManager: props.webshopManager,
        ticket,
        order,
        openTicketHandler: createTicketPresenter(props.webshopManager),
    })).catch(reportCaughtException('browser.navigation.show'));
}

function validTicket(ticket: TicketPrivate, order: PrivateOrder) {
    AppManager.shared.hapticSuccess();

    // Disable scanning same one for 2 seconds
    cooldown.value = new Date(new Date().getTime() + 2 * 1000);

    show(AsyncComponent(() => import('./status/ValidTicketView.vue'), {
        webshopManager: props.webshopManager,
        ticket,
        order,
        openTicketHandler: createTicketPresenter(props.webshopManager),
    })).catch(reportCaughtException('browser.navigation.show'));
}

function canceledTicket() {
    new Toast($t('%a8Z'), 'error red').show();
    AppManager.shared.hapticError();
}

function disabledTicket(product: Product, scannedAt: Date | null) {
    // TODO: show invalid ticket
    new Toast(scannedAt ? $t('%a6q', { product: product.name }) : $t('Dit is een ticket voor: {product}', { product: product.name }), 'error red').show();
    AppManager.shared.hapticError();
}

function notCheckedTicket() {
    new Toast($t('%Zxr'), 'warning yellow').show();
    AppManager.shared.hapticWarning();
}

function notYetDownloadedTicket() {
    new Toast($t('%Zth'), 'warning yellow').show();
    AppManager.shared.hapticWarning();
}

function invalidTicket() {
    // TODO: show invalid ticket
    new Toast($t('%Ztg'), 'error red').show();
    AppManager.shared.hapticError();
}

async function startScanning() {
    if (rootRef.value === null) {
        return;
    }

    if (AppManager.shared.QRScanner) {
        const request = resetCameraRequest();
        try {
            await AppManager.shared.QRScanner.startScanning();
        } catch (e: any) {
            if (request !== cameraRequest) {
                return;
            }
            if (e.message && typeof e.message === 'string' && e.message.includes('Permission')) {
                new Toast($t('%a1Y'), 'error red').show();
                return;
            }
            Toast.fromError(e).show();
            return;
        }

        // Delay (wait for transition)
        await sleep(300);
        if (request !== cameraRequest || !rootRef.value) {
            return;
        }

        // Use native QRScanner
        disableWebVideo.value = true;

        // Make background transparent to see the video underlay
        document.body.style.background = 'transparent';
        rootRef.value.style.background = 'transparent';

        // Disable scrolling (bouncing)
        document.body.style.overflow = 'hidden';

        if (!nativeListener) {
            const listener = await AppManager.shared.QRScanner.addListener('scannedQRCode', (result: { value: string }) => {
                if (request === cameraRequest) {
                    validateQR(result.value);
                }
            });
            if (request !== cameraRequest) {
                await listener.remove();
                return;
            }
            nativeListener = listener;
        }

        try {
            const torch = await AppManager.shared.QRScanner.getTorch();
            if (request !== cameraRequest) {
                return;
            }
            isFlashOn.value = torch.status;
            hasFlash.value = true;
        } catch (e) {
            console.error(e);
        }

        return;
    }

    if (pollInterval.value) {
        clearInterval(pollInterval.value);
        pollInterval.value = null;
    }

    // Get access to the camera!
    if (navigator.mediaDevices) {
        await setStream(
            cameras.value.length > 0
                ? {
                        video: { deviceId: cameras.value[cameraIndex.value].deviceId },
                        audio: false,
                    }
                : {
                        video: { facingMode: 'environment' },
                        audio: false,
                    });
    }

    /* this.scanner = new QrScanner(videoRef.value as HTMLVideoElement, (result) => {

        }, undefined, undefined, "environment");
        await this.scanner.start() */

    /* hasFlash.value = await this.scanner.hasFlash()
        console.log('has flash', hasFlash.value)
        isFlashOn.value = this.scanner.isFlashOn() */
}

function stopTimers() {
    resetCameraRequest();
    if (pollInterval.value) {
        clearInterval(pollInterval.value);
        pollInterval.value = null;
    }

    if (updateCurrentDateInterval.value) {
        clearInterval(updateCurrentDateInterval.value);
        updateCurrentDateInterval.value = null;
    }
}

function stopScanning() {
    stopTimers();
    if (rootRef.value === null) {
        return;
    }

    if (AppManager.shared.QRScanner) {
        // remove other listeners
        if (nativeListener) {
            nativeListener.remove().catch(console.error);
            nativeListener = null;
        }

        // Use native QRScanner
        disableWebVideo.value = false;

        // Reset body
        document.body.style.background = '';
        document.body.style.overflow = '';
        rootRef.value.style.background = '';

        AppManager.shared.QRScanner.stopScanning().catch(console.error);
        return;
    }

    // Kill stream
    stopStream();
    disposeQrEngine();
}

function pauseScanning() {
    stopTimers();
    if (AppManager.shared.QRScanner) {
        // remove other listeners
        if (nativeListener) {
            nativeListener.remove().catch(console.error);
            nativeListener = null;
        }

        // Use native QRScanner
        // disableWebVideo.value = false

        // Reset body overflow only
        // document.body.style.background = ""
        document.body.style.overflow = '';
        return;
    }

    // Keep the stream alive to avoid a new camera permission prompt.
}

onDeactivated(() => {
    pauseScanning();
});

onActivated(() => {
    // Prevent scanning previous one for 2 seconds
    cooldown.value = new Date(new Date().getTime() + 2 * 1000);

    // We restart the scanner every time because there is a bug in the qr scanner
    // that randomly breaks the scanning after some time when going back (recreating the video element)
    startScanning().catch(console.error);

    if (updateCurrentDateInterval.value) {
        clearInterval(updateCurrentDateInterval.value);
    }
    updateCurrentDateInterval.value = window.setInterval(() => {
        currentDate.value = new Date();
        if (!isLoading.value) {
            updateTickets().catch(reportCaughtException('browser.dashboard.ticket_scanner_view'));
        }
    }, 1000 * 30);

    updateTickets().catch(reportCaughtException('browser.dashboard.ticket_scanner_view'));
});

onBeforeUnmount(() => stopScanning());
</script>

<style lang="scss">
@use "@stamhoofd/scss/base/variables.scss" as *;

.scanner-view {
    --st-vertical-padding: 0px;
    --navigation-bar-horizontal-padding: 7px;

    .video-container {
        flex-grow: 1;
        position: relative;
        margin: 0 calc(-1 * var(--st-horizontal-padding, 40px));
        background: black;

        video {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            height: 100%;
            object-fit: cover;
        }

        .scan-overlay {
            width: 70%;
            position: absolute;
            left: 50%;
            top: 50%;
            padding-bottom: 70%;
            border: 4px solid white;
            border-radius: 5px;
            transform: translate(-50%, -50%);
        }

        &.native {
            background: transparent;

            > video {
                display: none;
            }

            // Scan overlay should be centered relative to the whole view, because the scan view is underneath
            .scan-overlay {
                position: fixed;
            }
        }
    }

    .video-footer {
        position: absolute;
        left: 0;
        bottom: 0;
        right: 0;
        margin-bottom: calc(-1 * var(--st-safe-area-bottom, 0px));

        > .status-bar {
            min-height: 50px;
            display: flex;
            align-items: center;
            justify-content: center;
            background: $color-background;
            padding: 15px 15px;
            text-align: center;
            color: $color-dark;
            font-size: 14px;
            line-height: 1.4;

            padding-bottom: calc(var(--st-safe-area-bottom, 0px) + 15px);

            .spinner-container {
                margin-right: 15px;
            }
        }
    }

    .button-bar {
        padding: 15px;
        text-align: right;
    }

    .round-button {
        touch-action: manipulation;
        -webkit-tap-highlight-color: rgba(0, 0, 0, 0);
        user-select: none;
        cursor: pointer;
        color: inherit;

        background: $color-dark;
        width: 48px;
        height: 48px;
        line-height: 48px;
        text-align: center;
        display: inline-block;
        color: $color-background;
        border-radius: 24px;
        transition: background-color 0.2s;

        &:active {
            background: $color-gray-1;
            transition: background-color 0s;
        }

        &.selected {
            background: $color-primary;

            &:active {
                background: $color-dark;
            }
        }
    }

}
</style>
