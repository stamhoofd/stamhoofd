import type jose from 'jose';

import type { Country } from './Country.js';
import type { Language } from './Language.js';
import type { LanguageMap } from './LanguageMap.js';
import type { Localized } from './Localized.js';
import type { MemberNumberAlgorithm } from './MemberNumberAlgorithm.js';
import type { StamhoofdDomains } from './StamhoofdDomains.js';

/**
 * The environment that is available everywhere: frontend, backend and shared
 */
export type SharedEnvironment = {
    /**
     * We'll map the value of NODE_ENV to the corresponsing value. But staging value isn't valid for NODE_ENV, hence our own variable
     */
    readonly environment: 'production' | 'development' | 'staging' | 'test';
    readonly domains: StamhoofdDomains;

    /**
     * List of the supported locales for this platform
     */
    readonly locales?: Partial<Record<Country, Language[]>>;

    /**
     * organization = users are specific to one organization
     * platform = users are shared between organizations
     */
    readonly userMode: 'organization' | 'platform';
    readonly translationNamespace: string;
    readonly platformName: string;
    readonly fixedCountry?: Country;

    /**
     * This server only uses a single organization
     */
    readonly singleOrganization?: string;
};

export type StatisticsEnvironment = {
    /**
     * We'll map the value of NODE_ENV to the corresponsing value. But staging value isn't valid for NODE_ENV, hence our own variable
     */
    readonly environment: 'production' | 'development' | 'staging' | 'test';
    readonly PORT: number;

    readonly statisticsDatabase: {
        readonly DB_HOST: string;
        readonly DB_DATABASE: string;
        readonly DB_USER: string;
        readonly DB_PASS: string;
        readonly DB_PORT?: number;
        // Paths to PEM files. The login is created with REQUIRE X509, so the client certificate is
        // mandatory on another server.
        readonly DB_CA?: string;
        readonly DB_CERT?: string;
        readonly DB_KEY?: string;
    };

    readonly stamhoofdDatabase: {
        readonly DB_HOST: string;
        readonly DB_DATABASE: string;
        readonly DB_USER: string;
        readonly DB_PASS: string;
        readonly DB_PORT?: number;
    };

    /**
     * The date up to which the statistics come from an imported external source instead of
     * from this administration, as an ISO date (e.g. '2024-09-01'). Every registration period ending
     * before it is frozen on first sight, so the sync leaves those years to the import.
     *
     * Leave unset for a platform without external history: nothing is frozen and the sync owns
     * everything.
     */
    readonly IMPORTED_UNTIL?: string;
};

/**
 * The reservations service only uses its own tables, so it can run on the database of the API or on a
 * MySQL of its own.
 */
export type ReservationsEnvironment = {
    /**
     * We'll map the value of NODE_ENV to the corresponsing value. But staging value isn't valid for NODE_ENV, hence our own variable
     */
    readonly environment: 'production' | 'development' | 'staging' | 'test';
    readonly PORT: number;

    readonly DB_HOST: string;
    readonly DB_DATABASE: string;
    readonly DB_USER: string;
    readonly DB_PASS: string;
    readonly DB_PORT?: number;

    /** Signs the requests of the API. The same key as in the API. */
    readonly INTERNAL_SECRET_KEY: string;

    /** Keys of other platforms that use this service */
    readonly EXTRA_INTERNAL_SECRET_KEYS?: string[];

    /** Ed25519 key (JWK) that signs the sessions of visitors and the proofs of their reservations */
    readonly RESERVATIONS_PRIVATE_KEY: jose.JWK;
    /** Public part of RESERVATIONS_PRIVATE_KEY, the same as in the API */
    readonly RESERVATIONS_PUBLIC_KEY: jose.JWK;
};

/**
 * The specific backend environment values, only available in the backend services
 */
