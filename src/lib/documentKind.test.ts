import { describe, expect, it } from "vitest";
import { documentKind } from "./documentKind";

describe("documentKind", () => {
  it("reads the media type first", () => {
    expect(documentKind("scan", "image/png")).toBe("image");
    expect(documentKind("scan", "application/pdf")).toBe("pdf");
    expect(documentKind("note", "audio/webm")).toBe("audio");
  });

  it("falls back to the name when the server sent no useful type", () => {
    expect(documentKind("Plot.JPG", "application/octet-stream")).toBe("image");
    expect(documentKind("receipt.pdf")).toBe("pdf");
    expect(documentKind("sheet.xlsx")).toBe("other");
    expect(documentKind("no-extension")).toBe("other");
  });

  it("reads the extension of a signed link without its query", () => {
    expect(documentKind("https://files.example/docs/cert.pdf?X-Amz-Signature=abc.def")).toBe("pdf");
    expect(documentKind("https://files.example/docs/photo.png#page=1")).toBe("image");
  });
});
