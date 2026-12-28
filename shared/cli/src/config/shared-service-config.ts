import os from 'node:os';
import path from 'node:path';

export const successSymbol = '✓';

export const localIpv4Host = '127.0.0.1';
export const localIpv6Host = '::1';
export const defaultDomain = 'stamhoofd';
export const dockerHostGateway = 'host.docker.internal';

export const mysqlContainer = 'stamhoofd-mysql';
export const maildevContainer = 'stamhoofd-maildev';
export const rustfsContainer = 'stamhoofd-rustfs';
export const corednsContainer = 'stamhoofd-coredns';
export const caddyContainer = 'stamhoofd-caddy';
export const metabaseContainer = 'stamhoofd-metabase';

export const mysqlImage = 'docker.io/library/mysql:8.4';
export const maildevImage = 'docker.io/maildev/maildev:2.2.1';
export const rustfsImage = 'docker.io/rustfs/rustfs:latest';
export const corednsImage = 'docker.io/coredns/coredns:1.11.3';
export const metabaseImage = 'docker.io/metabase/metabase:v0.63.3';

/**
 * The local SSO server. Kept in sync with the image the Playwright CI job pre-pulls
 * (.github/actions/playwright-services/action.yml).
 */
export const keycloakImage = 'quay.io/keycloak/keycloak:26.0.7';

/**
 * The Caddy config uses the `replace_response` handler (webshop strict-dynamic CSP nonce),
 * which is not part of the stock Caddy image. We build a small custom image on demand that
 * compiles those plugins in via xcaddy, starting from the official Caddy builder + runtime
 * images. `caddyImage` is the locally built tag; the `localhost/` prefix keeps it resolving
 * to the local image store under both Docker and Podman (never pulled from a registry).
 */
export const caddyBaseImage = 'docker.io/library/caddy:2';
export const caddyBuilderImage = 'docker.io/library/caddy:2-builder';
export const caddyImage = 'localhost/stamhoofd-caddy:2';
export const caddyPlugins = ['github.com/caddyserver/replace-response'];

export const mysqlRootUser = 'root';
// eslint-disable-next-line secure-coding/no-hardcoded-credentials -- Public default for the CLI-managed local MySQL container.
export const mysqlRootPassword = 'root';
export const maildevUsername = 'username';
// eslint-disable-next-line secure-coding/no-hardcoded-credentials -- Public default for the local Maildev test inbox, not a production account.
export const maildevPassword = 'password';
export const localFilesAccessKey = 'stamhoofd-local';
export const localFilesSecretKey = 'stamhoofd-local-secret';
export const localPrimaryBucket = 'stamhoofd-local';
/**
 * The default region of RustFS. RustFS refuses to create a bucket with a LocationConstraint for another region,
 * and the S3 client adds one for every region except this one.
 */
export const localFilesRegion = 'us-east-1';

/**
 * Metabase keeps its own state (questions, dashboards, users) in an "application database",
 * separate from the databases it reports on. It gets its own database on the shared MySQL
 * container, so it survives `stam clean db` and container restarts. Metabase ships with an
 * embedded H2 database instead, but that one is explicitly unsupported for anything but a
 * throwaway trial and cannot be migrated in place later.
 */
export const metabaseAppDatabase = 'stamhoofd-metabase';

export const defaultMysqlInnodbBufferPoolSize = '4G';
export const defaultInnodbBufferPoolInstances = '4';
export const defaultMysqlSortBufferSize = '2M';

/**
 * A MySQL server option, named as in an option file (`my.cnf`). Without a value it is a flag.
 */
export type MysqlServerOption = { name: string; value?: string };

/**
 * The server settings of every MySQL that holds Stamhoofd development or test data: the MySQL
 * containers and, after `stam setup mysql`, a local MySQL. The data is rebuildable, so transactions
 * and redo stay, but commits are not synced to disk one by one and there is no binary log. A host
 * crash can lose the last writes.
 *
 * The buffer sizes can be tuned with STAMHOOFD_MYSQL_INNODB_BUFFER_POOL_SIZE,
 * STAMHOOFD_MYSQL_INNODB_BUFFER_POOL_INSTANCES and STAMHOOFD_MYSQL_SORT_BUFFER_SIZE (e.g. "512M").
 */
