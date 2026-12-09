import { describe, expect, it } from "vitest";
import type { ChangeRequest } from "@/features/profile";
import { allowsChanges, approvalResult, DECISION_API, historyTrail, isOpen, toApprovalRequest, toAssignmentApproval } from "./approvals";

const pending: ChangeRequest = {
  name: "DA-PCR-2026-0000069",
  da_id: "DA-6164518738",
  section: "Contact",
  status: "Pending Supervisor",
  can_decide: true,
  allowed_decisions: ["Approve", "Reject", "Request changes"],
  requested_by: "7a70036bdb810271173b277b3fb98fe4@iam.internal",
  reason: "Updated from My profile",
  changes: { mobile: { from: "0921562251", to: "0911000000" } },
  region: "ET12",
  zone: "ET1202",
  woreda: "ET120205",
  registry_sync_state: "Not sent",
  creation: "2026-11-03T18:40:00",
};

describe("toApprovalRequest", () => {
  it("maps a pending request to an open queue row with the change and the DA's Woreda", () => {
    const r = toApprovalRequest(pending, { ET120205: "Dima (Gm)" }, { "DA-6164518738": "QA Rakesh Test" });
    expect(r.id).toBe("DA-PCR-2026-0000069");
    expect(r.status).toBe("Awaiting verification");
    expect(isOpen(r)).toBe(true);
    expect(r.title).toBe("Phone number → 0911000000");
    expect(r.place).toBe("Dima (Gm)");
    expect(r.woredaCode).toBe("ET120205");
    expect(r.submittedBy).toEqual({ name: "QA Rakesh Test", agentId: "DA-6164518738", initials: "QR" });
    expect(r.data.slice(0, 3)).toEqual([
      { label: "Field changed", value: "Phone number" },
      { label: "Previous value", value: "0921562251" },
      { label: "New value", value: "0911000000" },
    ]);
    expect(r.trail.map((s) => s.label)).toEqual(["Submitted", "Waiting for the Supervisor"]);
    expect(r.trail[1].current).toBe(true);
  });

  it("reads who a request waits for when the signed-in user may not decide it", () => {
    expect(toApprovalRequest({ ...pending, can_decide: false }).status).toBe("With Supervisor");
    const atAdmin = toApprovalRequest({ ...pending, status: "Pending Administrator", can_decide: false, l1_by: "sup@x", l1_by_name: "Abebe Kebede", l1_at: "2026-11-04T09:00:00", l1_note: "Checked" });
    expect(atAdmin.status).toBe("With Administrator");
    expect(isOpen(atAdmin)).toBe(false);
    expect(atAdmin.trail.map((s) => s.label)).toEqual(["Submitted", "Supervisor: Approved", "Waiting for the Administrator"]);
    expect(atAdmin.trail[1].detail).toBe("by Abebe Kebede · Checked");
  });

  it("offers Request changes only where every request allows it (not at the Administrator level)", () => {
    const l1 = toApprovalRequest(pending);
    const l2 = toApprovalRequest({ ...pending, status: "Pending Administrator", allowed_decisions: ["Approve", "Reject"] });
    expect(allowsChanges([l1])).toBe(true);
    expect(allowsChanges([l1, l2])).toBe(false);
  });

  it("falls back to codes and the DA-ID until names are known", () => {
    const r = toApprovalRequest(pending);
    expect(r.place).toBe("ET120205");
    expect(r.submittedBy.name).toBe("DA-6164518738");
  });

  it("shows an applied request as approved with the registry steps in the trail", () => {
    const r = toApprovalRequest({
      ...pending,
      status: "Applied",
      can_decide: false,
      approver: "sup@moa.gov.et",
      decided_at: "2026-11-03T19:00:00",
      registry_sync_state: "Accepted",
      registry_reference: "CR-77",
      registry_approval: "Pending",
      applied_at: "2026-11-03T19:00:05",
    });
    expect(r.status).toBe("Approved");
    expect(isOpen(r)).toBe(false);
    expect(r.trail.map((s) => s.label)).toEqual(["Submitted", "Approved", "Sent to the DA Registry", "Registry pending"]);
    expect(r.trail[2].detail).toBe("Registry reference CR-77");
  });

  it("lists every field of a multi-field request", () => {
    const r = toApprovalRequest({ ...pending, section: "Qualifications", changes: { education_tier: { from: "Certificate", to: "Diploma" }, specialisation: { from: "Crop production", to: "Livestock" } } });
    expect(r.title).toBe("Qualifications change — Education level, Specialisation");
    expect(r.data.map((d) => d.label)).toEqual(["Education level (current)", "Education level (requested)", "Specialisation (current)", "Specialisation (requested)", "Section", "DA-ID", "Reason"]);
  });
});

describe("DECISION_API", () => {
  it("sends the backend's decision words", () => {
    expect(DECISION_API).toEqual({ approve: "Approve", changes: "Request changes", reject: "Reject" });
  });
});

describe("approvalResult", () => {
  it("separates the first approvals, what reached the registry and what it did not apply", () => {
    const forwarded: ChangeRequest = { ...pending, name: "F", status: "Pending Administrator" };
    const sent: ChangeRequest = { ...pending, name: "A", status: "Sent to registry", registry_sync_state: "Accepted" };
    const failed: ChangeRequest = { ...pending, name: "B", status: "Registry failed", registry_sync_state: "Failed", registry_error: "Registry timeout" };
    expect(approvalResult([forwarded, sent, failed])).toEqual({ forwarded: 1, sent: 1, failed: [{ id: "B", error: "Registry timeout" }] });
  });
});

