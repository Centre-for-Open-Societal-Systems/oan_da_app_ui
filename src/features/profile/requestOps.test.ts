import { describe, expect, it } from "vitest";
import { createRequestOps } from "./requestOps";

const request = { userId: "da@iam.internal", section: "Contact" as const, action: "update" as const, changes: [{ property: "mobile", old: "0911111111", new: "0922222222" }] };

describe("createRequestOps", () => {
  it("gives a retry of the same request the client_op_id of its first try", () => {
    const ops = createRequestOps();
    const first = ops.idFor(request);
    expect(ops.idFor({ ...request, changes: [{ ...request.changes[0] }] })).toBe(first);
  });

  it("gives another request, and the same one after it went through, a new id", () => {
    const ops = createRequestOps();
    const first = ops.idFor(request);
    expect(ops.idFor({ ...request, changes: [{ property: "mobile", old: "0911111111", new: "0933333333" }] })).not.toBe(first);
    expect(ops.idFor({ ...request, userId: "other@iam.internal" })).not.toBe(first);
    ops.done(request);
    expect(ops.idFor(request)).not.toBe(first);
  });
});
