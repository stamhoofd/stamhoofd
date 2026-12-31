/**
 * Crons register themselves with one of three helpers, depending on whose work they do:
 *
 * - registerTenantCron — work belonging to one tenant (its organizations, members, emails, balances)
 * - registerRootTenantCron — charging the tenants that name this one as their fees tenant
 * - registerCron — genuinely global: not attributable to a tenant
 *
 * The global ones are amazon-ses (bounces, complaints and replies arrive for every tenant at once),
 * clearExcelCache, mollie-refunds, mollie-chargebacks and delete-old-belcotax-api-logs (the log has no tenant).
 */
import './amazon-ses.js';
import './clearExcelCache.js';
import './endFunctionsOfUsersWithoutRegistration.js';
import './update-cached-balances.js';
import './cleanup-orphaned-cached-balances.js';
import './balance-emails.js';
import './email-backlog-metrics.js';
import './delete-old-email-drafts.js';
import './delete-expired-mfa-tokens.js';
import './delete-expired-impersonation-tokens.js';
import './delete-archived-data.js';
import './delete-old-email-addresses.js';
import './clear-old-audit-log-ips.js';
import './terminate-inactive-organizations.js';
import './replay-deletion-log.js';
import './delete-unused-uploaded-files.js';
import './delete-old-belcotax-api-logs.js';
import './belcotax-daily.js';
import './mollie-chargebacks.js';
import './mollie-refunds.js';
import './fake-settlements.js';
import './invoices.js';
import './service-fees.js';
import './members-fees.js';
import './credits.js';
import './stripe-invoices.js';
import './settlement-sync.js';
import './payment-backlog-metrics.js';
import './transfer-fees.js';
import './drip-emails.js';
import './update-organization-future-events.js';
