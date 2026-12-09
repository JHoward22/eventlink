/** Largest flyer side, in pixels: sharp on phones and big screens, small enough to load fast. */
export const FLYER_MAX_SIDE = 1600;
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

/**
 * A picked flyer, shrunk to at most FLYER_MAX_SIDE on its longest side and saved as a JPEG, so
 * uploads stay small (storage and data on the free plan) whatever the phone camera produced.
 */
export async function shrinkImage(file: File, maxSide = FLYER_MAX_SIDE): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp|heic|heif|gif)$/i.test(file.type))
    throw new Error("Pick an image file (JPG, PNG or WebP).");
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("That image couldn't be opened. Try a JPG or PNG."));
      img.src = url;
    });
    const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight, 1));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("That image couldn't be prepared on this device.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!blob) throw new Error("That image couldn't be prepared on this device.");
    if (blob.size > MAX_UPLOAD_BYTES) throw new Error("That image is too large. Try a smaller one.");
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}
