"use client";
import * as React from "react";
import { createClient } from "@/lib/supabase/client";

/** One row of an order's delivery proof (0074). The file's path stays out of what components pass around. */
export type DeliveryProofRow = { id: string; kind: "photo" | "waiver"; created_at: string; reason: string | null; current: boolean };
/** `off`: the database has no photo step yet (0074 not applied), or the read failed: nothing is claimed either way. */
export type DeliveryProofRead = { state: "loading" } | { state: "off" } | { state: "on"; rows: DeliveryProofRow[]; photo: DeliveryProofRow | null; waiver: DeliveryProofRow | null };

type Row = { id: string; kind: "photo" | "waiver"; created_at: string; reason: string | null; superseded_at: string | null; storage_path: string | null };
type Query = { select: (c: string) => { eq: (k: string, v: string) => { order: (k: string, o: { ascending: boolean }) => PromiseLike<{ data: Row[] | null; error: { message: string } | null }> } } };

/**
 * An order's delivery proof, read with the signed-in person's own session: row-level security lets an
 * admin, the order's customer and the rider on that delivery see it, and nobody else. The picture itself
 * is opened through `open()`: a link Supabase signs for five minutes, made only when someone asks to look.
 */
export function useDeliveryProof(orderId: string, enabled = true) {
  const [read, setRead] = React.useState<DeliveryProofRead>({ state: "loading" });
  const paths = React.useRef(new Map<string, string>());
  const load = React.useCallback(async () => {
    const supabase = createClient();
    const { data, error } = await (supabase.from("delivery_proofs" as never) as unknown as Query)
      .select("id, kind, created_at, reason, superseded_at, storage_path").eq("order_id", orderId).order("created_at", { ascending: false });
    if (error || !data) { setRead({ state: "off" }); return; }
    paths.current = new Map(data.filter((r) => r.storage_path).map((r) => [r.id, r.storage_path as string]));
    const rows = data.map((r) => ({ id: r.id, kind: r.kind, created_at: r.created_at, reason: r.reason, current: !r.superseded_at }));
    setRead({ state: "on", rows, photo: rows.find((r) => r.kind === "photo" && r.current) ?? null, waiver: rows.find((r) => r.kind === "waiver" && r.current) ?? null });
  }, [orderId]);
  React.useEffect(() => {
    if (!enabled) return;
    const first = setTimeout(() => void load(), 0);
    return () => clearTimeout(first);
  }, [enabled, load]);

  /** A five-minute link to one photo, or null when it cannot be opened (no access, file missing, offline). */
  const open = React.useCallback(async (id: string): Promise<string | null> => {
    const path = paths.current.get(id);
    if (!path) return null;
    const { data } = await createClient().storage.from("delivery-proofs").createSignedUrl(path, 300);
    return data?.signedUrl ?? null;
  }, []);
  return { read, reload: load, open };
}
