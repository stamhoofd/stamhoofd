import type { Platform } from '@stamhoofd/structures';
import { LoginMethod, LoginProviderType } from '@stamhoofd/structures';
import type { UserAccount } from '@stamhoofd/structures/users/UserAccount.js';

/**
 * The names of the ways this account can sign in, as configured on the platform (e.g. the name of the SSO provider).
 */
export function getLoginMethodNames(account: UserAccount, platform: Platform, options: { includePassword: boolean }): string[] {
    const names: string[] = [];

    if (options.includePassword && account.user.hasPassword) {
        names.push($t('%HK'));
    }

    for (const provider of account.loginProviders) {
        switch (provider) {
            case LoginProviderType.SSO:
                names.push(platform.config.loginMethods.get(LoginMethod.SSO)?.shortName || 'SSO');
                break;
            case LoginProviderType.Google:
                names.push(platform.config.loginMethods.get(LoginMethod.Google)?.shortName || 'Google');
                break;
        }
    }

    return names;
}
