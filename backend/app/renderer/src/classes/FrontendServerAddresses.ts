import { logs, SeverityNumber } from '@opentelemetry/api';
import { IPRangeSet } from '@stamhoofd/utility/IPRange.js';

const logger = logs.getLogger('@stamhoofd/backend-renderer');

/**
 * The addresses of our own web servers, from PRERENDER_ALLOWED_SERVER_IPS. Prerendering only
 * returns a document that one of these servers answered, whatever hostname was requested.
 * That keeps custom domains working without the renderer knowing them.
 */
export class FrontendServerAddresses {
    static shared = new FrontendServerAddresses();

    private static readonly developmentDefault = ['127.0.0.0/8', '::1'];

    private parsedFrom: readonly string[] | undefined;
    private set = new IPRangeSet();

    /** In development the frontends run on loopback, so that is the default there. */
    private get entries(): readonly string[] {
        const configured = STAMHOOFD.PRERENDER_ALLOWED_SERVER_IPS ?? [];
        if (configured.length === 0 && STAMHOOFD.environment === 'development') {
            return FrontendServerAddresses.developmentDefault;
        }
        return configured;
    }

    private get ranges(): IPRangeSet {
        const entries = this.entries;
        if (entries !== this.parsedFrom) {
            const set = new IPRangeSet();
            for (const entry of entries) {
                try {
                    set.addLine(entry);
                } catch {
                    logger.emit({ severityNumber: SeverityNumber.WARN, body: 'Invalid entry in PRERENDER_ALLOWED_SERVER_IPS' });
                }
            }
            this.set = set;
            this.parsedFrom = entries;
        }
        return this.set;
    }

    /** False when no usable address is configured: prerendering is then disabled. */
    get configured(): boolean {
        return this.ranges.size > 0;
    }

    /** Whether this address, as Chromium reports it (IPv6 in brackets), is one of our web servers. */
    includes(ip: string): boolean {
        const address = ip.trim().replace(/^\[(.*)\]$/, '$1');
        return address !== '' && this.ranges.includes(address);
    }
}
