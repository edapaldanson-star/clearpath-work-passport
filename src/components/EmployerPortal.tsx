import { Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { BriefcaseBusiness, Check, ChevronRight, CircleAlert, Copy, FileCheck2, Files, MailPlus, Search, UserCheck, Users, X } from "lucide-react";
import { AppShell, StatusPill } from "@/components/AppShell";
import { Tracker } from "@/components/Tracker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import type { Tables, TablesUpdate } from "@/integrations/supabase/types";
import { useAuth } from "@/lib/cloud-sync";
import { actions, useStore, DOC_LABELS, WORK_BASIS, progressPct, stageStatus, type Candidate, type ReviewStatus } from "@/lib/compliance";
import { invitationLink, invitationState, portalRoleLabel, validateInvitation, type PortalRole } from "@/lib/employer";
import { filterCandidates } from "@/lib/privacy";
import { cn } from "@/lib/utils";

type Invitation = Tables<"invitations">;
type PortalTab = "overview" | "invitations" | "dossiers";

const dateTime = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });
const candidateName = (c: Candidate) => c.identity.extracted?.fullName.trim() || "Unnamed candidate";

function ReviewBadge({ status }: { status: ReviewStatus }) {
  return <Badge variant="outline" className={cn("capitalize", status === "approved" && "border-success/40 bg-success/10 text-success", status === "rejected" && "border-destructive/40 bg-destructive/10 text-destructive", status === "submitted" && "border-warning/40 bg-warning/10 text-accent-foreground")}>{status}</Badge>;
}

function InvitationBadge({ invitation }: { invitation: Invitation }) {
  const state = invitationState(invitation);
  return <Badge variant="outline" className={cn("capitalize", state === "accepted" && "border-success/40 bg-success/10 text-success", state === "revoked" && "border-destructive/40 bg-destructive/10 text-destructive", state === "expired" && "border-warning/40 bg-warning/10 text-accent-foreground")}>{state}</Badge>;
}

