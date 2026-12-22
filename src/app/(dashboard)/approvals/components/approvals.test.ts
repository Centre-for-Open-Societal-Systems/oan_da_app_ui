import { describe, expect, it } from "vitest";
import type { ChangeRequest } from "@/features/profile";
import { decisionFailureReason, decisionOutcome, historyTrail, isOpen, outcomeFor, profileChangeFromDocument, toApprovalRequest, toAssignmentApproval, toBroadcastApproval, valueChanges } from "./approvals";

// A row of GET /profile/change-requests.
const pending: ChangeRequest = {
  name: "DA-PCR-2026-0000069",
  user: "da1@iam.internal",
  da_id: "DA-6164518738",
  section: "Contact",
  action: "update",
  status: "Pending",
  status_label: "Waiting for a decision",
  owner: "7a70036bdb810271173b277b3fb98fe4@iam.internal",
  owner_name: "QA Rakesh Test",
  reason: "Updated from My profile",
  changes: [{ property: "mobile", old: "0921562251", new: "0911000000" }],
  registry_sync_state: "Not sent",
  creation: "2026-11-03T18:40:00",
  modified: "2026-11-03T18:40:00",
};

describe("toApprovalRequest", () => {
  it("maps a pending request in the caller's inbox to an open queue row, decided through the workflow", () => {
    const r = toApprovalRequest(pending, { actionable: true, agentNames: { "DA-6164518738": "QA Rakesh Test" } });
    expect(r.id).toBe("DA-PCR-2026-0000069");
    expect(r.doctype).toBe("DA Profile Change Request");
    expect(r.status).toBe("Awaiting verification");
    expect(isOpen(r)).toBe(true);
    expect(r.title).toBe("Phone number → 0911000000");
    expect(r.place).toBe("Contact");
    expect(r.submittedBy).toEqual({ name: "QA Rakesh Test", agentId: "DA-6164518738", initials: "QR" });
    expect(r.data.slice(0, 3)).toEqual([
      { label: "Field changed", value: "Phone number" },
      { label: "Previous value", value: "0921562251" },
      { label: "New value", value: "0911000000" },
    ]);
    expect(r.trail.map((s) => s.label)).toEqual(["Submitted", "Waiting for your decision"]);
    expect(r.trail[1].current).toBe(true);
  });

  it("reads a request from its workflow document: the change items become the changes", () => {
    // The `document` of GET /approvals/DA Profile Change Request/{name}.
    const doc = {
      name: "DA-PCR-2026-0000183",
      da_id: "DA-8742537582",
      section: "Contact",
      action: "update",
      status: "Pending",
      workflow_state: "Approved by Supervisor",
      reason: "Updated from My profile",
      creation: "2026-12-15 13:20:29.607095",
      change_items: [{ property: "email", original_value: "pushkar@gmail.com", new_value: "pushkar123@gmail.com", section: "Contact" }],
    };
    const request = profileChangeFromDocument("DA-PCR-2026-0000183", doc);
    expect(request.changes).toEqual([{ property: "email", old: "pushkar@gmail.com", new: "pushkar123@gmail.com" }]);
    const r = toApprovalRequest(request, { actionable: true });
    expect(r.id).toBe("DA-PCR-2026-0000183");
    expect(r.title).toBe("Email → pushkar123@gmail.com");
    expect(r.status).toBe("Awaiting verification");
    // A list row is stored as JSON text; a document without items has no changes.
    expect(profileChangeFromDocument("X", { change_items: [{ property: "family:new", original_value: null, new_value: '{"name":"Abebe"}' }] }).changes).toEqual([
      { property: "family:new", old: null, new: { name: "Abebe" } },
    ]);
    expect(profileChangeFromDocument("X", {}).changes).toEqual([]);
  });

  it("gives a photo or certificate change the file of each side, for its View button", () => {
    const detail = (change_items: Record<string, unknown>[]) => ({ reference_doctype: "DA Profile Change Request", reference_name: "DA-PCR-1", workflow_state: "Pending", actions: [], history: [], document: { status: "Pending", change_items } });
    const [photo] = valueChanges(detail([{ property: "photo", original_value: '{"name":"Current photo"}', new_value: '{"document_id":"doc-1","name":"me.jpeg"}' }]));
    expect(photo.fromFile).toEqual({ name: "Current photo", currentPhoto: true, photo: true });
    expect(photo.toFile).toEqual({ name: "me.jpeg", documentId: "doc-1", photo: true });
    const [added] = valueChanges(detail([{ property: "certificates:rec-1", original_value: "null", new_value: '{"document_id":"doc-2","name":"scan.png","title":"Diploma","issued_on":"2020-01-01","record_id":"rec-1"}' }]));
    expect(added.fromFile).toBeUndefined();
    expect(added.toFile).toEqual({ name: "scan.png", documentId: "doc-2" });
    // A list row is opened into its details, one per line; its ids are not shown, and the file line has the View file.
    expect(added.action).toBe("added");
    expect(added.rows).toEqual([
      { property: "Title", from: "—", to: "Diploma" },
      { property: "Issued on", from: "—", to: "1 Jan 2020" },
      { property: "File", from: "—", to: "scan.png", fromFile: undefined, toFile: { name: "scan.png", documentId: "doc-2" } },
    ]);
    const nameOf = (property: string, value: unknown) => (property === "relationship" && value === "SPOUSE" ? "Spouse" : undefined);
    const [family] = valueChanges(
      detail([{ property: "family:rec-9", original_value: '{"record_id":"rec-9","name":"Almaz","relationship":"SPOUSE","date_of_birth":"1990-03-12"}', new_value: '{"record_id":"rec-9","name":"Almaz T","relationship":"SPOUSE","date_of_birth":"1990-03-12"}' }]),
      nameOf,
    );
    expect(family.action).toBe("updated");
    expect(family.rows).toEqual([
      { property: "Name", from: "Almaz", to: "Almaz T" },
      { property: "Relationship", from: "Spouse", to: "Spouse" },
      { property: "Date of birth", from: "12 Mar 1990", to: "12 Mar 1990" },
    ]);
    expect(valueChanges(detail([{ property: "family:rec-9", original_value: '{"record_id":"rec-9","name":"Almaz"}', new_value: "null" }]))[0].action).toBe("removed");
    // Any other property has no file.
    const [email] = valueChanges(detail([{ property: "email", original_value: "a@x.et", new_value: "b@x.et" }]));
    expect(email).toEqual({ property: "Email", from: "a@x.et", to: "b@x.et", fromFile: undefined, toFile: undefined });
    expect(email.rows).toBeUndefined();
  });

  it("tells a part-failed bulk decision in one dialog, with a reason a reader understands", () => {
    expect(decisionFailureReason("PermissionError")).toBe("You are not allowed to decide this request.");
    expect(decisionFailureReason("[DA Profile Change Request, DA-PCR-2026-0000290]: action")).toBe("This request cannot be decided by you at its current stage.");
    expect(decisionFailureReason("Registry is unavailable")).toBe("Registry is unavailable");
    const failed = [{ name: "DA-PCR-2026-0000290", reason: "You are not allowed to decide this request." }];
    expect(decisionOutcome("approve", 1, failed)).toEqual({ tone: "success", title: "1 approved, 1 not approved", text: "1 request approved. 1 request could not be approved:", failed });
    expect(decisionOutcome("reject", 0, failed)).toEqual({ tone: "error", title: "Request not rejected", text: "1 request could not be rejected.", failed });
    // Nothing failed: the plain dialog.
    expect(decisionOutcome("approve", 2, [])).toEqual(outcomeFor("approve", 2));
  });

  it("reads Pending, not open, when the request is not in the caller's inbox", () => {
    const r = toApprovalRequest(pending);
    expect(r.status).toBe("Pending");
    expect(isOpen(r)).toBe(false);
    expect(r.trail.at(-1)).toMatchObject({ label: "Waiting for a decision", current: true });
  });

  it("shows the DA-ID until the DA's name is known, and who sent the request in the trail", () => {
    const r = toApprovalRequest({ ...pending, owner_name: "Abebe Kebede" });
    expect(r.submittedBy.name).toBe("DA-6164518738");
    expect(r.trail[0].detail).toBe("by Abebe Kebede");
  });

  it("shows a decided request with its state, and the registry steps in the trail", () => {
    const approved = toApprovalRequest({ ...pending, status: "Approved", status_label: "Approved", registry_sync_state: "Accepted", registry_reference: "CR-77", registry_approval: "Pending" }, { actionable: true });
    expect(approved.status).toBe("Approved");
    expect(isOpen(approved)).toBe(false);
    expect(approved.trail.map((s) => s.label)).toEqual(["Submitted", "Approved", "Sent to the DA Registry", "Registry pending"]);
    expect(approved.trail[2].detail).toBe("Registry reference CR-77");
    expect(toApprovalRequest({ ...pending, status: "Rejected" }).status).toBe("Rejected");
    expect(toApprovalRequest({ ...pending, status: "Cancelled" }).status).toBe("Cancelled");
  });

  it("names a coded value and tells an action that is not an update", () => {
    const nameOf = (property: string, value: unknown) => (property === "specialisation" && value === "LIVESTOCK" ? "Livestock" : undefined);
    const coded = toApprovalRequest({ ...pending, section: "Qualifications", changes: [{ property: "specialisation", old: null, new: "LIVESTOCK" }] }, { nameOf });
    expect(coded.title).toBe("Specialisation → Livestock");
    expect(coded.data.map((d) => d.label)).toEqual(["Field changed", "Previous value", "New value", "Section", "DA-ID", "Reason"]);

    const added = toApprovalRequest({ ...pending, section: "Family members", action: "add", changes: [{ property: "family:new", old: null, new: { name: "Sara", relationship: "SPOUSE" } }] });
    expect(added.data).toContainEqual({ label: "Change", value: "add" });
    expect(added.data).toContainEqual({ label: "New value", value: "Sara · SPOUSE" });
    expect(added.title).toBe("Family member added: Sara · SPOUSE");

    // A list row reads by its details, never by the ids it is found by.
    const certificate = { record_id: "45304a73", document_id: "506f5cf1", name: "scan.png", title: "Diploma in Plant Science", issued_on: "2020-01-01" };
    const uploaded = toApprovalRequest({ ...pending, section: "Certificates", action: "add", changes: [{ property: "certificates:45304a73", old: null, new: certificate }] });
    expect(uploaded.title).toBe("Certificate added: Diploma in Plant Science · scan.png · issued 2020");
    const removed = toApprovalRequest({ ...pending, section: "Certificates", action: "delete", changes: [{ property: "certificates:45304a73", old: { record_id: "45304a73", document_id: "506f5cf1", name: "scan.png" }, new: null }] });
    expect(removed.title).toBe("Certificate removed: scan.png");
  });

  it("lists every field of a multi-field request", () => {
    const r = toApprovalRequest({ ...pending, changes: [{ property: "mobile", old: "0921562251", new: "0911000000" }, { property: "email", old: null, new: "a@b.et" }] });
    expect(r.title).toBe("Contact change — Phone number, Email");
    expect(r.data.map((d) => d.label)).toEqual(["Phone number (current)", "Phone number (requested)", "Email (current)", "Email (requested)", "Section", "DA-ID", "Reason"]);
  });
});