export function mysqlServerOptions(env: NodeJS.ProcessEnv = process.env): MysqlServerOption[] {
    return [
        {
            name: 'innodb_buffer_pool_size',
            value: env.STAMHOOFD_MYSQL_INNODB_BUFFER_POOL_SIZE ?? defaultMysqlInnodbBufferPoolSize,
        },
        {
            name: 'innodb_buffer_pool_instances',
            value:
                env.STAMHOOFD_MYSQL_INNODB_BUFFER_POOL_INSTANCES ??
                defaultInnodbBufferPoolInstances,
        },
        {
            name: 'sort_buffer_size',
            value: env.STAMHOOFD_MYSQL_SORT_BUFFER_SIZE ?? defaultMysqlSortBufferSize,
        },
        { name: 'innodb_flush_log_at_trx_commit', value: '2' },
        { name: 'skip-log-bin' },
    ];
}

/** The MySQL server arguments of the MySQL containers. */
export function mysqlServerArgs(env: NodeJS.ProcessEnv = process.env): string[] {
    return [
        '--mysql-native-password=ON',
        ...mysqlServerOptions(env).map(({ name, value }) => {
            const option = `--${name.replaceAll('_', '-')}`;
            return value === undefined ? option : `${option}=${value}`;
        }),
    ];
}

/** The same settings as lines for the `[mysqld]` section of an option file. */
export function mysqlOptionFileLines(env: NodeJS.ProcessEnv = process.env): string[] {
    return mysqlServerOptions(env).map(({ name, value }) =>
        value === undefined ? name : `${name} = ${value}`,
    );
}

export const mysqlInternalPort = 3306;
export const maildevInternalSmtpPort = 1025;
export const maildevInternalHttpPort = 1080;
export const rustfsInternalApiPort = 9000;
export const rustfsInternalConsolePort = 9001;
export const ssoInternalPort = 8080;
export const metabaseInternalPort = 3000;

export const corednsPort = 53;
export const corednsUnprivilegedHostPort = 1053;
export const corednsPrivilegedHostPort = 53;
export const caddyHttpPort = 80;
export const caddyHttpsPort = 443;
export const caddyUnprivilegedHttpPort = 8080;
export const caddyUnprivilegedHttpsPort = 8443;
export const caddyAdminPort = 2019;
export const caddySetupAdminPort = 2021;
export const caddySetupHttpPort = 4080;
export const caddySetupHttpsPort = 4443;

export const mysqlDataVolume = 'stamhoofd-mysql-data';
export const rustfsDataVolume = 'stamhoofd-rustfs-data';
export const caddyConfigPath = '/etc/caddy/caddy.json';
export const caddyDataDirInContainer = '/data/caddy';

export function caddyDataDir(): string {
    // The Caddy Docker image sets XDG_DATA_HOME=/data, so it reads PKI data from
    // /data/caddy (= caddyDataDirInContainer). We mount the host Caddy data dir
    // there so the container shares the same CA as the local `caddy` binary.
    if (process.env.XDG_DATA_HOME) {
        return path.join(process.env.XDG_DATA_HOME, 'caddy');
    }
    if (process.platform === 'darwin') {
        return path.join(os.homedir(), 'Library/Application Support/Caddy');
    }
    return path.join(os.homedir(), '.local/share/caddy');
}

export function caddyRootCaPath(): string {
    return path.join(caddyDataDir(), 'pki/authorities/local/root.crt');
}

export function localhostPort(port: number): string {
    return `${localIpv4Host}:${port}`;
}

export function localhostPortMapping(hostPort: number, containerPort: number): string {
    if (process.env.PUBLIC_IP) {
        return `0.0.0.0:${hostPort}:${containerPort}`;
    }
    return `${localIpv4Host}:${hostPort}:${containerPort}`;
}

export function localhostPortMappingDynamic(containerPort: number): string {
    return `${localIpv4Host}::${containerPort}`;
}