export function EmployerPortal({ reviewer, userId }: { reviewer: string; userId: string }) {
  const { candidates } = useStore();
  const { dossierOwners } = useAuth();
  const [tab, setTab] = useState<PortalTab>("overview");
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [invitesLoading, setInvitesLoading] = useState(true);
  const [email, setEmail] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [accessRole, setAccessRole] = useState<PortalRole>("candidate");
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<Invitation | null>(null);

  const loadInvitations = useCallback(async () => {
    setInvitesLoading(true);
    const { data, error: loadError } = await supabase.from("invitations").select("*").order("created_at", { ascending: false });
    if (loadError) setError("Invitations couldn't be loaded. Check your connection and try again.");
    else setInvitations(data ?? []);
    setInvitesLoading(false);
  }, []);

  useEffect(() => { void loadInvitations(); }, [loadInvitations]);

  async function createInvitation(event: FormEvent) {
    event.preventDefault();
    setNotice(null);
    setCreated(null);
    const validation = validateInvitation(email, jobTitle);
    if (validation) { setError(validation); return; }
    setBusy(true);
    setError(null);
    const { data, error: createError } = await supabase.from("invitations").insert({ invited_email: email, job_title: jobTitle, access_role: accessRole, invited_by: userId }).select().single();
    if (createError || !data) {
      setError(createError?.message ?? "The invitation couldn't be created. Please try again.");
    } else {
      setInvitations((current) => [data, ...current]);
      setCreated(data);
      setNotice(`Invitation for ${data.invited_email} is ready. Copy the secure link and send it to them.`);
      setEmail("");
      setJobTitle("");
      setAccessRole("candidate");
    }
    setBusy(false);
  }

  async function updateInvitation(invitation: Invitation, changes: TablesUpdate<"invitations">) {
    setBusyId(invitation.id);
    setError(null);
    setNotice(null);
    const { data, error: updateError } = await supabase.from("invitations").update(changes).eq("id", invitation.id).select().single();
    if (updateError || !data) setError(updateError?.message ?? "The invitation couldn't be updated. Please try again.");
    else {
      setInvitations((current) => current.map((item) => item.id === data.id ? data : item));
      setNotice(changes.status === "revoked" ? `Invitation for ${data.invited_email} revoked.` : `Invitation for ${data.invited_email} updated.`);
    }
    setBusyId(null);
  }

  async function copyInvitation(invitation: Invitation) {
    const link = invitationLink(window.location.origin, invitation.token);
    try {
      await navigator.clipboard.writeText(link);
      setNotice(`Invitation link copied for ${invitation.invited_email}.`);
      setError(null);
    } catch {
      setError("Your browser couldn't copy the link. Select the invitation link below and copy it manually.");
    }
  }

  const activeInvites = invitations.filter((item) => invitationState(item) === "pending").length;
  const awaiting = candidates.filter((item) => item.review.status === "submitted").length;
  const ready = candidates.filter((item) => stageStatus(item).ready).length;
  const roleFor = (candidate: Candidate) => {
    const owner = dossierOwners[candidate.id];
    return invitations.find((item) => item.status === "accepted" && item.accepted_by === owner)?.job_title;
  };

  return (
    <AppShell wide>
      <div className="mx-auto max-w-7xl px-5 py-8 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">Employer workspace</p><h1 className="mt-2 font-display text-3xl font-bold sm:text-4xl">People, invitations & compliance</h1><p className="mt-2 max-w-2xl text-sm text-muted-foreground">Bring candidates into your workspace, assign their role and follow every dossier from draft to decision.</p></div>
          <Button onClick={() => setTab("invitations")}><MailPlus />Invite candidate</Button>
        </div>

        <Tabs value={tab} onValueChange={(value) => setTab(value as PortalTab)} className="mt-8">
          <TabsList className="grid h-auto w-full grid-cols-3 sm:inline-flex sm:w-auto"><TabsTrigger value="overview">Overview</TabsTrigger><TabsTrigger value="invitations">Invitations{activeInvites > 0 && <span className="ml-1 rounded-full bg-secondary px-1.5 text-xs text-secondary-foreground">{activeInvites}</span>}</TabsTrigger><TabsTrigger value="dossiers">All dossiers</TabsTrigger></TabsList>

          <TabsContent value="overview" className="mt-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[{ label: "All dossiers", value: candidates.length, icon: Files }, { label: "Awaiting review", value: awaiting, icon: CircleAlert }, { label: "Ready to work", value: ready, icon: UserCheck }, { label: "Active invitations", value: activeInvites, icon: MailPlus }].map(({ label, value, icon: Icon }) => <button key={label} onClick={() => setTab(label === "Active invitations" ? "invitations" : "dossiers")} className="rounded-lg border bg-card p-5 text-left transition-colors hover:border-primary"><Icon className="h-5 w-5 text-primary" /><p className="mt-5 font-display text-3xl font-bold">{value}</p><p className="mt-1 text-sm text-muted-foreground">{label}</p></button>)}
            </div>
            <div className="mt-6 grid gap-6 lg:grid-cols-[1.5fr_1fr]">
              <section className="rounded-lg border bg-card p-5"><div className="flex items-center justify-between gap-3"><h2 className="font-display text-lg font-semibold">Recent dossiers</h2><Button variant="ghost" size="sm" onClick={() => setTab("dossiers")}>View all<ChevronRight /></Button></div><div className="mt-4 divide-y">{candidates.slice(0, 4).map((candidate) => <button key={candidate.id} onClick={() => setTab("dossiers")} className="flex w-full items-center justify-between gap-3 py-3 text-left"><div className="min-w-0"><p className="truncate text-sm font-medium">{candidateName(candidate)}</p><p className="mt-0.5 truncate text-xs text-muted-foreground">{roleFor(candidate) ?? (candidate.identity.docType ? DOC_LABELS[candidate.identity.docType] : "Role not yet assigned")}</p></div><ReviewBadge status={candidate.review.status} /></button>)}{candidates.length === 0 && <p className="py-6 text-sm text-muted-foreground">No dossiers yet. Invite your first candidate to get started.</p>}</div></section>
              <section className="rounded-lg border bg-secondary/50 p-5"><BriefcaseBusiness className="h-6 w-6 text-primary" /><h2 className="mt-4 font-display text-lg font-semibold">Start with an invitation</h2><p className="mt-2 text-sm leading-relaxed text-muted-foreground">Set the candidate's job title and portal access. They'll sign in with the invited email before opening their onboarding file.</p><Button variant="secondary" className="mt-5" onClick={() => setTab("invitations")}>Create invitation</Button><p className="mt-5 border-t pt-4 text-xs leading-relaxed text-muted-foreground">Employer access lets someone review every dossier. Only grant it to trusted hiring-team members.</p></section>
            </div>
          </TabsContent>

          <TabsContent value="invitations" className="mt-6">
            <div className="grid items-start gap-6 lg:grid-cols-[360px_1fr]">
              <form onSubmit={createInvitation} className="rounded-lg border bg-card p-5">
                <h2 className="font-display text-xl font-semibold">Invite someone</h2><p className="mt-1 text-sm text-muted-foreground">Create a secure link that expires in seven days.</p>
                <div className="mt-5 grid gap-4">
                  <div className="grid gap-2"><Label htmlFor="invite-email">Email address</Label><Input id="invite-email" type="email" autoComplete="off" placeholder="candidate@example.com" value={email} onChange={(event) => setEmail(event.target.value)} required /></div>
                  <div className="grid gap-2"><Label htmlFor="invite-job">Job title</Label><Input id="invite-job" placeholder="e.g. Community health worker" value={jobTitle} onChange={(event) => setJobTitle(event.target.value)} maxLength={100} required /></div>
                  <div className="grid gap-2"><Label>Portal access</Label><Select value={accessRole} onValueChange={(value) => setAccessRole(value as PortalRole)}><SelectTrigger aria-label="Portal access"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="candidate">Candidate — own dossier only</SelectItem><SelectItem value="employer">Employer — review all dossiers</SelectItem></SelectContent></Select><p className="text-xs text-muted-foreground">{accessRole === "employer" ? "Only choose this for a trusted member of your hiring team." : "The person can create and manage their own onboarding dossier."}</p></div>
                  <Button type="submit" disabled={busy}>{busy ? "Creating invitation…" : "Create invitation link"}</Button>
                </div>
              </form>
              <section className="min-w-0">
                <div className="flex items-center justify-between gap-3"><h2 className="font-display text-xl font-semibold">Invitation directory</h2><Button variant="ghost" size="sm" onClick={() => void loadInvitations()}>Refresh</Button></div>
                {(notice || error) && <div role={error ? "alert" : "status"} className={cn("mt-4 rounded-md border p-3 text-sm", error ? "border-destructive/40 bg-destructive/10 text-destructive" : "border-success/40 bg-success/10")}>{error ?? notice}</div>}
                {created && <div className="mt-4 rounded-lg border border-primary/30 bg-secondary/40 p-4"><Label htmlFor="new-invite-link">New invitation link</Label><div className="mt-2 flex gap-2"><Input id="new-invite-link" readOnly value={invitationLink(window.location.origin, created.token)} onFocus={(event) => event.target.select()} /><Button type="button" variant="secondary" onClick={() => void copyInvitation(created)}><Copy />Copy</Button></div></div>}
                {invitesLoading ? <p className="mt-5 text-sm text-muted-foreground">Loading invitations…</p> : <div className="mt-4 space-y-3">{invitations.map((invitation) => { const state = invitationState(invitation); const editable = state === "pending"; return <article key={invitation.id} className="rounded-lg border bg-card p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><p className="break-all text-sm font-medium">{invitation.invited_email}</p><p className="mt-1 text-xs text-muted-foreground">Created {dateTime.format(new Date(invitation.created_at))}</p></div><InvitationBadge invitation={invitation} /></div><div className="mt-4 grid gap-3 sm:grid-cols-2"><div className="grid gap-1"><Label htmlFor={`job-${invitation.id}`} className="text-xs">Job title</Label><Input id={`job-${invitation.id}`} defaultValue={invitation.job_title} disabled={!editable || busyId === invitation.id} maxLength={100} onBlur={(event) => { const value = event.target.value.trim(); if (editable && value && value !== invitation.job_title) void updateInvitation(invitation, { job_title: value }); }} /></div><div className="grid gap-1"><Label className="text-xs">Portal access</Label><Select value={invitation.access_role} disabled={!editable || busyId === invitation.id} onValueChange={(value) => void updateInvitation(invitation, { access_role: value as PortalRole })}><SelectTrigger aria-label={`Portal access for ${invitation.invited_email}`}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="candidate">Candidate</SelectItem><SelectItem value="employer">Employer</SelectItem></SelectContent></Select></div></div><p className="mt-3 text-xs text-muted-foreground">{portalRoleLabel(invitation.access_role)} · {state === "pending" ? `Expires ${dateTime.format(new Date(invitation.expires_at))}` : state === "accepted" && invitation.accepted_at ? `Accepted ${dateTime.format(new Date(invitation.accepted_at))}` : state === "expired" ? "Ask this person if they still need access, then create a new invitation." : "This link can no longer be used."}</p>{editable && <div className="mt-4 flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => void copyInvitation(invitation)}><Copy />Copy link</Button><Button size="sm" variant="ghost" className="text-destructive" disabled={busyId === invitation.id} onClick={() => { if (window.confirm(`Revoke the invitation for ${invitation.invited_email}?`)) void updateInvitation(invitation, { status: "revoked" }); }}><X />Revoke</Button></div>}</article>; })}{invitations.length === 0 && <div className="rounded-lg border border-dashed p-8 text-center"><MailPlus className="mx-auto h-7 w-7 text-muted-foreground" /><p className="mt-3 text-sm font-medium">No invitations yet</p><p className="mt-1 text-sm text-muted-foreground">Use the form to invite your first candidate.</p></div>}</div>}
              </section>
            </div>
          </TabsContent>

          <TabsContent value="dossiers" className="mt-6"><DossierDirectory candidates={candidates} reviewer={reviewer} roleFor={roleFor} /></TabsContent>
        </Tabs>
      </div>
    </AppShell>
  );
}

