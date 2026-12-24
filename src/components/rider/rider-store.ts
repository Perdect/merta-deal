"use client";
import { create } from "zustand";
import type { DeliveryPartner, RiderStats, TrackingLocation } from "@/types/app";

export type GpsFix = { lat: number; lng: number; accuracy: number | null; heading: number | null; speed: number | null; at: number };
export type GpsStatus = "idle" | "starting" | "watching" | "denied" | "unavailable" | "error";
export type GpsState = { status: GpsStatus; fix: GpsFix | null; lastSentAt: number | null; sendError: string | null; error: string | null };
/** Realtime channel state as supabase-js reports it: `live` = subscribed, `offline` = errored / timed out / closed. */
export type RealtimeState = "connecting" | "live" | "offline";

/**
 * Client mirror of the rider's row + live GPS state. The database is the source of truth
 * (delivery_partners row, rider_dashboard_stats RPC); this store lets the top bar, home screen
 * and GPS streamer share one view of "am I online / on a delivery / where am I".
 */
type RiderState = {
  rider: DeliveryPartner | null;
  stats: RiderStats | null;
  isOnline: boolean;
  activeDelivery: boolean;
  /** 0078: the rider chose "go offline after current deliveries" (the database's own flag; no new requests come). */
  offlineAfter: boolean;
  /** Bumped by realtime events on delivery_assignments (and on reconnect / resume) so screens refetch. */
  assignmentsVersion: number;
  realtime: RealtimeState;
  gps: GpsState;
  /** The online switch is being changed (shared by the header switch and the home screen's big button, so a second tap waits). */
  onlineBusy: boolean;
  /** Why the last attempt to go online did not work, as a dictionary key; cleared by the next attempt. */
  onlineError: string | null;
  hydrate: (rider: DeliveryPartner, activeDelivery: boolean) => void;
  setRider: (rider: DeliveryPartner) => void;
  setStats: (stats: RiderStats | null) => void;
  setOnline: (v: boolean) => void;
  setOfflineAfter: (v: boolean) => void;
  setActiveDelivery: (v: boolean) => void;
  bumpAssignments: () => void;
  setRealtime: (v: RealtimeState) => void;
  setGps: (patch: Partial<GpsState>) => void;
  setOnlineBusy: (busy: boolean, error?: string | null) => void;
};

/** The row's flag when the row carries one (a database without 0078 does not), else what was known. */
const finishing = (r: DeliveryPartner | null | undefined, known: boolean) => {
  const v = (r as { offline_after_deliveries?: unknown } | null | undefined)?.offline_after_deliveries;
  return typeof v === "boolean" ? v : known;
};

const idleGps: GpsState = { status: "idle", fix: null, lastSentAt: null, sendError: null, error: null };

export const useRiderStore = create<RiderState>((set) => ({
  rider: null,
  stats: null,
  isOnline: false,
  activeDelivery: false,
  offlineAfter: false,
  assignmentsVersion: 0,
  realtime: "connecting",
  gps: idleGps,
  onlineBusy: false,
  onlineError: null,
  hydrate: (rider, activeDelivery) => set((s) => ({ rider, isOnline: rider.is_online, activeDelivery, offlineAfter: rider.is_online && finishing(rider, s.offlineAfter) })),
  setRider: (rider) => set((s) => ({ rider, isOnline: rider.is_online, offlineAfter: rider.is_online && finishing(rider, s.offlineAfter) })),
  setStats: (stats) => set((s) => ({ stats, activeDelivery: stats ? stats.active > 0 : s.activeDelivery, isOnline: stats ? stats.rider.is_online : s.isOnline, rider: stats ? stats.rider : s.rider,
    offlineAfter: stats ? stats.rider.is_online && finishing(stats.rider, s.offlineAfter) : s.offlineAfter })),
  setOnline: (isOnline) => set((s) => ({ isOnline, offlineAfter: isOnline ? s.offlineAfter : false, rider: s.rider ? { ...s.rider, is_online: isOnline } : s.rider })),
  setOfflineAfter: (offlineAfter) => set((s) => ({ offlineAfter, rider: s.rider ? ({ ...s.rider, offline_after_deliveries: offlineAfter } as DeliveryPartner) : s.rider })),
  setActiveDelivery: (activeDelivery) => set({ activeDelivery }),
  bumpAssignments: () => set((s) => ({ assignmentsVersion: s.assignmentsVersion + 1 })),
  setRealtime: (realtime) => set({ realtime }),
  setGps: (patch) => set((s) => ({ gps: { ...s.gps, ...patch } })),
  setOnlineBusy: (onlineBusy, error) => set((s) => ({ onlineBusy, onlineError: error === undefined ? s.onlineError : error })),
}));

/** Converts the latest browser fix into the shape `LiveMap` expects. */
export function fixToTrackingLocation(fix: GpsFix | null): TrackingLocation | null {
  if (!fix) return null;
  return { lat: fix.lat, lng: fix.lng, heading: fix.heading, speed_mps: fix.speed, accuracy_m: fix.accuracy, recorded_at: new Date(fix.at).toISOString() };
}

/** A fix older than this is reported as stale: the browser throttles hidden tabs and loses the signal indoors. */
export const GPS_STALE_MS = 30_000;
