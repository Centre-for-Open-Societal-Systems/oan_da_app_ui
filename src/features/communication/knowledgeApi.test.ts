import { describe, expect, it } from "vitest";
import { canArchiveKbItem, seesArchivedKbItem, textToHtml, youtubeId } from "./knowledgeApi";

describe("youtubeId", () => {
  it("reads watch, youtu.be, shorts and embed links", () => {
    expect(youtubeId("https://www.youtube.com/watch?v=nIp7ZqrEHyk")).toBe("nIp7ZqrEHyk");
    expect(youtubeId("https://www.youtube.com/watch?feature=share&v=nIp7ZqrEHyk")).toBe("nIp7ZqrEHyk");
    expect(youtubeId("https://youtu.be/dQw4w9WgXcQ?t=10")).toBe("dQw4w9WgXcQ");
    expect(youtubeId("youtube.com/shorts/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(youtubeId("https://www.youtube.com/embed/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
  });
  it("rejects other links", () => {
    expect(youtubeId("https://vimeo.com/123")).toBeNull();
    expect(youtubeId("")).toBeNull();
  });
});

describe("canArchiveKbItem", () => {
  const item = (status: "Draft" | "Published" | "Archived", can_archive?: boolean) => ({ name: "KB-1", status, can_archive });

  it("follows the backend's can_archive for a Published item, its own or the one read for the list", () => {
    expect(canArchiveKbItem(item("Published", false))).toBe(false);
    expect(canArchiveKbItem(item("Published", true))).toBe(true);
    expect(canArchiveKbItem(item("Published"), new Map([["KB-1", false]]))).toBe(false);
    expect(canArchiveKbItem(item("Published"), new Map([["KB-1", true]]))).toBe(true);
  });

  it("allows a Published item while nothing is known, and a Draft or Archived one always", () => {
    // An older backend sends no can_archive.
    expect(canArchiveKbItem(item("Published"))).toBe(true);
    expect(canArchiveKbItem(item("Published"), new Map())).toBe(true);
    // Draft and Archived items reach only their owner and the owner's team.
    expect(canArchiveKbItem(item("Draft"), new Map([["KB-1", false]]))).toBe(true);
    expect(canArchiveKbItem(item("Archived"))).toBe(true);
  });
});

describe("seesArchivedKbItem", () => {
  const supervisor = { role: "Supervisor", userId: "sup@iam.internal" };

  it("shows every archived item to the Admin", () => {
    expect(seesArchivedKbItem({ owner: "exec@iam.internal", modified_by: "exec@iam.internal" }, { role: "Admin", userId: "adm@iam.internal" })).toBe(true);
    expect(seesArchivedKbItem({}, { role: "Admin", userId: "adm@iam.internal" })).toBe(true);
  });

  it("shows any other role only what that user archived", () => {
    expect(seesArchivedKbItem({ owner: "sup@iam.internal", modified_by: "sup@iam.internal" }, supervisor)).toBe(true);
    // Archived by the Admin, or by another Supervisor or an Executive: not shown.
    expect(seesArchivedKbItem({ owner: "sup@iam.internal", modified_by: "adm@iam.internal" }, supervisor)).toBe(false);
    expect(seesArchivedKbItem({ owner: "exec@iam.internal", modified_by: "exec@iam.internal" }, supervisor)).toBe(false);
    // No modified_by: the owner decides. Neither (an older backend): hidden.
    expect(seesArchivedKbItem({ owner: "SUP@iam.internal" }, supervisor)).toBe(true);
    expect(seesArchivedKbItem({}, supervisor)).toBe(false);
  });
});

describe("textToHtml", () => {
  it("turns blank-line paragraphs into <p> and escapes markup", () => {
    expect(textToHtml("Plant in rows.\n\nWeed at <3> weeks\nthen again")).toBe("<p>Plant in rows.</p><p>Weed at &lt;3&gt; weeks<br>then again</p>");
  });
});
