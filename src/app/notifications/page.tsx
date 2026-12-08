import { burgundyPresentationEnabled } from "@/lib/burgundy-preview-policy";
import NotificationCenter from "@/components/notification-center";
export const metadata = { title: "Notifications | Vegas Quant" };
export default function Page() {
  return <NotificationCenter burgundyPreview={burgundyPresentationEnabled()} />;
}
