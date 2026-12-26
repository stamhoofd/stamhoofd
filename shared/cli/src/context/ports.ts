import type { CliContext } from './create-context.js';
import {
    maildevInternalHttpPort,
    maildevInternalSmtpPort,
    mysqlInternalPort,
    rustfsInternalApiPort,
    rustfsInternalConsolePort,
} from '../config/shared-service-config.js';

export function buildPorts(context: CliContext) {
    const offset = context.instance.portOffset;
    const browserBasePort = 53315;
    const browserPort = browserBasePort + offset;
    // Keep an entire worktree port range available for Vite's retries.
    const lastBrowserStartPort = 65535 - 99;
    return {
        webApp: 8080 + offset,
        webshop: 8082 + offset,
        api: 9091 + offset,
        renderer: 9093 + offset,
        reservations: 9094 + offset,
        apiInspector: 5858 + offset,
        statsInspector: 5859 + offset,
        rendererInspector: 5860 + offset,
        reservationsInspector: 5861 + offset,
        docs: 3100 + offset,
        browserTest:
            browserPort > 0 && browserPort <= lastBrowserStartPort ? browserPort : browserBasePort,
        mysql: Number.parseInt(process.env.MYSQL_PORT ?? String(mysqlInternalPort + 1), 10),
        maildevSmtp: Number.parseInt(
            process.env.MAILDEV_SMTP_PORT ?? String(maildevInternalSmtpPort),
            10,
        ),
        maildevHttp: Number.parseInt(
            process.env.MAILDEV_HTTP_PORT ?? String(maildevInternalHttpPort),
            10,
        ),
        rustfs: Number.parseInt(process.env.RUSTFS_PORT ?? String(rustfsInternalApiPort), 10),
        rustfsConsole: Number.parseInt(
            process.env.RUSTFS_CONSOLE_PORT ?? String(rustfsInternalConsolePort),
            10,
        ),
        sso: 5556 + offset,
        // Metabase listens on 3000 in the container, but that host port is contested enough on a
        // development machine that it gets its own.
        metabase: Number.parseInt(process.env.METABASE_PORT ?? '3030', 10),
    };
}
