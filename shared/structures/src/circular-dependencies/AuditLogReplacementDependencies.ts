import { Country } from '@stamhoofd/types/Country';
import { Language } from '@stamhoofd/types/Language';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { AccessRightHelper } from '../AccessRight.js';
import { CountryHelper } from '../addresses/CountryDecoder.js';
import { AuditLogReplacementDependencies, registerAuditLogEnum } from '../AuditLogReplacement.js';
import { LanguageHelper } from '../Language.js';
import {
    BalanceItemRelationType,
    BalanceItemStatus,
    BalanceItemType,
    getBalanceItemRelationTypeName,
    getBalanceItemStatusName,
    getBalanceItemTypeName,
    getVATExcemptReasonName,
    VATExcemptReason,
} from '../BalanceItem.js';
import { STPackageType, STPackageTypeHelper } from '../billing/STPackage.js';
import { CompanyLegalForm, CompanyLegalFormHelper } from '../CompanyLegalForm.js';
import { DocumentStatus, DocumentStatusHelper } from '../Document.js';
import { EmailTemplate, EmailTemplateType } from '../email/EmailTemplate.js';
import {
    EventNotificationStatus,
    EventNotificationStatusHelper,
} from '../EventNotificationStatus.js';
import { GroupStatus, getGroupStatusName } from '../Group.js';
import { Gender, getGenderName } from '../members/Gender.js';
import { EncryptionKeyType, getEncryptionKeyTypeName } from '../EncryptionKey.js';
import { MFAMethodType, getMFAMethodTypeName } from '../MFA.js';
import { ParentType, ParentTypeHelper } from '../members/ParentType.js';
import { OrganizationType, OrganizationTypeHelper } from '../OrganizationType.js';
import { PaymentMethod, PaymentMethodHelper } from '../PaymentMethod.js';
import { PaymentStatus, PaymentStatusHelper } from '../PaymentStatus.js';
import { SetupStepType, getSetupStepName } from '../SetupStepType.js';
import { UmbrellaOrganization, UmbrellaOrganizationHelper } from '../UmbrellaOrganization.js';
import { OrderStatus, OrderStatusHelper } from '../webshops/Order.js';
import { CheckoutMethodType, CheckoutMethodTypeHelper } from '../webshops/WebshopMetaData.js';

registerAuditLogEnum('PaymentMethod', PaymentMethod, PaymentMethodHelper.getPluralName, {
    legacy: true,
});
registerAuditLogEnum('ParentType', ParentType, ParentTypeHelper.getName, { legacy: true });
registerAuditLogEnum('OrderStatus', OrderStatus, OrderStatusHelper.getName, { legacy: true });
registerAuditLogEnum('DocumentStatus', DocumentStatus, DocumentStatusHelper.getName, {
    legacy: true,
});
registerAuditLogEnum('AccessRight', AccessRight, AccessRightHelper.getName, { legacy: true });
registerAuditLogEnum('CheckoutMethodType', CheckoutMethodType, CheckoutMethodTypeHelper.getName, {
    legacy: true,
});
registerAuditLogEnum('Country', Country, CountryHelper.getName, { legacy: true });
registerAuditLogEnum(
    'OrganizationType',
    OrganizationType,
    (key: OrganizationType) => OrganizationTypeHelper.getName(key),
    { legacy: true },
);
registerAuditLogEnum('PaymentStatus', PaymentStatus, PaymentStatusHelper.getName, { legacy: true });
registerAuditLogEnum(
    'UmbrellaOrganization',
    UmbrellaOrganization,
    UmbrellaOrganizationHelper.getName,
    { legacy: true },
);
registerAuditLogEnum('STPackageType', STPackageType, STPackageTypeHelper.getName, { legacy: true });
registerAuditLogEnum('GroupStatus', GroupStatus, getGroupStatusName, { legacy: true });
registerAuditLogEnum('Gender', Gender, getGenderName, { legacy: true });
registerAuditLogEnum('SetupStepType', SetupStepType, getSetupStepName, { legacy: true });
registerAuditLogEnum('EmailTemplateType', EmailTemplateType, EmailTemplate.getTypeTitle, {
    legacy: true,
});
registerAuditLogEnum(
    'EventNotificationStatus',
    EventNotificationStatus,
    EventNotificationStatusHelper.getName,
);
// The names in another country only differ slightly, and the audit log doesn't know the country
registerAuditLogEnum('CompanyLegalForm', CompanyLegalForm, (form: CompanyLegalForm) =>
    CompanyLegalFormHelper.getName(form, Country.Belgium),
);
registerAuditLogEnum('Language', Language, LanguageHelper.getName);
registerAuditLogEnum('MFAMethodType', MFAMethodType, getMFAMethodTypeName);
registerAuditLogEnum('EncryptionKeyType', EncryptionKeyType, getEncryptionKeyTypeName);
registerAuditLogEnum('BalanceItemStatus', BalanceItemStatus, getBalanceItemStatusName);
registerAuditLogEnum('BalanceItemType', BalanceItemType, getBalanceItemTypeName);
registerAuditLogEnum(
    'BalanceItemRelationType',
    BalanceItemRelationType,
    getBalanceItemRelationTypeName,
);
registerAuditLogEnum('VATExcemptReason', VATExcemptReason, getVATExcemptReasonName);

// AuditLogReplacementDependencies.uuidToName is deliberately not registered here: resolving a uuid
// to a name needs a platform, and this module runs on import of @stamhoofd/structures, where there
// is none. The api and the frontend each register a resolver bound to their own platform instead.
