import api from "@/lib/api";
import { ENDPOINTS } from "@/lib/endpoints";
import type {
  BanCreatorPayload,
  CreatorBanStatusDto,
} from "../types";

/**
 * Whether this creator can be banned, plus the orders in the way.
 *
 * Read on demand (when the ban dialog opens) rather than with every order row:
 * it costs a second query over the creator's orders, and the answer is only
 * needed once an admin has actually reached for the button.
 */
export async function fetchCreatorBanStatus(
  creatorId: string,
): Promise<CreatorBanStatusDto> {
  const { data } = await api.get<CreatorBanStatusDto>(
    ENDPOINTS.ADMIN.CREATORS.BAN_STATUS(creatorId),
  );
  return data;
}

export async function banCreator({
  creatorId,
  days,
  reason,
}: BanCreatorPayload): Promise<CreatorBanStatusDto> {
  const { data } = await api.post<CreatorBanStatusDto>(
    ENDPOINTS.ADMIN.CREATORS.BAN(creatorId),
    { days, reason },
  );
  return data;
}

export async function unbanCreator(
  creatorId: string,
): Promise<CreatorBanStatusDto> {
  const { data } = await api.post<CreatorBanStatusDto>(
    ENDPOINTS.ADMIN.CREATORS.UNBAN(creatorId),
  );
  return data;
}
