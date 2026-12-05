import { redirect } from "next/navigation";
import { getCurrentProfile, homePathFor } from "@/lib/auth";
import { getSwitches } from "@/lib/switches";
import { Welcome } from "@/components/onboarding/welcome";

// signed out: the splash (three slides) → "have you got an account?" (README 6.65); signed in: straight to your home
export default async function Home() {
  const profile = await getCurrentProfile();
  if (profile) redirect(homePathFor(profile.role));
  const sw = await getSwitches();
  return <Welcome gyms={sw.onsite && sw.gyms} />;
}
