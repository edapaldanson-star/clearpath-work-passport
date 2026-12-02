import { isValidEmail } from "@/lib/compliance";

export type PortalRole = "candidate" | "employer";
export type InvitationState = "pending" | "accepted" | "revoked" | "expired";

export interface InvitationLike {
  status: string;
  expires_at: string;
}

export function validateInvitation(email: string, jobTitle: string): string | null {
  if (!isValidEmail(email)) return "Enter a valid email address for the person you want to invite.";
  const title = jobTitle.trim();
  if (title.length < 2) return "Enter the job title or role for this invitation.";
  if (title.length > 100) return "Keep the job title under 100 characters.";
  return null;
}

export function invitationState(invitation: InvitationLike, now = new Date()): InvitationState {
  if (invitation.status === "accepted") return "accepted";
  if (invitation.status === "revoked") return "revoked";
  if (new Date(invitation.expires_at).getTime() <= now.getTime()) return "expired";
  return "pending";
}

export function invitationLink(origin: string, token: string): string {
  return new URL(`/invite/${encodeURIComponent(token)}`, origin).toString();
}

export function portalRoleLabel(role: PortalRole): string {
  return role === "employer" ? "Employer — review all dossiers" : "Candidate — own dossier only";
}