function DossierDirectory({ candidates, reviewer, roleFor }: { candidates: Candidate[]; reviewer: string; roleFor: (candidate: Candidate) => string | undefined }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<ReviewStatus | "all">("all");
  const [docType, setDocType] = useState("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const filtered = useMemo(() => filterCandidates(candidates, query, status, docType, true), [candidates, query, status, docType]);
  const selected = filtered.find((item) => item.id === selectedId) ?? filtered[0];

  return (
    <div>
      <div className="grid gap-3 rounded-lg border bg-card p-4 md:grid-cols-[1fr_190px_220px]"><div className="relative"><Label htmlFor="dossier-search" className="sr-only">Search dossiers</Label><Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-muted-foreground" /><Input id="dossier-search" className="pl-9" placeholder="Search name or dossier ID" value={query} onChange={(event) => setQuery(event.target.value)} /></div><div><Label htmlFor="status-filter" className="sr-only">Filter by status</Label><select id="status-filter" className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm" value={status} onChange={(event) => setStatus(event.target.value as ReviewStatus | "all")}><option value="all">All statuses</option><option value="draft">Draft</option><option value="submitted">Submitted</option><option value="approved">Approved</option><option value="rejected">Rejected</option></select></div><div><Label htmlFor="document-filter" className="sr-only">Filter by document</Label><select id="document-filter" className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm" value={docType} onChange={(event) => setDocType(event.target.value)}><option value="all">All document types</option>{Object.entries(DOC_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div></div>
      <p className="mt-3 text-xs text-muted-foreground">Showing {filtered.length} of {candidates.length} dossiers, including drafts. Private identifiers stay out of this directory.</p>
      {filtered.length === 0 ? <div className="mt-5 rounded-lg border border-dashed p-10 text-center"><Files className="mx-auto h-8 w-8 text-muted-foreground" /><p className="mt-3 text-sm font-medium">No matching dossiers</p><p className="mt-1 text-sm text-muted-foreground">Try a different search or clear the filters.</p></div> : <div className="mt-5 grid items-start gap-5 lg:grid-cols-[320px_1fr]"><div className="space-y-2">{filtered.map((candidate) => <button key={candidate.id} onClick={() => setSelectedId(candidate.id)} className={cn("w-full rounded-lg border bg-card p-4 text-left", selected?.id === candidate.id && "border-primary ring-2 ring-primary/20")}><div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="truncate text-sm font-medium">{candidateName(candidate)}</p><p className="mt-1 truncate text-xs text-muted-foreground">{roleFor(candidate) ?? candidate.id}</p></div><ReviewBadge status={candidate.review.status} /></div><div className="mt-3 h-1.5 rounded bg-muted"><div className="h-full rounded bg-primary" style={{ width: `${progressPct(candidate)}%` }} /></div><p className="mt-2 text-xs text-muted-foreground">{candidate.identity.docType ? DOC_LABELS[candidate.identity.docType] : "Document not selected"}</p></button>)}</div>{selected && <ReviewPanel key={selected.id} candidate={selected} reviewer={reviewer} role={roleFor(selected)} />}</div>}
    </div>
  );
}

function ReviewPanel({ candidate: c, reviewer, role }: { candidate: Candidate; reviewer: string; role: string | undefined }) {
  const [note, setNote] = useState("");
  function decide(status: "approved" | "rejected") {
    actions.update(c.id, (item) => { item.review = { status, reviewer, note }; return item; }, { actor: reviewer, action: `Onboarding ${status}${note ? `: ${note}` : ""}` });
    setNote("");
  }
  return (
    <section className="min-w-0 space-y-5 rounded-lg border bg-card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-mono text-xs text-muted-foreground">{c.id}</p><h2 className="mt-1 font-display text-2xl font-semibold">{candidateName(c)}</h2><p className="mt-1 text-sm text-muted-foreground">{role ?? "No assigned job title"}{c.identity.docType ? ` · ${WORK_BASIS[c.identity.docType]}` : ""}</p></div><Button variant="outline" size="sm" asChild><Link to="/dossier/$id" params={{ id: c.id }}>Open audit dossier</Link></Button></div>
      <Tracker c={c} />
      <div className="grid gap-4 xl:grid-cols-3">
        <section className="rounded-md border p-3 text-sm"><h3 className="mb-2 font-semibold">Identity</h3><dl className="space-y-1 font-mono text-xs"><div>No: {c.identity.extracted?.docNumber ?? "—"}</div><div>DOB: {c.identity.extracted?.dob ?? "—"}</div><div>Nat: {c.identity.extracted?.nationality ?? "—"}</div><div>Exp: {c.identity.extracted?.expiry ?? "—"}</div></dl><div className="mt-2 space-y-1"><div>Authenticity <StatusPill status={c.identity.authenticity} /> {c.identity.authenticityScore ?? "—"}{c.identity.authenticityScore !== null && "%"}</div><div>Sanctions <StatusPill status={c.identity.sanctions} /></div><div>PEP <StatusPill status={c.identity.pep} /></div></div></section>
        <section className="rounded-md border p-3 text-sm"><h3 className="mb-2 font-semibold">Tax form</h3>{c.tax.residency === "resident" && <p>KRA PIN <span className="font-mono">{c.tax.kraPin}</span></p>}{c.tax.residency === "non_resident" && <div className="space-y-1"><p>W-8BEN · {c.tax.countryOfResidence}</p><p className="font-mono text-xs">TIN {c.tax.foreignTin || "—"}</p><p>Treaty claim: {c.tax.treatyClaim ? "Yes" : "No"}</p>{c.tax.w8SignedAt && <p className="italic">Signed: {c.tax.w8Signature}</p>}</div>}{!c.tax.residency && <p className="text-muted-foreground">Not provided</p>}</section>
        <section className="rounded-md border p-3 text-sm"><h3 className="mb-2 font-semibold">Payout</h3>{c.payout.rail === "mpesa" && <p>M-Pesa <span className="font-mono">{c.payout.mpesaPhone}</span><br />{c.payout.mpesaName}</p>}{c.payout.rail === "pesalink" && <p>{c.payout.bank}<br /><span className="font-mono">{c.payout.accountNumber} / {c.payout.branchCode}</span></p>}{c.payout.rail === "multicurrency" && <p>{c.payout.provider} {c.payout.currency}<br />{c.payout.email}</p>}{!c.payout.rail && <p className="text-muted-foreground">Not provided</p>}<div className="mt-2"><StatusPill status={c.payout.payoutVerified} labels={{ passed: "Demo verified" }} /></div></section>
      </div>
      <section className="rounded-md border bg-muted/40 p-3 text-sm"><h3 className="mb-1 flex items-center gap-2 font-semibold"><FileCheck2 className="h-4 w-4" />Engagement contract</h3><p className="text-muted-foreground">Fixed-term services agreement · Nairobi, Kenya · governed by the Employment Act 2007. Pay via {c.payout.rail ?? "—"}; PAYE / withholding per {c.tax.residency === "non_resident" ? "W-8BEN & non-resident rates" : "KRA iTax"}.</p></section>
      {c.review.status === "draft" && <p className="rounded-md bg-muted p-3 text-sm text-muted-foreground">This candidate is still preparing their file. You can view it, but review actions open after they submit.</p>}
      {c.review.status === "submitted" && <div className="space-y-2">{!stageStatus(c).documents && <p className="text-sm text-destructive">Identity checks are not all clear — manual verification required before approving.</p>}<Label htmlFor="review-note">Reviewer note</Label><Textarea id="review-note" placeholder="e.g. Class M permit reference" value={note} onChange={(event) => setNote(event.target.value)} /><div className="flex flex-wrap gap-2"><Button onClick={() => decide("approved")}><Check />Approve onboarding</Button><Button variant="destructive" onClick={() => decide("rejected")}>Reject</Button></div></div>}
      {(c.review.status === "approved" || c.review.status === "rejected") && <p className="text-sm">Decision: <strong className="capitalize">{c.review.status}</strong> by {c.review.reviewer}{c.review.note && ` — ${c.review.note}`}</p>}
    </section>
  );
}