export type BackendSpecificEnvironment = {
    /**
     * Overrides `domains.rendererApi` for API-to-renderer PDF requests. Supply a host
     * and optional port, without a scheme or path. Browsers still use `domains.rendererApi`.
     *
     * In local development, `stam` sets this to `127.0.0.1:<renderer-port>` so the
     * API can send signed trace headers over HTTP. Those headers are only sent over
     * HTTPS or to a loopback address, so using the development hostname over HTTP
     * would start a separate trace in the renderer.
     */
    readonly RENDERER_INTERNAL_AUTHORITY?: string;

    // Database
    readonly PORT: number;

    // Mapped to process.env for dependencies
    readonly DB_HOST: string;
    readonly DB_USER: string;
    readonly DB_PASS: string;
    readonly DB_DATABASE: string;
    readonly DB_PORT?: number;
    readonly DB_CONNECTION_LIMIT?: number;

    // E-mail
    readonly SMTP_HOST: string;
    readonly SMTP_USERNAME: string;
    readonly SMTP_PASSWORD: string;
    readonly SMTP_PORT: number;
    readonly SMTP_HEADERS?: Record<string, string>;

    // E-mail (transactional e-mails)
    readonly TRANSACTIONAL_SMTP_HOST: string;
    readonly TRANSACTIONAL_SMTP_USERNAME: string;
    readonly TRANSACTIONAL_SMTP_PASSWORD: string;
    readonly TRANSACTIONAL_SMTP_PORT: number;
    readonly TRANSACTIONAL_SMTP_HEADERS?: Record<string, string>;
    readonly TRANSACTIONAL_WHITELIST?: string[]; // E-mails we are allowed to send transactional e-mails from

    // AWS
    // Mapped to process.env for dependencies
    readonly AWS_ACCESS_KEY_ID: string;
    readonly AWS_SECRET_ACCESS_KEY: string;
    readonly AWS_REGION: 'eu-west-1' | string; // TODO: add others
    readonly AWS_BOUNCE_QUEUE_URL?: string | null;
    readonly AWS_COMPLAINTS_QUEUE_URL?: string | null;
    readonly AWS_FORWARDING_QUEUE_URL?: string | null;

    // DO spaces
    readonly SPACES_ENDPOINT: string;
    readonly SPACES_BUCKET: string;
    readonly SPACES_KEY: string;
    readonly SPACES_SECRET: string;
    readonly SPACES_PREFIX?: string;

    // Mollie
    readonly MOLLIE_CLIENT_ID: string;
    readonly MOLLIE_SECRET: string;

    // For Stamhoofd billing
    readonly MOLLIE_API_KEY: string;
    readonly MOLLIE_ORGANIZATION_TOKEN: string;

    // App versions
    readonly LATEST_IOS_VERSION: number;
    readonly LATEST_ANDROID_VERSION: number;

    /**
     * SHA-256 fingerprints of the signing certificates of the Android apps that may use the
     * passkeys of this platform, in the colon separated hexadecimal notation of
     * assetlinks.json ("A0:7B:...:75").
     *
     * Android reports the calling app as the WebAuthn origin
     * (`android:apk-key-hash:<base64url>`) instead of the address of the web view, so a
     * passkey used inside the app can only be verified when its certificate is listed here.
     * Keep in sync with the assetlinks.json of the dashboard domain.
     */
    readonly ANDROID_PASSKEY_SHA256_CERT_FINGERPRINTS?: string[];

    // Nolt
    readonly NOLT_SSO_SECRET_KEY?: string;

    // Stripe
    readonly STRIPE_ACCOUNT_ID?: string;
    readonly STRIPE_SECRET_KEY?: string;
    readonly STRIPE_CONNECT_ENDPOINT_SECRET?: string;
    readonly STRIPE_ENDPOINT_SECRET?: string;
    readonly STRIPE_CONNECT_METHOD?: 'express' | 'standard';

    // Communication with other internal services
    readonly INTERNAL_SECRET_KEY: string;

    /**
     * Extra keys that are also accepted when verifying internal signatures, so multiple
     * platforms (each with their own INTERNAL_SECRET_KEY) can share one service.
     */
    readonly EXTRA_INTERNAL_SECRET_KEYS?: string[];

    // File signing
    readonly FILE_SIGNING_PUBLIC_KEY: jose.JWK;
    readonly FILE_SIGNING_PRIVATE_KEY: jose.JWK;
    readonly FILE_SIGNING_ALG?: string;

    readonly CRONS_DISABLED?: boolean;

    // RECOMMAND
    readonly RECOMMAND_TEAM_ID?: string;
    readonly RECOMMAND_COMPANY_ID?: string;
    readonly RECOMMAND_KEY?: string;
    readonly RECOMMAND_SECRET?: string;
    readonly PEPPOL_EMAIL_HANDLERS?: string[];

    /**
     * Send each invoice in bcc to these recipients
     */
    readonly INVOICE_BCC?: string[];

    readonly WHITELISTED_EMAIL_DESTINATIONS?: string[]; // E-mails we are allowed to send e-mails to in case of staging or development environment
    readonly CACHE_PATH: string;

    readonly MEMBER_NUMBER_ALGORITHM?: MemberNumberAlgorithm;
    readonly MEMBER_NUMBER_ALGORITHM_LENGTH?: number;

    // UiTPAS
    readonly UITPAS_API_URL?: string;
    readonly UITPAS_API_CLIENT_ID?: string;
    readonly UITPAS_API_CLIENT_SECRET?: string;

    /** KBO Public Search webservice, to look up Belgian companies. Every request is paid. */
    readonly KBO_USERNAME?: string;
    readonly KBO_PASSWORD?: string;

    // Belcotax API of FOD Financiën (OpenID Connect with private_key_jwt client authentication)
    /**
     * RSA private key (RS256, JWK with `kid`) that signs the client assertion. Its public part is
     * published on /belcotax/jwks.
     */
    readonly BELCOTAX_PRIVATE_KEY?: jose.JWK;
    /**
     * Public keys (JWK) of the other environments that share our client at FOD. Published on
     * /belcotax/jwks next to the public part of BELCOTAX_PRIVATE_KEY: FOD picks the key by `kid`.
     */
    readonly BELCOTAX_PUBLIC_KEYS?: jose.JWK[];
    /**
     * Client ID that FOD Financiën registered for us
     */
    readonly BELCOTAX_CLIENT_ID?: string;

    // SMS via gatewayapi.com
    readonly GATEWAYAPI_TOKEN?: string;

    // AI translations via OpenAI
    readonly OPENAI_API_KEY?: string;

    readonly HEALTH_ACCESS_KEY?: string; // Expose a health endpoint
};

