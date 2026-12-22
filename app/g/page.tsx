import { redirect } from "next/navigation";

export default function ShortGuestDashboardRedirect() {
  redirect("/dashboard/affectation");
}
