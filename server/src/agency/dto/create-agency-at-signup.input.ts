/** Fields persisted when creating an agency profile for an account owner. */
export type CreateAgencyAtSignupInput = {
  name: string;
  contactFullName: string;
  contactEmail: string;
  contactPhone?: string | null;
  contactPhoneVerified: boolean;
  website?: string | null;
  /** Last-touch attribution from the gc_utm cookie, read in the browser at sign-up. */
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
};
