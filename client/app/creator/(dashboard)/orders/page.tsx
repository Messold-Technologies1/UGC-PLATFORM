import type { Metadata } from "next";
import { CreatorOrdersList } from "@/features/orders/components/creator-order-detail/creator-orders-list";
import { env } from "@/lib/env";

export const metadata: Metadata = {
  title: "Orders",
};

export default function CreatorOrdersPage() {
  // Read here, on the server, rather than inside the client list: the whole
  // /creator segment is force-dynamic, so this runs per request and picks up
  // GOCOLLAB_TEAM_WHATSAPP_NUMBER from the instance's env file on restart —
  // no rebuild needed to change the number the growth banner dials.
  return (
    <CreatorOrdersList
      growthBannerWhatsappNumber={env.gocollabTeamWhatsappNumber}
    />
  );
}
