/** Employee document slots. "multi" slots accept several files; the others keep one file (a new upload replaces it). */
export const DOC_KINDS = [
  { kind: 'job_post', label: 'Job Post', multi: false },
  { kind: 'cv', label: 'CV', multi: false },
  { kind: 'application_form', label: 'Employment Application Form', multi: false },
  { kind: 'offer_letter', label: 'Job Offer Letter', multi: false },
  { kind: 'contract_letter', label: 'Contract Letter', multi: false },
  { kind: 'degree', label: 'Degrees', multi: true },
  { kind: 'experience', label: 'Experience Letters', multi: true },
  { kind: 'cnic_front', label: 'CNIC Front', multi: false },
  { kind: 'cnic_back', label: 'CNIC Back', multi: false },
  { kind: 'character_certificate', label: 'Character Certificate', multi: false },
  { kind: 'police_verification', label: 'Police Verification', multi: false },
] as const;

/** Largest file allowed per document. Keep equal to MAX_FILE_BYTES in app/lib/fileStorage.ts. */
export const MAX_DOC_BYTES = 5 * 1024 * 1024;
export const MAX_DOC_LABEL = '5 MB';
/** Names of files over the limit, with their size, for an error message. */
export const tooLargeFiles = (files: File[]) =>
  files.filter(f => f.size > MAX_DOC_BYTES).map(f => `"${f.name}" (${(f.size / 1048576).toFixed(1)} MB)`);

export type DocKind = (typeof DOC_KINDS)[number]['kind'];

export const docKindInfo = (kind: string) => DOC_KINDS.find(d => d.kind === kind);

export type DocVerificationStatus = 'pending' | 'verified' | 'rejected';

export type EmployeeDoc = {
  id: number;
  kind: string;
  fileKey: string;
  fileName: string;
  visible: boolean;
  uploadedAt: number | null;
  verificationStatus: DocVerificationStatus;
  rejectionReason: string | null;
  verifiedAt: number | null;
  verifiedBy: string | null;
};
