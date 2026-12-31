import { Shell } from "@/components/ui";
import ZoneLiveAdmin from "@/components/zone2/zone-live-admin";
import { zoneLiveRuntimeEnabled } from "@/lib/zone-live-broadcast";
export const metadata = { title: "Live broadcast | Vegas Quant", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
export default function Page() {
  return <Shell active="admin">{zoneLiveRuntimeEnabled(process.env) ? <ZoneLiveAdmin /> :
    <section><h1>Live broadcast control</h1><p>Runtime control is disabled. The current environment-controlled pilot is unchanged.</p></section>}</Shell>;
}
