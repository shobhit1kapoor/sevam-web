// Only share recent coordinates while a worker is travelling to or servicing a job.
export function trackingLocation(
  status: string, workerStatus: string | null | undefined,
  assignment: { sharedLat: number | null; sharedLng: number | null; sharedLocationMs: bigint | null } | null,
  now = Date.now(),
): { lat: number; lng: number } | null {
  if (!["ACCEPTED", "IN_PROGRESS"].includes(status) ||
    !["ON_THE_WAY", "ARRIVED", "STARTED"].includes(workerStatus ?? "") ||
    !assignment || assignment.sharedLat == null || assignment.sharedLng == null || assignment.sharedLocationMs == null) return null;
  const age = now - Number(assignment.sharedLocationMs);
  if (!Number.isFinite(assignment.sharedLat) || !Number.isFinite(assignment.sharedLng) ||
    Math.abs(assignment.sharedLat) > 90 || Math.abs(assignment.sharedLng) > 180 || age < 0 || age > 120_000) return null;
  return { lat: assignment.sharedLat, lng: assignment.sharedLng };
}
