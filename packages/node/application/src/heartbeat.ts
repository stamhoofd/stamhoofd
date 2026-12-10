import { logs, SeverityNumber } from '@opentelemetry/api';

/**
 * Best-effort completion heartbeats for scheduled work.
 *
 * @packageDocumentation
 */

/**
 * Pings a deployment-owned HTTPS URL after successful work. An unset URL is a
 * no-op. Requests time out after two seconds, disallow redirects, and report
 * failures without logging the URL.
 */
export async function sendSuccessHeartbeat(url: string | undefined): Promise<void> {
    if (!url) return;
    try {
        if (new URL(url).protocol === 'https:') {
            const response = await fetch(url, {
                method: 'GET',
                redirect: 'error',
                signal: AbortSignal.timeout(2000),
            });
            await response.body?.cancel();
            if (response.ok) return;
        }
    } catch {
        // Fetch and URL errors can contain the secret URL.
    }
    logs.getLogger('@stamhoofd/node-application').emit({
        severityNumber: SeverityNumber.WARN,
        body: 'Completion heartbeat could not be delivered.',
    });
}
