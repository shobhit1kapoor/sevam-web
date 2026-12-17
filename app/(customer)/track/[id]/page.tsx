"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams } from "next/navigation";
import { createClient } from "@/lib/db/supabase";
import { getJobDetails } from "@/server/actions/jobs/customer-jobs";
import { LazyTrackingMap as TrackingMap, MapSkeleton } from "@/components/maps";
import { MapErrorBoundary } from "@/components/MapErrorBoundary";
import { Suspense } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui";
import { PageSpinner } from "@/components/ui";
import { JOB_STATUS_LABEL, JOB_STATUS_COLOR } from "@/types/job";
import { formatPrice } from "@/lib/utils/pricing";
import type { JobDetails } from "@/types/job";
import type { LatLng } from "@/types/job";
import { requestJobOtp } from "@/server/actions/jobs/request-job-otp";

export default function TrackJobPage() {
  const { id }    = useParams<{ id: string }>();
  const [job,       setJob]       = useState<JobDetails | null>(null);
  const [worker,    setWorker]    = useState<LatLng | undefined>(undefined);
  const [loading,   setLoading]   = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sendingCode, setSendingCode] = useState(false);
  const [codeMessage, setCodeMessage] = useState<string | null>(null);

  async function sendCode(kind: "START" | "COMPLETION") {
    if (sendingCode) return;
    setSendingCode(true);
    setCodeMessage(null);
    try {
      const result = await requestJobOtp(id, kind);
      setCodeMessage(result.ok ? "Code sent to your registered phone." : result.error ?? "Could not send the code.");
    } catch {
      setCodeMessage("Could not send the code. Please retry.");
    } finally {
      setSendingCode(false);
    }
  }

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const result = await getJobDetails(id);
      if (result.ok) {
        setJob(result.data);
        if (result.data.workerLat != null && result.data.workerLng != null) {
          setWorker({ lat: result.data.workerLat, lng: result.data.workerLng });
        }
      } else {
        setLoadError(result.error ?? "Failed to load job");
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to load job");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) void load(); }, 15000);
    return () => clearInterval(timer);
  }, [load]);

  // Realtime worker location
  useEffect(() => {
    if (!id) return;
    const supabase = createClient();
    const channel = supabase
      .channel(`job:${id}`)
      .on("broadcast", { event: "WORKER_LOCATION" }, ({ payload }: { payload: Record<string, unknown> }) => {
        if (payload?.lat != null && payload?.lng != null) {
          setWorker({ lat: payload.lat as number, lng: payload.lng as number });
        }
      })
      .subscribe();

    return () => { void supabase.removeChannel(channel); };
  }, [id]);

  if (loading) return <PageSpinner />;

  if (loadError || !job) {
    return (
      <div className="py-20 text-center text-muted">
        <p className="text-4xl mb-3">⚠️</p>
        <p className="font-medium">Failed to load job</p>
        <p className="text-sm mt-1">{loadError}</p>
      </div>
    );
  }

  const isPending = job.status === "PENDING";
  const isActive  = ["ACCEPTED", "IN_PROGRESS"].includes(job.status);

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex items-center gap-3">
        <h1 className="text-xl font-bold text-foreground">Track Job</h1>
        <Badge variant={JOB_STATUS_COLOR[job.status]}>
          {JOB_STATUS_LABEL[job.status]}
        </Badge>
      </div>

      {/* Map */}
      <MapErrorBoundary>
        <Suspense fallback={<MapSkeleton height={320} />}>
          <TrackingMap
            jobLocation={{ lat: job.lat, lng: job.lng }}
            workerLocation={worker}
            height="320px"
          />
        </Suspense>
      </MapErrorBoundary>

      {/* Job info */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Job Details</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p><span className="text-muted">Address:</span> {job.address}</p>
          <p><span className="text-muted">Description:</span> {job.description}</p>
          <p>
            <span className="text-muted">Price:</span>{" "}
            {job.finalPrice != null ? formatPrice(job.finalPrice) : `~${formatPrice(job.estimatedPrice)}`}
          </p>
        </CardContent>
      </Card>

      {/* Worker info */}
      {job.worker && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Your Worker</CardTitle>
          </CardHeader>
          <CardContent className="flex items-center gap-4">
            {job.worker.photoUrl ? (
              <img
                src={job.worker.photoUrl}
                alt={job.worker.name ?? "Worker"}
                className="h-12 w-12 rounded-full object-cover"
              />
            ) : (
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-xl font-bold text-primary">
                {(job.worker.name ?? "W").charAt(0).toUpperCase()}
              </div>
            )}
            <div>
              <p className="font-semibold">{job.worker.name ?? "Worker"}</p>
              <p className="text-sm text-muted">⭐ {job.worker.rating.toFixed(1)}</p>
              {isActive && (
                <a href={`tel:${job.worker.phone}`} className="text-sm text-primary underline">
                  {job.worker.phone}
                </a>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {isPending && (
        <p className="rounded-xl bg-primary/10 px-4 py-3 text-sm text-primary text-center">
          Looking for a worker near you…
        </p>
      )}
      {((job.status === "ACCEPTED" && job.workerStatus === "ARRIVED") ||
        (job.status === "IN_PROGRESS" && job.workerStatus === "STARTED")) && (
        <Card>
          <CardHeader><CardTitle className="text-base">Service verification</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted">Send a code to your registered phone. Share it only when the worker is ready to {job.status === "ACCEPTED" ? "start" : "complete"} the job.</p>
            <button type="button" disabled={sendingCode} className="rounded-lg bg-primary px-4 py-2 text-white disabled:opacity-50"
              onClick={() => void sendCode(job.status === "ACCEPTED" ? "START" : "COMPLETION")}>
              {sendingCode ? "Sending..." : "Send verification code"}
            </button>
            {codeMessage && <p role="status" className="text-sm">{codeMessage}</p>}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
