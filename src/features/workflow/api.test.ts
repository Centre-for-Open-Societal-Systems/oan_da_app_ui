import { beforeEach, describe, expect, it, vi } from "vitest";

const { authRequest } = vi.hoisted(() => ({ authRequest: vi.fn() }));
vi.mock("@/features/auth", () => ({ authRequest }));

import { applyWorkflowAction, applyWorkflowBulk, KEBELE_ASSIGNMENT_DOCTYPE, listWorkflowActions } from "./api";

beforeEach(() => authRequest.mockReset());

const doc = (n: number) => ({ reference_doctype: KEBELE_ASSIGNMENT_DOCTYPE, reference_name: `DA-KAS-2026-${String(n).padStart(7, "0")}` });

describe("approvals inbox", () => {
  it("lists the open actions of one doctype", async () => {
    const row = { name: "8f1c2a7d3e", ...doc(1), workflow_state: "Pending Approval", status: "Open", owner: "sup@x", owner_full_name: "Abebe Kebede", creation: "2026-12-05 09:40:00" };
    authRequest.mockResolvedValueOnce({ data: [row], meta: { total: 1, limit: 200, start: 0 } });
    await expect(listWorkflowActions({ referenceDoctype: [KEBELE_ASSIGNMENT_DOCTYPE] })).resolves.toEqual({ items: [row], total: 1 });
    expect(authRequest).toHaveBeenCalledWith("/da-services/approvals?reference_doctype=DA+Kebele+Assignment&limit=200&start=0");
  });

  it("approves one document with the remark", async () => {
    authRequest.mockResolvedValueOnce({ data: { ...doc(1), action: "Approve", workflow_state: "Approved", remark: "Checked" } });
    await applyWorkflowAction(doc(1), "approve", "Checked");
    expect(authRequest).toHaveBeenCalledWith("/da-services/approvals/action", { method: "POST", body: { update_action: "approve", ...doc(1), remark: "Checked" } });
  });

  it("sends a bulk decision in batches of 50 and adds up the results", async () => {
    const docs = Array.from({ length: 51 }, (_, i) => doc(i + 1));
    authRequest
      .mockResolvedValueOnce({ data: { succeeded: docs.slice(0, 49).map((d) => ({ ...d, action: "Reject", workflow_state: "Rejected" })), failed: [{ ...docs[49], error: "Self approval", code: "VALIDATION_ERROR" }], summary: { total: 50, succeeded: 49, failed: 1 } } })
      .mockResolvedValueOnce({ data: { succeeded: [{ ...docs[50], action: "Reject", workflow_state: "Rejected" }], failed: [], summary: { total: 1, succeeded: 1, failed: 0 } } });
    const out = await applyWorkflowBulk(docs, "reject", "Wrong kebele");
    expect(authRequest).toHaveBeenCalledTimes(2);
    expect(authRequest.mock.calls[0][1].body.documents).toHaveLength(50);
    expect(authRequest.mock.calls[1][1].body).toEqual({ update_action: "reject", documents: [docs[50]], remark: "Wrong kebele" });
    expect(out.summary).toEqual({ total: 51, succeeded: 50, failed: 1 });
  });
});
