import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { BriefcaseBusiness, CheckCircle2, Clock3, MailCheck, ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/cloud-sync";
import { invitationState, portalRoleLabel, type PortalRole } from "@/lib/employer";
import { pageHead } from "@/lib/page-head";

export const Route = createFileRoute("/invite/$token")({
  head: () => ({
    ...pageHead("Your Invitation", "Accept a ClearPath Work Passport invitation and begin your assigned onboarding journey."),
    meta: [...pageHead("Your Invitation", "Accept a ClearPath Work Passport invitation and begin your assigned onboarding journey.").meta, { name: "robots", content: "noindex" }],
  }),
  component: InvitationPage,
});

interface InvitationDetails {
  job_title: string;
  access_role: PortalRole;
  status: string;
  expires_at: string;
}

function InvitationPage() {
  const { token } = Route.useParams();
  const { user, loading: authLoading, refreshRoles } = useAuth();
  const [details, setDetails] = useState<InvitationDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accepted, setAccepted] = useState<InvitationDetails | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void supabase.rpc("invitation_details", { _token: token }).then(({ data, error: loadError }) => {
      if (!active) return;
      setDetails(data?.[0] ?? null);
      setError(loadError ? "We couldn't load this invitation. Check the link and try again." : null);
      setLoading(false);
    });
    return () => { active = false; };
  }, [token]);

  async function accept() {
    setBusy(true);
    setError(null);
    const { data, error: acceptError } = await supabase.rpc("accept_invitation", { _token: token });
    if (acceptError || !data?.[0]) {
      setError(acceptError?.message ?? "This invitation could not be accepted. Ask the employer for a new link.");
      setBusy(false);
      return;
    }
    const acceptedDetails = { ...details, ...data[0] } as InvitationDetails;
    setAccepted(acceptedDetails);
    await refreshRoles();
    setBusy(false);
  }

  const state = details ? invitationState(details) : null;
  const destination = accepted?.access_role === "employer" ? "/employer" : "/onboarding";

  return (
    <AppShell>
      <div className="mx-auto max-w-2xl">
        <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
          <div className="border-b bg-secondary/60 p-6 sm:p-8">
            <MailCheck className="h-9 w-9 text-primary" aria-hidden="true" />
            <p className="mt-5 text-xs font-semibold uppercase tracking-[0.14em] text-primary">ClearPath invitation</p>
            <h1 className="mt-2 font-display text-3xl font-bold">Your next step starts here</h1>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">An employer has invited you to join their onboarding workspace. Review the assignment below before accepting.</p>
          </div>
          <div className="p-6 sm:p-8">
            {(loading || authLoading) && <p className="text-sm text-muted-foreground">Loading your invitation…</p>}
            {!loading && !details && !accepted && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-4 text-sm">This invitation link is invalid. Ask the employer to send you a new one.</p>}
            {details && !accepted && (
              <div className="space-y-5">
                <dl className="grid gap-4 sm:grid-cols-2">
                  <div className="rounded-lg border p-4"><dt className="flex items-center gap-2 text-xs text-muted-foreground"><BriefcaseBusiness className="h-4 w-4" />Assigned role</dt><dd className="mt-2 font-display text-lg font-semibold">{details.job_title}</dd></div>
                  <div className="rounded-lg border p-4"><dt className="flex items-center gap-2 text-xs text-muted-foreground"><ShieldCheck className="h-4 w-4" />Portal access</dt><dd className="mt-2 text-sm font-medium">{portalRoleLabel(details.access_role)}</dd></div>
                </dl>
                <p className="flex items-center gap-2 text-xs text-muted-foreground"><Clock3 className="h-4 w-4" />Invitation expires {new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(details.expires_at))}</p>
                {state === "pending" && !user && (
                  <div className="rounded-lg bg-muted p-4"><p className="text-sm">Sign in or create an account with the email address that received this invitation.</p><Button className="mt-4" asChild><Link to="/auth" search={{ redirect: `/invite/${token}` }}>Sign in to accept</Link></Button></div>
                )}
                {state === "pending" && user && <div><p className="mb-3 text-sm text-muted-foreground">Accepting as <strong className="text-foreground">{user.email}</strong></p><Button onClick={accept} disabled={busy}>{busy ? "Accepting invitation…" : "Accept invitation"}</Button></div>}
                {state === "expired" && <p role="alert" className="rounded-md border border-warning/40 bg-warning/10 p-4 text-sm">This invitation has expired. Ask the employer for a new link.</p>}
                {state === "revoked" && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-4 text-sm">This invitation was revoked. Contact the employer if you think this is a mistake.</p>}
                {state === "accepted" && <p className="rounded-md border bg-muted p-4 text-sm">This invitation has already been accepted. Sign in with the invited account to continue.</p>}
              </div>
            )}
            {accepted && (
              <div role="status" className="rounded-lg border border-success/40 bg-success/10 p-5">
                <CheckCircle2 className="h-7 w-7 text-success" />
                <h2 className="mt-3 font-display text-xl font-semibold">Invitation accepted</h2>
                <p className="mt-2 text-sm text-muted-foreground">Your {accepted.job_title} assignment is ready. Continue to {accepted.access_role === "employer" ? "the employer portal" : "your candidate onboarding"}.</p>
                <Button className="mt-5" asChild><Link to={destination}>Continue</Link></Button>
              </div>
            )}
            {error && <p role="alert" className="mt-4 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
          </div>
        </div>
        <p className="mt-4 text-center text-xs leading-relaxed text-muted-foreground">Only accept invitations you recognise. Never share your password or identity documents through an invitation link.</p>
      </div>
    </AppShell>
  );
}
