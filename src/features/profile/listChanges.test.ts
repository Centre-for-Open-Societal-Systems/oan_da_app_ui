import { describe, expect, it } from "vitest";
import { certificateRows, hasRegistryDocument } from "./certificates";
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

describe("certificateRows", () => {
  it("lists verified certificates by document, and waiting or rejected ones by their request", () => {
    const rows = certificateRows([
      { document_id: "doc-1", file_name: "diploma.pdf", record_id: "q-1", status: "Verified", title: "Diploma", issuer: "Jimma University", issued_on: "2018-07-12" },
      { document_id: null, file_name: "ipm.pdf", record_id: "q-1", status: "Pending verification", change_request: "DA-PCR-9", title: "IPM course" },
      { document_id: null, file_name: "old.pdf", record_id: "q-1", status: "Rejected", change_request: "DA-PCR-4" },
    ]);
    expect(rows).toEqual([
      { id: "doc-1", title: "Diploma", status: "verified", issuer: "Jimma University · issued 2018" },
      { id: "request:DA-PCR-9", title: "IPM course", status: "pending", issuer: "ipm.pdf" },
      { id: "request:DA-PCR-4", title: "old.pdf", status: "rejected", issuer: "old.pdf" },
    ]);
    expect(rows.map(hasRegistryDocument)).toEqual([true, false, false]);
  });
});
