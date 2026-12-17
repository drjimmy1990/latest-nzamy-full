/**
 * The four company features the server stores (business_profiles.metadata.features),
 * edited and saved in the console's «إدارة الشركات» tab (PATCH
 * /api/v1/admin/corporates) and shown read-only on /dashboard/admin/business.
 * The names are the ones «إدارة الشركات» prints.
 */
export const SERVER_COMPANY_FLAGS = ["hasSecondment", "hasLitigation", "hasMarketplace", "hasGovernance"] as const;
export type ServerCompanyFlag = (typeof SERVER_COMPANY_FLAGS)[number];

export const SERVER_COMPANY_FLAG_LABEL_AR: Readonly<Record<ServerCompanyFlag, string>> = Object.freeze({
  hasSecondment: "الانتداب والمحامون الخارجيون",
  hasLitigation: "الترافع والقضايا",
  hasMarketplace: "الوصول إلى سوق المهنيين",
  hasGovernance: "الحوكمة والامتثال",
});
