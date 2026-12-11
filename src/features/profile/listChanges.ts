import type { ChangeRequestInput, ProfileCertificate, ProfileFamilyMember, ProfileQualification } from "./api";

// Change requests for the list sections of a profile (backend services/profile.py _validate_family_change,
// _validate_record_change, _validate_certificate_change): Family members, Education records and Certificates. One
// request changes one row; `old` is the row as the profile shows it, `new` the row asked for (null to delete it).

/** A change request without who it is for: the screen adds user_id, the reason and client_op_id when it sends it. */
export type ProfileListRequest = Pick<ChangeRequestInput, "section" | "action" | "changes">;

export interface FamilyMemberInput {
  name: string;
  /** A DA_RELATIONSHIP code. */
  relationship: string;
  /** ISO date; left out when empty. */
  date_of_birth?: string | null;
}

const memberFields = ({ name, relationship, date_of_birth }: FamilyMemberInput) => ({
  name: name.trim(),
  relationship,
  ...(date_of_birth ? { date_of_birth } : {}),
});

/** A member as the profile holds it, with the registry id the backend finds it by. */
const memberOnRecord = (m: ProfileFamilyMember) => ({ record_id: m.id, name: m.name ?? null, relationship: m.relationship ?? null, date_of_birth: m.date_of_birth ?? null });

export const familyAddRequest = (input: FamilyMemberInput): ProfileListRequest => ({
  section: "Family members",
  action: "add",
  changes: [{ property: "family:new", old: null, new: memberFields(input) }],
});

/** Update and delete name the member by `record_id` in old / new, under the one property "family". */
export const familyUpdateRequest = (member: ProfileFamilyMember, input: FamilyMemberInput): ProfileListRequest => ({
  section: "Family members",
  action: "update",
  changes: [{ property: "family", old: memberOnRecord(member), new: { record_id: member.id, ...memberFields(input) } }],
});

export const familyDeleteRequest = (member: ProfileFamilyMember): ProfileListRequest => ({
  section: "Family members",
  action: "delete",
  changes: [{ property: "family", old: memberOnRecord(member), new: null }],
});

export interface EducationRecordInput {
  /** A DA_EDUCATION_LEVEL code. */
  education_level: string;
  passout_year: number;
}

const recordOnRecord = (q: ProfileQualification) => ({ education_level: q.education_level ?? null, passout_year: q.passout_year ?? null });

export const recordAddRequest = (input: EducationRecordInput): ProfileListRequest => ({
  section: "Education records",
  action: "add",
  changes: [{ property: "record:new", old: null, new: { education_level: input.education_level, passout_year: input.passout_year } }],
});

export const recordUpdateRequest = (record: ProfileQualification, input: EducationRecordInput): ProfileListRequest => ({
  section: "Education records",
  action: "update",
  changes: [{ property: `record:${record.id}`, old: recordOnRecord(record), new: { education_level: input.education_level, passout_year: input.passout_year } }],
});

export const recordDeleteRequest = (record: ProfileQualification): ProfileListRequest => ({
  section: "Education records",
  action: "delete",
  changes: [{ property: `record:${record.id}`, old: recordOnRecord(record), new: null }],
});

/** A certificate to add: the file already uploaded (POST /profile/uploads) and its details. */
export interface CertificateInput {
  document_id: string;
  file_name: string;
  title: string;
  issuer?: string;
  /** ISO dates. */
  issued_on?: string;
  expires_on?: string;
}

/** The most certificates one education record holds (backend profile_lists.MAX_CERTIFICATES). */
export const MAX_CERTIFICATES_PER_RECORD = 3;

/** A certificate belongs to an education record: the property names that record. */
export const certificateAddRequest = (recordId: string, c: CertificateInput): ProfileListRequest => ({
  section: "Certificates",
  action: "add",
  changes: [
    {
      property: `certificates:${recordId}`,
      old: null,
      new: {
        record_id: recordId,
        document_id: c.document_id,
        name: c.file_name,
        title: c.title.trim(),
        ...(c.issuer?.trim() ? { issuer: c.issuer.trim() } : {}),
        ...(c.issued_on ? { issued_on: c.issued_on } : {}),
        ...(c.expires_on ? { expires_on: c.expires_on } : {}),
      },
    },
  ],
});

export const certificateDeleteRequest = (recordId: string, certificate: ProfileCertificate): ProfileListRequest => ({
  section: "Certificates",
  action: "delete",
  changes: [{ property: `certificates:${recordId}`, old: { record_id: recordId, document_id: certificate.document_id, name: certificate.name }, new: null }],
});
