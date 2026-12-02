import { createFileRoute, Link } from "@tanstack/react-router";
import { AppShell } from "@/components/AppShell";
import { EmployerPortal } from "@/components/EmployerPortal";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/cloud-sync";
import { pageHead } from "@/lib/page-head";

export const Route = createFileRoute("/_authenticated/employer")({
  head: () => pageHead("Employer Portal", "Invite candidates, assign job titles and portal access, and review every compliance dossier in ClearPath Work Passport."),
  component: Employer,
});

function Employer() {
  const { isEmployer, loading, user } = useAuth();
  if (loading) return <AppShell><p className="text-muted-foreground">Loading your employer workspace…</p></AppShell>;
  if (!isEmployer || !user) return <AppShell><div className="mx-auto max-w-lg rounded-lg border bg-card p-6"><h1 className="font-display text-2xl font-semibold">Employer access required</h1><p className="mt-2 text-sm text-muted-foreground">{user?.email} is signed in as a candidate. Employer invitations and review are limited to approved employer accounts.</p><Button className="mt-4" asChild><Link to="/onboarding">Go to my onboarding file</Link></Button></div></AppShell>;
  return <EmployerPortal reviewer={user.email ?? "Employer"} userId={user.id} />;
}
