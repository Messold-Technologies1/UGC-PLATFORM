import api from "@/lib/api";
import { ENDPOINTS } from "@/lib/endpoints";
import { readUtmCookie } from "@/lib/utm-cookie";

export type CompleteAgencySetupPayload = {
  name: string;
  contactPhone?: string;
  website?: string;
  logoKey?: string;
};

export type CreatedAgencyProfile = {
  id: string;
  name: string;
  logoUrl: string | null;
};

export async function completeAgencySetup(
  payload: CompleteAgencySetupPayload,
): Promise<CreatedAgencyProfile> {
  const { data } = await api.post<CreatedAgencyProfile>(
    ENDPOINTS.AGENCY.PROFILE,
    {
      ...payload,
      // Attribute this registration to the campaign/message that brought the
      // agency here. Stored once, at create, on the server.
      ...readUtmCookie(),
    },
  );
  return data;
}