describe("Kebele assignment in the approvals inbox", () => {
  const action = {
    name: "8f1c2a7d3e",
    reference_doctype: "DA Kebele Assignment",
    reference_name: "DA-KAS-2026-0000007",
    workflow_state: "Pending Approval",
    status: "Open",
    owner: "sup@x",
    owner_full_name: "Abebe Kebede",
    creation: "2026-12-05 09:40:00",
  };
  // The document of GET /approvals/{doctype}/{name}.
  const doc = {
    name: "DA-KAS-2026-0000007", da_id: "da-000001", user: "marta@x", region: "ET04", woreda: "ET04-W01", kebele: "ET04-W01-K03",
    state: "Proposed", workflow_state: "Pending Approval", effective_date: "2026-12-10", geofence_result: "Not checked",
  };

  it("reads the action with the details of its workflow document, decided through the workflow", () => {
    const r = toAssignmentApproval(action, doc, { "ET04-W01": "Bako Tibe", "ET04-W01-K03": "Gora" }, { "DA-000001": "Marta Bekele" });
    expect(r).toMatchObject({ id: "DA-KAS-2026-0000007", kind: "Assignment", title: "Kebele assignment — Gora → DA-000001", status: "Awaiting verification", source: "workflow", doctype: "DA Kebele Assignment", woredaCode: "ET04-W01" });
    expect(r.data).toContainEqual({ label: "Effective date", value: "10 Dec 2026" });
    expect(r.data).toContainEqual({ label: "Agent", value: "Marta Bekele" });
    expect(JSON.stringify(r.data)).not.toContain("marta@x");
    expect(r.submittedBy.name).toBe("Abebe Kebede");
    expect(isOpen(r)).toBe(true);
  });

  it("shows the assignment id until its document is read", () => {
    const r = toAssignmentApproval(action, undefined);
    expect(r.title).toBe("Kebele assignment DA-KAS-2026-0000007");
    expect(r.data).toContainEqual({ label: "Agent", value: "—" });
    expect(r.data).toContainEqual({ label: "Assignment", value: "DA-KAS-2026-0000007" });
  });
});

describe("historyTrail", () => {
  const action = { name: "a1", reference_doctype: "DA Kebele Assignment", reference_name: "DA-KAS-2026-0000001", workflow_state: "Pending Supervisor", status: "Open", owner: "da1@x", owner_full_name: "Meseret Bekele", creation: "2026-12-04 09:40:00" };
  const detail = (actions: string[]) => ({
    reference_doctype: action.reference_doctype,
    reference_name: action.reference_name,
    workflow_state: "Pending Supervisor",
    actions,
    document: {},
    history: [
      { type: "Workflow", content: "Pending Supervisor", by: "da1@x", by_full_name: "Meseret Bekele", at: "2026-12-04 09:40:00" },
      { type: "Comment", content: "Checked on site", by: "sup@x", by_full_name: null, at: "2026-12-04 10:00:00" },
    ],
  });

  it("lists the state changes and remarks, then the step waiting on the caller", () => {
    const steps = historyTrail(toAssignmentApproval(action, undefined), detail(["Approve", "Reject"]))!;
    expect(steps.map((s) => s.label)).toEqual(["Pending Supervisor", "Remark", "Waiting for your decision"]);
    expect(steps[0].detail).toBe("by Meseret Bekele");
    expect(steps[1].detail).toBe("Checked on site — sup@x");
    expect(steps.filter((s) => s.current).map((s) => s.label)).toEqual(["Waiting for your decision"]);
  });

  it("ends on the last entry when the caller cannot act, and is null without history", () => {
    const r = toAssignmentApproval(action, undefined);
    expect(historyTrail(r, detail([]))!.at(-1)).toMatchObject({ label: "Remark", current: true });
    expect(historyTrail(r, { ...detail([]), history: [] })).toBeNull();
  });

  it("keeps a profile change's DA Registry steps after the history", () => {
    const sent = toApprovalRequest({ ...pending, status: "Applied", decided_at: "2026-12-04 11:00:00", registry_sync_state: "Accepted" } as ChangeRequest);
    const steps = historyTrail(sent, { ...detail([]), reference_doctype: "DA Profile Change Request" })!;
    expect(steps.at(-1)).toMatchObject({ label: "Sent to the DA Registry", current: true });
  });
});

describe("a decided Kebele assignment (Administrator, All)", () => {
  it("reads Approved when the assignment is Effective, else Decided", () => {
    const done = { name: "a1", reference_doctype: "DA Kebele Assignment", reference_name: "DA-KAS-1", workflow_state: "Pending Supervisor", status: "Completed", completed_by: "admin@x", completed_by_role: "OAN Administrator", creation: "2026-12-04 09:40:00", modified: "2026-12-04 10:00:00" };
    expect(toAssignmentApproval(done, { state: "Effective" }).status).toBe("Approved");
    const r = toAssignmentApproval(done, undefined);
    expect(r.status).toBe("Decided");
    expect(isOpen(r)).toBe(false);
    expect(r.trail.at(-1)).toMatchObject({ detail: "by admin@x (OAN Administrator)", current: true });
  });
});
