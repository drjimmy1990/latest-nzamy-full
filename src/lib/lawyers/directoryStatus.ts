/**
 * The public lawyer directory — owner q٦٥ (batch l27, 6 Dec 2026): «أغلقوا
 * الصفحتين العامتين للزائر/العميل مؤقتاً برسالة واضحة أن الدليل العام قيد
 * التجهيز». While this is false:
 *   - /dashboard/client/find-lawyer renders the closed screen (its directory
 *     stays in the file, behind the switch);
 *   - /lawyers/browse renders the closed screen (noindex) instead of
 *     redirecting, and the sitemap leaves it out.
 * A lawyer's own profile link, /lawyers/[slug], stays open and is not read
 * from here (its own DIRECTORY_OPEN decides only where its «back» goes).
 *
 * Pure (node --test).
 */
export const PUBLIC_LAWYER_DIRECTORY_OPEN: boolean = false;

export const LAWYER_DIRECTORY_CLOSED_TITLE_AR = "دليل المحامين قيد التجهيز";
export const LAWYER_DIRECTORY_CLOSED_DESCRIPTION_AR =
  "نُجهّز دليل المحامين العام ليُفتح قريباً. يمكنك الآن طلب الخدمة التي تحتاجها، فيتولاها فريق نظامي مع محامٍ مختص؛ وإن شاركك محامٍ رابط ملفه الشخصي فافتحه واحجز منه مباشرة.";
