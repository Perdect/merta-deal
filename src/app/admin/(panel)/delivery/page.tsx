import type { Metadata } from "next";
import { getCities, getZones, getSettings } from "@/lib/data/admin";
import { CitiesManager, ZoneManager, type ZoneDefaults } from "@/components/admin/zone-manager";
import { SettingsEditor } from "@/components/admin/settings-editor";
import { AdminPageHeader, Panel } from "@/components/admin/kit";
import { LocalPlacesManager } from "@/components/admin/local-places";
import type { LocalPlace } from "@/lib/actions/admin-places";
import { createClient } from "@/lib/supabase/server";
import { getServiceAreaOverview } from "@/lib/data/service-areas";
import { ServiceAreasPanel, ServiceAreasUnavailable } from "@/components/admin/service-areas/service-areas-panel";

export const metadata: Metadata = { title: "Delivery zones" };

export default async function AdminDeliveryPage() {
  const supabase = await createClient();
  const [cities, zones, allSettings, places, areas] = await Promise.all([getCities(), getZones(), getSettings("delivery"),
    supabase.from("local_places" as never).select("id, name, aliases, area, pincode, lat, lng, is_active").order("name"), getServiceAreaOverview()]);
  // The pin switch lives on the Service areas panel, with the count of addresses it affects.
  const settings = allSettings.filter((s) => s.key !== "geofence_pin_required");
  const num = (key: string) => { const v = settings.find((s) => s.key === key)?.value; return v != null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null; };
  const defaults: ZoneDefaults = {
    delivery_fee: num("delivery_fee_base"), min_order_amount: num("min_order_amount"), free_delivery_threshold: num("free_delivery_threshold"),
    eta_min_minutes: num("delivery_eta_min_minutes"), eta_max_minutes: num("delivery_eta_max_minutes"),
  };

  return (
    <>
      <AdminPageHeader title="Delivery zones" description="Where Merta Deal delivers and what it costs. An address is served when its map pin is inside an area that is on; delivery settings are the fallbacks." />
      <div className="space-y-4">
        <Panel title="Cities" description="Only live cities accept orders. Cities that aren't live show their launch note to customers." flush>
          <CitiesManager cities={cities} />
        </Panel>

        {areas.state === "on" ? <ServiceAreasPanel overview={areas.overview} /> : <ServiceAreasUnavailable state={areas.state} />}

        <ZoneManager zones={zones} cities={cities} defaults={defaults} />

        <LocalPlacesManager places={(places.data ?? []) as unknown as LocalPlace[]} />

        <SettingsEditor settings={settings} title="Delivery settings" description="Platform-wide fees, ETAs, dispatch and rider pay. A zone's own fee, minimum and ETA take priority where set." />
      </div>
    </>
  );
}