export type BackendEnvironment = SharedEnvironment & BackendSpecificEnvironment;

/**
 * Environment only available in the frontend apps
 */
export type FrontendSpecificEnvironment = {
    readonly PORT?: number; // Only used in development
    readonly VERSION: string;
    readonly NOLT_URL?: string;
    readonly FEEDBACK_URL?: string;
    readonly MOLLIE_CLIENT_ID?: string;

    /**
     * Same as in the backend. With express, organizations can also choose to connect a standard account.
     */
    readonly STRIPE_CONNECT_METHOD?: 'express' | 'standard';
    readonly APP_UPDATE_SERVER_URL?: string;

    // Switching envs
    readonly APP_UPDATE_PRODUCTION_SERVER_URL?: string;
    readonly APP_UPDATE_STAGING_SERVER_URL?: string;
    readonly APP_UPDATE_DEVELOPMENT_SERVER_URL?: string;

    readonly CHANGELOG_URL?: Localized<`https://${string}`>;

    readonly ILLUSTRATIONS_NAMESPACE?: string; // A subfolder of 'illustrations' will be used for illustrations (if the illustration exists)
    readonly ILLUSTRATIONS_COLORS?: Record<string, `#${string}`>;
    readonly PLAUSIBLE_DOMAIN?: string;

    /**
     * Redirect users that are not logged in to this domain (maintaining the same path)
     */
    readonly REDIRECT_LOGIN_DOMAIN?: string;

    /**
     * Custom documentation page for members
     */
    readonly memberDocumentationPage?: LanguageMap;
};

