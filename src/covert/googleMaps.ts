export function googleMapsEmbedUrl(query: string, apiKey?: string | null) {
  const key = apiKey?.trim();
  const location = query.trim();
  if (!key || !location) return null;
  const params = new URLSearchParams({ key, q: location, zoom: "15", maptype: "roadmap" });
  return `https://www.google.com/maps/embed/v1/place?${params.toString()}`;
}
