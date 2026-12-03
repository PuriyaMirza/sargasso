// Key coastal cities shown as small labeled dots on the map, so people can
// find their bearings. Tier 1 shows from the start; tier 2 appears once the
// map is zoomed in a little, so the overview stays uncluttered. The map also
// hides any label that would overlap one listed before it (tier 1 first).
// Coordinates are city centres, to two decimals (about 1 km).

// side: which side of the dot the name goes on. "left" for towns on
// east-facing coasts (e.g. the Mexican Caribbean), so the name sits over land
// instead of covering the water we're showing.
// focus: a key coast with a detailed breakdown below the map when picked
// under "Near a place" (the last 30 days and every month since 2016). pipeline/summary.py
// reads this flag too, so keep `focus: true` on the same line as the name.
export type City = { name: string; lon: number; lat: number; tier: 1 | 2; side?: "left" | "right"; focus?: true };

export const CITIES: readonly City[] = [
  // Tier 1: big cities and main hubs, spread out so labels don't overlap at
  // phone width when zoomed out.
  { name: "Miami", lon: -80.19, lat: 25.76, tier: 1, side: "left" },
  { name: "Tampa", lon: -82.46, lat: 27.95, tier: 1 },
  { name: "New Orleans", lon: -90.07, lat: 29.95, tier: 1 },
  { name: "Havana", lon: -82.37, lat: 23.11, tier: 1 },
  { name: "Cancún", lon: -86.85, lat: 21.16, tier: 1, side: "left", focus: true },
  { name: "Kingston", lon: -76.79, lat: 17.97, tier: 1 },
  { name: "San Juan", lon: -66.11, lat: 18.47, tier: 1, focus: true },
  { name: "Bridgetown", lon: -59.62, lat: 13.1, tier: 1, focus: true },
  { name: "Port of Spain", lon: -61.52, lat: 10.66, tier: 1 },
  { name: "Cartagena", lon: -75.51, lat: 10.39, tier: 1 },
  // Tier 2: beach towns, smaller capitals and cities too close to a tier 1
  // label, shown when zoomed in.
  { name: "Houston", lon: -95.37, lat: 29.76, tier: 2 },
  { name: "Nassau", lon: -77.34, lat: 25.05, tier: 2 },
  { name: "Santo Domingo", lon: -69.93, lat: 18.49, tier: 2 },
  { name: "Key West", lon: -81.78, lat: 24.56, tier: 2 },
  { name: "Galveston", lon: -94.8, lat: 29.3, tier: 2 },
  { name: "Veracruz", lon: -96.13, lat: 19.17, tier: 2, side: "left" },
  { name: "Playa del Carmen", lon: -87.08, lat: 20.63, tier: 2, side: "left", focus: true },
  { name: "Cozumel", lon: -86.95, lat: 20.51, tier: 2 },
  { name: "Tulum", lon: -87.46, lat: 20.21, tier: 2, side: "left", focus: true },
  { name: "Belize City", lon: -88.2, lat: 17.5, tier: 2, side: "left" },
  { name: "George Town", lon: -81.38, lat: 19.29, tier: 2 },
  { name: "Montego Bay", lon: -77.92, lat: 18.47, tier: 2 },
  { name: "Port-au-Prince", lon: -72.34, lat: 18.54, tier: 2 },
  { name: "Punta Cana", lon: -68.37, lat: 18.58, tier: 2, side: "left" },
  { name: "Charlotte Amalie", lon: -64.93, lat: 18.34, tier: 2 },
  { name: "St. John’s", lon: -61.85, lat: 17.12, tier: 2 },
  { name: "Pointe-à-Pitre", lon: -61.53, lat: 16.24, tier: 2 },
  { name: "Fort-de-France", lon: -61.07, lat: 14.6, tier: 2 },
  { name: "Castries", lon: -60.99, lat: 14.01, tier: 2 },
  { name: "Willemstad", lon: -68.93, lat: 12.11, tier: 2 },
];

// Tier 2 appears at this zoom and above (the overview opens at about zoom 3 on a phone, 4 on desktop).
export const TIER2_ZOOM = 5;

/** Whether a city's label should show at this zoom level. */
export function cityVisible(city: City, zoom: number): boolean {
  return city.tier === 1 || zoom >= TIER2_ZOOM;
}
