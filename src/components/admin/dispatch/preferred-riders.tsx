"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Plus, Save, X } from "lucide-react";
import { Button, IconButton } from "@/components/ui/button";
import { Select, Switch } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/states";
import { toast } from "@/components/ui/toast";
import { Panel } from "@/components/admin/kit";
import { savePreferredRidersAction } from "@/lib/actions/admin";
import type { PreferredRider, PreferredRidersData, PreferredRidersState } from "@/lib/data/dispatch";

/** What a rider can do right now, from the same facts dispatch uses. */
function riderNow(r: PreferredRider, max: number): { text: string; tone: "success" | "warning" | "neutral" | "danger" } {
  if (r.status !== "active") return { text: r.status === "suspended" ? "Paused" : "Not approved yet", tone: "danger" };
  if (!r.is_online) return { text: "Offline", tone: "neutral" };
  if (r.active_count >= max) return { text: `Online · full (${r.active_count} on hand)`, tone: "warning" };
  return { text: r.active_count > 0 ? `Online · ${r.active_count} on hand` : "Online · free", tone: "success" };
}

/**
 * Preferred riders for automatic assignment (0073). A packed order is offered to the first rider on this
 * list who is online and has room, then the next, then to every free rider nearby as before. The rider
 * always gets a real request and has to accept it. Saved by one audited database function
 * (`admin_set_preferred_riders`); nothing changes until Save is pressed.
 */
export function PreferredRidersPanel({ state, id }: { state: PreferredRidersState; id?: string }) {
  if (state.state === "not_migrated") {
    return <Panel id={id} title="Preferred riders" description="Offer packed orders to chosen riders first."><Alert tone="info">Not switched on in the database yet (migration 0073). Orders are offered to every free rider nearby, as today.</Alert></Panel>;
  }
  if (state.state !== "on") {
    return <Panel id={id} title="Preferred riders" description="Offer packed orders to chosen riders first."><Alert tone="warning">Couldn&apos;t load the preferred riders. Reload the page to try again.</Alert></Panel>;
  }
  const data = state.data;
  const savedIds = data.riders.filter((r) => r.preferred).sort((a, b) => (a.position ?? 0) - (b.position ?? 0)).map((r) => r.id);
  // What is stored is the editor's key: after a save (or another admin's change) the draft starts again from it.
  return <Editor key={`${savedIds.join(",")}|${data.enabled}|${data.offer_seconds}`} data={data} savedIds={savedIds} id={id} />;
}

function Editor({ data, savedIds, id }: { data: PreferredRidersData; savedIds: string[]; id?: string }) {
  const router = useRouter();
  const all = data.riders;
  const [ids, setIds] = React.useState<string[]>(savedIds);
  const [enabled, setEnabled] = React.useState(data.enabled);
  const [seconds, setSeconds] = React.useState(data.offer_seconds);
  const [add, setAdd] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  const byId = new Map(all.map((r) => [r.id, r]));
  const others = all.filter((r) => !ids.includes(r.id) && r.status === "active");
  const changed = ids.join(",") !== savedIds.join(",") || enabled !== data.enabled || seconds !== data.offer_seconds;
  const move = (i: number, by: -1 | 1) => setIds((list) => { const j = i + by; if (j < 0 || j >= list.length) return list; const next = [...list]; [next[i], next[j]] = [next[j], next[i]]; return next; });
  const save = async () => {
    setSaving(true);
    const r = await savePreferredRidersAction({ riderIds: ids, enabled, offerSeconds: seconds });
    setSaving(false);
    if (!r.ok) { toast.error("Could not save", r.error); return; }
    toast.success("Preferred riders saved", ids.length === 0 ? "No preferred riders: every free rider nearby is offered a packed order." : enabled ? "Packed orders now go to them first." : "Saved, but switched off.");
    router.refresh();
  };
  const normal = data.normal_offer_seconds;
  const timeOptions = [0, 30, 45, 60, 90, 120].filter((s) => s === 0 || s !== normal);
  if (!timeOptions.includes(seconds)) timeOptions.push(seconds);

  return (
    <Panel id={id} title="Preferred riders" description="A packed order is offered to these riders first, in this order. Each rider still has to accept the request."
      footer={<div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 text-xs text-ink-3">{changed ? "You have changes that are not saved yet." : "Changes apply to the next packed order, and to orders already waiting for a rider."}</p>
        <Button onClick={save} loading={saving} disabled={!changed || saving} size="sm"><Save className="h-4 w-4" />Save</Button>
      </div>}>
      <Switch checked={enabled} onChange={setEnabled} label="Offer packed orders to preferred riders first" description={enabled ? undefined : "Switched off: the list is kept, and every free rider nearby is offered the order."} />

      {ids.length === 0 ? (
        <p className="mt-3 rounded-lg bg-surface px-3 py-3 text-sm text-ink-2">No preferred riders yet. Add one below. Until then a packed order is offered to every free rider nearby.</p>
      ) : (
        <ol className="mt-3 divide-y divide-line rounded-lg border border-line">
          {ids.map((rid, i) => {
            const r = byId.get(rid);
            const now = r ? riderNow(r, data.max_active) : { text: "No longer a rider", tone: "danger" as const };
            return (
              <li key={rid} className="flex items-center gap-2 px-3 py-2.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface text-xs font-bold tabular text-ink-2">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-ink">{r?.name ?? "Rider"}</span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-3">{r?.phone ? <span className="tabular">{r.phone}</span> : null}<Badge tone={now.tone} size="xs">{now.text}</Badge></span>
                </span>
                <IconButton label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="h-4 w-4" /></IconButton>
                <IconButton label="Move down" disabled={i === ids.length - 1} onClick={() => move(i, 1)}><ArrowDown className="h-4 w-4" /></IconButton>
                <IconButton label={`Remove ${r?.name ?? "rider"} from preferred riders`} onClick={() => setIds((list) => list.filter((x) => x !== rid))}><X className="h-4 w-4" /></IconButton>
              </li>
            );
          })}
        </ol>
      )}

      <div className="mt-3 flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 basis-56">
          <Select label="Add a rider" value={add} onChange={(e) => setAdd(e.target.value)} disabled={others.length === 0 || ids.length >= 20}
            placeholder={others.length === 0 ? "Every active rider is on the list" : "Choose a rider"}
            options={others.map((r) => ({ value: r.id, label: (r.name ?? "Rider") + (r.is_online ? " · online" : " · offline") }))} />
        </div>
        <Button variant="secondary" size="md" disabled={!add} onClick={() => { if (add) { setIds((list) => [...list, add]); setAdd(""); } }}><Plus className="h-4 w-4" />Add</Button>
      </div>

      <div className="mt-3 max-w-xs">
        <Select label="Time a preferred rider has to accept" value={String(seconds)} onChange={(e) => setSeconds(Number(e.target.value))}
          options={timeOptions.map((s) => ({ value: String(s), label: s === 0 ? `Normal (${normal} seconds)` : `${s} seconds` }))} />
      </div>

      <p className="mt-3 text-xs leading-relaxed text-ink-3">
        How it works: when an order is packed, rider 1 gets the request if they are online and carrying fewer than {data.max_active} {data.max_active === 1 ? "order" : "orders"}. If they are offline, full, decline or do not answer in time, rider 2 is tried, and so on. After the list, the order is offered to every free rider nearby as before. If nobody can take it, it waits under Needs attention and you get an alert. You can still assign a rider by hand from the order.
      </p>
    </Panel>
  );
}
