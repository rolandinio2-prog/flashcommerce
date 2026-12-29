import { apiRequest } from "./flash-api";

// R5c: product videos managed from Ops.
export type VideoStatus = "UPLOADING" | "PROCESSING" | "READY" | "ERROR";

export interface OpsVideo {
  id: string;
  productId: string;
  productName: string;
  status: VideoStatus;
  durationSeconds: number | null;
  title: string | null;
  published: boolean;
  sortOrder: number;
  views: number;
  adds: number;
  error: string | null;
  createdAt: string;
  playback: { kind: "file" | "iframe"; src: string; posterUrl: string | null } | null;
}

export interface OpsVideoList {
  provider: "SIMULATED" | "CLOUDFLARE" | null;
  enabled: boolean;
  limit: number;
  used: number;
  maxSeconds: number;
  maxBytes: number;
  videos: OpsVideo[];
}

interface UploadTicket {
  id: string;
  upload: { provider: "SIMULATED" | "CLOUDFLARE"; url: string; method: "POST"; format: "raw" | "form" };
}

/** R5c: a product video as the catalog and the feed return it. */
export interface ProductVideo {
  id: string;
  kind: "file" | "iframe";
  src: string;
  posterUrl: string | null;
  durationSeconds: number | null;
}
export interface FeedVideo extends ProductVideo {
  title: string | null;
  product: { id: string; name: string; imageUrl: string | null; price: number; currency: string; available: boolean };
}

const STORE = "/api/v1/catalog/videos";

/** The videos of a store that are ready to play. */
export async function getVideosFeed(tenant: string, branch: string, signal?: AbortSignal): Promise<FeedVideo[]> {
  const { videos } = await apiRequest<{ videos: (Omit<FeedVideo, "kind" | "src" | "posterUrl"> & { playback: Pick<ProductVideo, "kind" | "src" | "posterUrl"> | null })[] }>(
    `${STORE}?tenant=${encodeURIComponent(tenant)}&branch=${encodeURIComponent(branch)}`, { cache: "no-store", signal });
  return videos.flatMap((v) => (v.playback ? [{ ...v, ...v.playback }] : []));
}

/** Counts a view or an add from the store. Only a statistic: it never blocks the shopper, even when it fails. */
export function trackVideo(id: string, type: "view" | "add") {
  // `keepalive`: it is sent even when the tap leaves the page.
  void apiRequest(`${STORE}/${encodeURIComponent(id)}/events`, { method: "POST", body: JSON.stringify({ type }), keepalive: true }).catch(() => undefined);
}

const BASE = "/api/v1/ops/videos";

export const videosOps = {
  list: () => apiRequest<OpsVideoList>(BASE, { cache: "no-store" }),
  update: (id: string, body: { published?: boolean; sortOrder?: number; title?: string | null; productId?: string }) =>
    apiRequest<OpsVideo>(`${BASE}/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  remove: (id: string) => apiRequest<{ deleted: boolean }>(`${BASE}/${id}`, { method: "DELETE" }),

  /** Creates the video and sends the file to the provider. Progress is reported 0..1. */
  async upload(input: { productId: string; title: string; file: File; durationSeconds: number | null }, onProgress: (p: number) => void) {
    const ticket = await apiRequest<UploadTicket>(BASE, {
      method: "POST",
      body: JSON.stringify({ productId: input.productId, title: input.title || undefined, durationSeconds: input.durationSeconds ?? undefined }),
    });
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", ticket.upload.url);
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) return resolve();
        let msg = "No se pudo subir el video.";
        try {
          const b = JSON.parse(xhr.responseText) as { message?: string | string[] };
          if (b.message) msg = Array.isArray(b.message) ? b.message.join(" ") : b.message;
        } catch { /* keep the generic message */ }
        reject(new Error(msg));
      };
      xhr.onerror = () => reject(new Error("Se cortó la conexión al subir el video."));
      if (ticket.upload.format === "raw") {
        xhr.withCredentials = true;
        xhr.setRequestHeader("Content-Type", input.file.type || "video/mp4");
        xhr.send(input.file);
      } else {
        const form = new FormData();
        form.append("file", input.file);
        xhr.send(form);
      }
    }).catch(async (e: unknown) => {
      // Leave no half-created video behind.
      await videosOps.remove(ticket.id).catch(() => undefined);
      throw e;
    });
    return ticket.id;
  },
};

/** Reads a local video's duration before uploading (null when the browser cannot tell). */
export function readDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    v.preload = "metadata";
    const done = (d: number | null) => {
      URL.revokeObjectURL(url);
      resolve(d);
    };
    v.onloadedmetadata = () => done(Number.isFinite(v.duration) ? v.duration : null);
    v.onerror = () => done(null);
    v.src = url;
  });
}
