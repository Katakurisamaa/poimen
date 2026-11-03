import { FeedbackProvider } from "@/components/experience/FeedbackProvider";

export default function FamilyServiceLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <FeedbackProvider>{children}</FeedbackProvider>;
}
