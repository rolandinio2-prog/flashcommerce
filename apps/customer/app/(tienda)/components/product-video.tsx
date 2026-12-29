"use client";

import { useEffect, useRef } from "react";

import type { ProductVideo } from "../../../lib/videos-api";

/** Simulated videos are served by the API on the same origin (/api/v1/...); Stream videos are absolute URLs. */
export const videoSrc = (src: string) => src;

export const videoLength = (s: number | null) =>
  s == null ? "" : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

/** Muted, looping, vertical player. Plays only while `active`. */
export function ProductVideoPlayer({ video, active, label, className = "" }: { video: ProductVideo; active: boolean; label: string; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (active) void el.play().catch(() => undefined);
    else el.pause();
  }, [active]);
  if (video.kind === "iframe")
    return active ? (
      <iframe
        src={video.src}
        title={label}
        className={`h-full w-full border-0 ${className}`}
        allow="autoplay; encrypted-media; picture-in-picture"
        loading="lazy"
      />
    ) : (
      // eslint-disable-next-line @next/next/no-img-element -- Stream thumbnail
      <img src={video.posterUrl ?? ""} alt={label} className={`h-full w-full object-cover ${className}`} />
    );
  return (
    <video
      ref={ref}
      src={videoSrc(video.src)}
      poster={video.posterUrl ? videoSrc(video.posterUrl) : undefined}
      aria-label={label}
      className={`h-full w-full object-cover ${className}`}
      muted
      loop
      playsInline
      preload="metadata"
    />
  );
}
