import { describe, expect, it } from "vitest";
import { invitationLink, invitationState, validateInvitation } from "./employer";
import { blankCandidate } from "./compliance";
import { filterCandidates } from "./privacy";

describe("employer invitations", () => {
  it("requires a valid email and a job title", () => {
    expect(validateInvitation("not-an-email", "Driver")).toMatch(/valid email/);
    expect(validateInvitation("candidate@example.com", " ")).toMatch(/job title/);
    expect(validateInvitation("candidate@example.com", "Driver")).toBeNull();
  });

  it("expires pending invitations at their expiry time", () => {
    const now = new Date("2026-12-02T12:00:00Z");
    expect(invitationState({ status: "pending", expires_at: "2026-12-02T11:59:59Z" }, now)).toBe("expired");
    expect(invitationState({ status: "pending", expires_at: "2026-12-02T12:00:01Z" }, now)).toBe("pending");
  });

  it("does not reopen accepted or revoked invitations after expiry", () => {
    const now = new Date("2026-12-09T12:00:00Z");
    expect(invitationState({ status: "accepted", expires_at: "2026-12-02T12:00:00Z" }, now)).toBe("accepted");
    expect(invitationState({ status: "revoked", expires_at: "2026-12-02T12:00:00Z" }, now)).toBe("revoked");
  });

  it("builds a same-origin invitation link", () => {
    expect(invitationLink("https://clearpath.example", "abc123")).toBe("https://clearpath.example/invite/abc123");
  });

  it("includes drafts only in the all-dossier employer directory", () => {
    const draft = blankCandidate();
    draft.review.status = "draft";
    expect(filterCandidates([draft], "", "all", "all", false)).toHaveLength(0);
    expect(filterCandidates([draft], "", "all", "all", true)).toHaveLength(1);
  });
});
