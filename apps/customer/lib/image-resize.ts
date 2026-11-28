/**
 * Shrinks a photo in the browser before upload: longest side at most `maxSide` pixels, re-encoded
 * as WEBP (JPEG when the browser cannot encode WEBP). Re-encoding also drops EXIF metadata such as
 * the GPS position of the phone that took the photo.
 */
export async function resizeImage(file: File, maxSide = 1000, quality = 0.82): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error("Elige una imagen JPG, PNG o WEBP.");
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Este navegador no puede preparar la imagen.");
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const encode = (type: string) =>
      new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
    const blob = (await encode("image/webp")) ?? (await encode("image/jpeg"));
    // Some browsers silently fall back to PNG when WEBP is not supported.
    const out = blob && blob.type === "image/webp" ? blob : ((await encode("image/jpeg")) ?? blob);
    if (!out) throw new Error("No se pudo preparar la imagen.");
    if (out.size > 500_000) throw new Error("La imagen sigue siendo muy pesada; usa una foto más pequeña.");
    return out;
  } finally {
    bitmap.close();
  }
}
