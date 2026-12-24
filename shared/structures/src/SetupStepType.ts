export enum SetupStepType {
    Responsibilities = 'Functions',
    ResponsibilityPermissions = 'ResponsibilityPermissions',
    Companies = 'Companies',
    Groups = 'Groups',
    Premises = 'Premises',
    Emails = 'Emails',
    Payment = 'Payment',
    Registrations = 'Registrations',
}

/**
 * The platform decides when its organizations get the step to review the permissions of their responsibilities.
 */
export const responsibilityPermissionsStepFeatureFlag = 'responsibility-permissions-setup-step';

export function getSetupStepName(step: SetupStepType) {
    switch (step) {
        case SetupStepType.Responsibilities:
            return $t('%14U');
        case SetupStepType.ResponsibilityPermissions:
            return $t('toegangsrechten van functies');
        case SetupStepType.Companies:
            return $t('%14V');
        case SetupStepType.Groups:
            return $t('%14W');
        case SetupStepType.Premises:
            return $t('%14X');
        case SetupStepType.Emails:
            return $t('%nI');
        case SetupStepType.Payment:
            return $t('%nJ');
        case SetupStepType.Registrations:
            return $t('%14Y');
    }
}
