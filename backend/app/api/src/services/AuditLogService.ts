import type { ModelEvent } from '@stamhoofd/node-database';
import { Model } from '@stamhoofd/node-database';
import { ArrayDecoder, EnumDecoder, MapDecoder, SymbolDecoder } from '@stamhoofd/common-encoding';
import { getAuditLogEnumDecoderObject, getAuditLogEnumType } from '@stamhoofd/structures';
import type { AuditLogSource } from '@stamhoofd/structures';
import { AsyncLocalStorage } from 'node:async_hooks';
import { isIP, isIPv4 } from 'node:net';
import { getSessionContextRequest } from '../helpers/ContextStorage.js';

export type AuditLogContextSettings = {
    disable?: boolean;
    source?: AuditLogSource;
    userId?: string | null;

    // If no userId is known, fallback to this userId
    // this is useful e.g. for side effects of webhooks where the webhook calls but we don't have the userid in the request, still the action is tied to a user
    fallbackUserId?: string | null;
    fallbackOrganizationId?: string | null;
};
export const modelLogDefinitions = new Map<
    typeof Model,
    { logEvent: (event: ModelEvent) => Promise<any> }
>();

function getEnumDecoders(decoder: unknown): EnumDecoder<any>[] {
    if (decoder instanceof EnumDecoder) {
        return [decoder];
    }

    if (decoder instanceof SymbolDecoder) {
        return getEnumDecoders(decoder.decoder);
    }

    if (decoder instanceof ArrayDecoder) {
        return getEnumDecoders(decoder.decoder);
    }

    if (decoder instanceof MapDecoder) {
        return [...getEnumDecoders(decoder.keyDecoder), ...getEnumDecoders(decoder.valueDecoder)];
    }

    return [];
}

export class AuditLogService {
    private constructor() {}
    static disableLocalStore = new AsyncLocalStorage<AuditLogContextSettings>();

    static disable<T>(run: () => T): T {
        return this.setContext({ disable: true }, run);
    }

    static setContext<T>(context: AuditLogContextSettings, run: () => T): T {
        const currentContext = this.getContext() ?? {};
        return this.disableLocalStore.run({ ...currentContext, ...context }, () => {
            return run();
        });
    }

    static isDisabled(): boolean {
        const c = this.getContext();

        if (c && c.disable === true) {
            return true;
        }

        return false;
    }

    static getContext(): AuditLogContextSettings | null {
        const c = this.disableLocalStore.getStore();
        return c ?? null;
    }

    /**
     * The IP address of the current request, or null outside a request.
     * Registered as AuditLog.requestIpResolver at boot, so every new audit log stores it.
     */
    static getRequestIp(): string | null {
        // A context that was not started by a real request (e.g. Context.startForUser) has no socket, and so no IP.
        const ip = getSessionContextRequest()?.getIPs()[0];

        if (!ip) {
            return null;
        }

        // The X-Forwarded-For header can contain anything: only store real IP addresses.
        // An IPv6 zone id can have any length, so also reject what is longer than a full IPv6 address.
        if (ip.length > 45 || !isIP(ip)) {
            return null;
        }

        // Store IPv4-mapped IPv6 (::ffff:1.2.3.4) as IPv4, so the same client always has the same value.
        if (ip.toLowerCase().startsWith('::ffff:') && isIPv4(ip.slice(7))) {
            return ip.slice(7);
        }

        return ip;
    }

    static listening = false;

    static validateAuditLogEnumTranslations() {
        const missing: string[] = [];

        for (const [model] of modelLogDefinitions) {
            const columns = model.columns;
            if (!columns) {
                continue;
            }

            for (const [key, column] of columns) {
                for (const enumDecoder of getEnumDecoders(column.decoder)) {
                    if (!getAuditLogEnumType(getAuditLogEnumDecoderObject(enumDecoder))) {
                        missing.push(`${model.name}.${key}`);
                    }
                }
            }
        }

        if (missing.length > 0) {
            throw new Error(
                `Missing audit log enum translation registration for: ${missing.join(', ')}`,
            );
        }
    }

    static listen() {
        if (this.listening) {
            return;
        }
        this.listening = true;

        // Transactional: a log is saved or rolled back together with the change it describes
        Model.modelEventBus.addListener(
            this,
            async (event) => {
                const modelType = event.model.static as typeof Model;
                const definition = modelLogDefinitions.get(modelType);

                if (!definition) {
                    return;
                }

                if (this.isDisabled()) {
                    return;
                }

                await definition.logEvent(event);
            },
            { transactional: true },
        );
    }
}
