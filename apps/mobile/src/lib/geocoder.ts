export interface GeocodeResult {
  latitude: number;
  longitude: number;
  displayName: string;
}

/**
 * Geocodes any city, neighborhood, or street address worldwide via OpenStreetMap Nominatim.
 */
export async function searchOpenStreetMapPlace(query: string): Promise<GeocodeResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(trimmed)}`;
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'ChargeShareMobile/1.0'
    },
    signal: AbortSignal.timeout(5000)
  });
  if (!res.ok) {
    throw new Error(`Address lookup failed (${res.status})`);
  }
  const rows = (await res.json()) as Array<{
    lat: string;
    lon: string;
    display_name: string;
  }>;
  return rows.map((r) => ({
    latitude: Number(r.lat),
    longitude: Number(r.lon),
    displayName: r.display_name
  }));
}
