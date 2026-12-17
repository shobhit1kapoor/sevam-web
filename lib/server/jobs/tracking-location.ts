// Only share recent coordinates while a worker is travelling to or servicing a job.
export function trackingLocation(
  status: string, workerStatus: string | null | undefined,
  worker: { lat: number | null; lng: number | null; lastLocUpdateMs: bigint } | null,
  now = Date.now(),
): { lat: number; lng: number } | null {
  if (!["ACCEPTED", "IN_PROGRESS"].includes(status) ||
    !["ON_THE_WAY", "ARRIVED", "STARTED"].includes(workerStatus ?? "") ||
    !worker || worker.lat == null || worker.lng == null) return null;
  const age = now - Number(worker.lastLocUpdateMs);
  if (!Number.isFinite(worker.lat) || !Number.isFinite(worker.lng) ||
    Math.abs(worker.lat) > 90 || Math.abs(worker.lng) > 180 || age < 0 || age > 120_000) return null;
  return { lat: worker.lat, lng: worker.lng };
}