/**
 * The environment that is available everywhere: frontend, backend and shared
 */
export type RedirecterEnvironment = {
    /**
     * We'll map the value of NODE_ENV to the corresponsing value. But staging value isn't valid for NODE_ENV, hence our own variable
     */
    readonly environment: 'production' | 'development' | 'staging' | 'test';
    readonly PORT: number;
    readonly domains: string[];
};

/**
 * The environment that is available everywhere: frontend, backend and shared
 */
export type RendererEnvironment = {
    /**
     * We'll map the value of NODE_ENV to the corresponsing value. But staging value isn't valid for NODE_ENV, hence our own variable
     */
    readonly environment: 'production' | 'development' | 'staging' | 'test';
    readonly PORT: number;
    readonly CACHE_PATH: string;

    // Communication with other internal services
    readonly INTERNAL_SECRET_KEY: string;

    /**
     * Extra keys that are also accepted when verifying internal signatures, so multiple
     * platforms (each with their own INTERNAL_SECRET_KEY) can share one renderer.
     */
    readonly EXTRA_INTERNAL_SECRET_KEYS?: string[];
    readonly translationNamespace: string;
    readonly platformName: string;

    /**
     * Overrides the source URL for the trusted IP whitelist that guards the /prerender endpoint
     * (see TrustedIPWhitelist). The list is a plain-text file with one entry per line, each being
     * a single IP, a CIDR range or a "start-end" range (IPv4 and IPv6 supported); it's cached
     * locally so a transient fetch outage doesn't drop the whitelist.
     *
     * In production and staging a built-in default URL is used when this is unset, so whitelisting
     * is on by default there. In local development and tests it's off unless this is set.
     */
    readonly PRERENDER_IP_WHITELIST_URL?: string;

    /**
     * IP addresses of our own web servers that serve the dashboard, registration and webshop
     * frontends, custom domains included. Each entry is a single IP, a CIDR range or a "start-end"
     * range (IPv4 and IPv6). The /prerender endpoint only returns a page when one of these servers
     * answered it, so list every address the renderer can reach them on: public IPv4 and IPv6,
     * floating IPs, and private addresses if traffic is routed internally.
     *
     * Prerendering is disabled while this is unset or empty, except in development where
     * loopback is the default.
     */
    readonly PRERENDER_ALLOWED_SERVER_IPS?: string[];

    readonly HEALTH_ACCESS_KEY?: string;
};

/**
 * The environment that is available everywhere: frontend, backend and shared
 */
export type BackupEnvironment = {
    /**
     * We'll map the value of NODE_ENV to the corresponsing value. But staging value isn't valid for NODE_ENV, hence our own variable
     */
    readonly environment: 'production' | 'development' | 'staging' | 'test';
    readonly PORT: number;

    // Database to backup
    readonly DB_HOST: string;
    readonly DB_DATABASE: string;
    readonly DB_USER: string;
    readonly DB_PASS: string;
    readonly CRONS_DISABLED?: boolean;

    readonly keyFingerprint: string;
    readonly objectStoragePath: string;
    readonly localBackupFolder: string;

    readonly SPACES_ENDPOINT: string;
    readonly SPACES_BUCKET: string;
    readonly SPACES_KEY: string;
    readonly SPACES_SECRET: string;
    readonly AWS_REGION: 'eu-west-1' | string; // TODO: add others
    readonly MINIMUM_BACKUP_SIZE?: number; // Expected size (in bytes) of database backup, to detect broken backups

    readonly IS_REPLICA?: boolean; // Whether this is a replica server and health checks should also check replica health

    readonly HEALTH_ACCESS_KEY?: string; // Optional for a little bit of extra security (the health endpoint does not expose any sensitive information)
};

export type FrontendEnvironment = SharedEnvironment & FrontendSpecificEnvironment;
