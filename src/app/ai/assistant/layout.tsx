import { Metadata } from "next";

export const metadata: Metadata = {
  // l28 Track M item A (owner ٩): the quick question and the advanced assistant are one page,
  // «المستشار القانوني الذكي» (was «المساعد المتقدم», N06-23).
  title: "المستشار القانوني الذكي — نظامي",
  description: "المستشار القانوني الذكي في نظامي: سؤال سريع بإجابة مختصرة، أو محادثة تحليلية تستوضح الوقائع، مبنية على نصوص الأنظمة ومبادئ القضاء في مكتبة نظامي.",
};

export default function AssistantLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