describe("outcomeFor", () => {
  it("counts the requests a decision reached", () => {
    expect(outcomeFor("approve", 1)).toEqual({ tone: "success", title: "Request approved", text: "1 request approved." });
    expect(outcomeFor("reject", 3)).toEqual({ tone: "info", title: "Requests rejected", text: "3 requests rejected. The reason is kept on each as a remark." });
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
    expect(r).toMatchObject({ id: "DA-KAS-2026-0000007", kind: "Assignment", title: "Kebele assignment — Gora → DA-000001", status: "Awaiting verification", doctype: "DA Kebele Assignment", woredaCode: "ET04-W01" });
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

describe("toBroadcastApproval", () => {
  const action = { name: "wa-1", reference_doctype: "DA Broadcast", reference_name: "DA-BCT-2026-0366753", workflow_state: "Pending", status: "Open", owner: "da1@x", owner_full_name: "Suresh Saheb", creation: "2026-12-21 09:40:00" };
  const doc = { title: "Vouchers", body: "Collect them tomorrow.", source: "Informational", region: "ET01", zone: "ET0101", woreda: "ET010108", kebele: "ET01010803", recipient_group: "Development Agents", in_app: 1, sms: 0, telegram: 0, approval_status: "Pending", evidence: [{ document_id: "att-1" }] };

  it("shows what the broadcast says and where it goes, decided through the workflow", () => {
    const r = toBroadcastApproval(action, doc, { ET010108: "Misha", ET01010803: "Abushura" });
    expect(r).toMatchObject({ id: "DA-BCT-2026-0366753", kind: "Broadcast", title: "Broadcast — Vouchers", place: "Abushura Kebele", status: "Awaiting verification", doctype: "DA Broadcast", woreda: "Misha woreda" });
    expect(r.data).toContainEqual({ label: "Message", value: "Collect them tomorrow." });
    expect(r.data).toContainEqual({ label: "Area", value: "Abushura Kebele" });
    expect(r.data).toContainEqual({ label: "Channels", value: "In-app" });
    expect(r.data).toContainEqual({ label: "Evidence", value: "1 file" });
    expect(r.submittedBy.name).toBe("Suresh Saheb");
    expect(isOpen(r)).toBe(true);
  });

  it("shows the broadcast id until its document is read, and how a finished one ended", () => {
    expect(toBroadcastApproval(action, undefined).title).toBe("Broadcast DA-BCT-2026-0366753");
    const done = toBroadcastApproval({ ...action, status: "Completed" }, { ...doc, kebele: null, woreda: null, zone: null, region: null, approval_status: "Rejected" });
    expect(done).toMatchObject({ status: "Rejected", place: "Every Region", woreda: "" });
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
    const sent = toApprovalRequest({ ...pending, status: "Approved", registry_sync_state: "Accepted" });
    const steps = historyTrail(sent, { ...detail([]), reference_doctype: "DA Profile Change Request" })!;
    expect(steps.at(-1)).toMatchObject({ label: "Sent to the DA Registry", current: true });
  });

  it("ends a profile change in the caller's inbox on the step waiting on them", () => {
    const open = toApprovalRequest(pending, { actionable: true });
    const steps = historyTrail(open, { ...detail(["Approve", "Reject"]), reference_doctype: "DA Profile Change Request", workflow_state: "Pending" })!;
    expect(steps.at(-1)).toMatchObject({ label: "Waiting for your decision", detail: "Pending · Approve or Reject", current: true });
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
