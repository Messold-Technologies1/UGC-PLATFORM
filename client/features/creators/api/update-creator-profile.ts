import api from "@/lib/api";
import { creatorsByIdPath } from "@/lib/endpoints";
import type {
  CreatorAddOnCreatePayload,
  CreatorContentVolumeBucket,
  CreatorFacetSelectionPayload,
  CreatorGender,
  CreatorPackageCreatePayload,
  CreatorProfileLanguagePayload,
} from "./create-creator-profile";
import type { CreatorProfileItemApi } from "./types";

export type UpdateCreatorProfilePayload = {
  displayName?: string;
  contactEmail?: string;
  phone?: string;
  profileImageKey?: string;
  introVideoKey?: string;
  /**
   * Voice sample S3 key from presign, or `""` to clear. The script id and the
   * measured duration travel with it: the server stamps all three onto the
   * recording together, so sending the key alone is rejected.
   */
  voiceSampleKey?: string;
  voiceSampleScriptId?: string;
  voiceSampleDurationSeconds?: number;
  countryName?: string;
  stateName?: string;
  city?: string;
  bio?: string;
  gender?: CreatorGender;
  dateOfBirth?: string;
  shippingAddress?: string;
  instagramUrl?: string;
  youtubeUrl?: string;
  snapchatUrl?: string;
  contentVolume?: CreatorContentVolumeBucket;
  collaborationCount?: number;
  travelRadius?: number;
  onLocationAvailable?: boolean;
  /** Template id for the public profile page; see the template registry. */
  publicPageTemplate?: string;
  facetSelections?: CreatorFacetSelectionPayload[];
  profileLanguages?: CreatorProfileLanguagePayload[];
  categories?: string[];
  personaTags?: string[];
  restrictions?: string[];
  packages?: CreatorPackageCreatePayload[];
  addOns?: CreatorAddOnCreatePayload[];
  /** True only on an explicit "Go Live"; omitted for draft saves. */
  goLive?: boolean;
  /**
   * Required when goLive is true — creator accepted all go-live policies.
   */
  acceptedGoLivePolicies?: boolean;
};

export async function updateCreatorProfile(
  profileId: string,
  payload: UpdateCreatorProfilePayload,
): Promise<CreatorProfileItemApi> {
  const { data } = await api.patch<CreatorProfileItemApi>(
    creatorsByIdPath(profileId),
    payload,
  );
  return data;
}
