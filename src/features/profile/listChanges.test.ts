import { describe, expect, it } from "vitest";
import { unverifiedCertificates } from "./certificates";
import {
  certificateAddRequest,
  certificateDeleteRequest,
  familyAddRequest,
  familyDeleteRequest,
  familyUpdateRequest,
  recordAddRequest,
  recordDeleteRequest,
  recordUpdateRequest,
} from "./listChanges";

// The shapes the backend checks (services/profile.py _validate_family_change, _validate_record_change,
// _validate_certificate_change).

describe("family member requests", () => {
  const member = { id: "fm-1", name: "Sara Abebe", relationship: "REL_SPOUSE", date_of_birth: "1993-09-22" };

  it("adds under family:new with the name and relationship, and no empty date of birth", () => {
    expect(familyAddRequest({ name: " Hana Alemu ", relationship: "REL_DAUGHTER", date_of_birth: "" })).toEqual({
      section: "Family members",
      action: "add",
      changes: [{ property: "family:new", old: null, new: { name: "Hana Alemu", relationship: "REL_DAUGHTER" } }],
    });
  });

  it("updates under the one property family, with the same record_id in old and new", () => {
    const request = familyUpdateRequest(member, { name: "Sara A. Abebe", relationship: "REL_SPOUSE", date_of_birth: "1993-09-22" });
    expect(request).toMatchObject({ section: "Family members", action: "update" });
    expect(request.changes).toEqual([
      {
        property: "family",
        old: { record_id: "fm-1", name: "Sara Abebe", relationship: "REL_SPOUSE", date_of_birth: "1993-09-22" },
        new: { record_id: "fm-1", name: "Sara A. Abebe", relationship: "REL_SPOUSE", date_of_birth: "1993-09-22" },
      },
    ]);
  });

  it("deletes with old.record_id and new null", () => {
    const [change] = familyDeleteRequest(member).changes;
    expect(change).toMatchObject({ property: "family", old: { record_id: "fm-1" }, new: null });
  });
});

describe("education record requests", () => {
  const record = { id: "q-1", education_level: "DIPLOMA", passout_year: 2010 };

  it("adds under record:new, updates and deletes under record:<id>", () => {
    expect(recordAddRequest({ education_level: "DEGREE", passout_year: 2015 })).toEqual({
      section: "Education records",
      action: "add",
      changes: [{ property: "record:new", old: null, new: { education_level: "DEGREE", passout_year: 2015 } }],
    });
    expect(recordUpdateRequest(record, { education_level: "DIPLOMA", passout_year: 2011 }).changes).toEqual([
      { property: "record:q-1", old: { education_level: "DIPLOMA", passout_year: 2010 }, new: { education_level: "DIPLOMA", passout_year: 2011 } },
    ]);
    expect(recordDeleteRequest(record)).toMatchObject({ action: "delete", changes: [{ property: "record:q-1", new: null }] });
  });
});

describe("certificate requests", () => {
  it("adds to an education record with the uploaded document_id, the title and only the details given", () => {
    expect(certificateAddRequest("q-1", { document_id: "doc-7", file_name: "diploma.pdf", title: " Diploma in Plant Science ", issuer: "", issued_on: "2018-07-12" })).toEqual({
      section: "Certificates",
      action: "add",
      changes: [{ property: "certificates:q-1", old: null, new: { record_id: "q-1", document_id: "doc-7", name: "diploma.pdf", title: "Diploma in Plant Science", issued_on: "2018-07-12" } }],
    });
  });

  it("deletes by naming the document on the record, with new null", () => {
    expect(certificateDeleteRequest("q-1", { document_id: "doc-7", name: "diploma.pdf" }).changes).toEqual([
      { property: "certificates:q-1", old: { record_id: "q-1", document_id: "doc-7", name: "diploma.pdf" }, new: null },
    ]);
  });
});

describe("unverifiedCertificates", () => {
  it("keeps the waiting and the rejected certificates with their record, and leaves the verified ones out", () => {
    const rows = unverifiedCertificates([
      { document_id: "doc-1", file_name: "diploma.pdf", record_id: "q-1", status: "Verified", title: "Diploma" },
      { document_id: null, file_name: "ipm.pdf", record_id: "q-1", status: "Pending verification", change_request: "DA-PCR-9", title: "IPM course" },
      { document_id: null, file_name: "old.pdf", record_id: "q-2", status: "Rejected", change_request: "DA-PCR-4" },
      { document_id: null, status: "Rejected" },
    ]);
    expect(rows).toEqual([
      { key: "DA-PCR-9:1", title: "IPM course", status: "pending", recordId: "q-1" },
      { key: "DA-PCR-4:2", title: "old.pdf", status: "rejected", recordId: "q-2" },
      { key: "row:3", title: "Document", status: "rejected", recordId: null },
    ]);
  });
});
