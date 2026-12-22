import {
  importLibrary,
  setOptions,
} from "@googlemaps/js-api-loader";

let configuredKey: string | null = null;

function configureGoogleMaps(apiKey: string) {
  const normalizedKey = apiKey.trim();

  if (!normalizedKey) {
    throw new Error(
      "NEXT_PUBLIC_FLASH_GOOGLE_MAPS_API_KEY is not configured",
    );
  }

  if (
    configuredKey &&
    configuredKey !== normalizedKey
  ) {
    throw new Error(
      "Google Maps was already configured with another browser key",
    );
  }

  if (!configuredKey) {
    setOptions({
      key: normalizedKey,
      v: "weekly",
    });

    configuredKey = normalizedKey;
  }
}

/** Map ID for maps with Advanced Markers. Google's DEMO_MAP_ID works until the real one is configured. */
export const GOOGLE_MAP_ID =
  process.env.NEXT_PUBLIC_FLASH_GOOGLE_MAPS_MAP_ID?.trim() || "DEMO_MAP_ID";

/** Maps plus the marker library, for maps where a point is dragged. */
export async function loadPickerMapLibraries(
  apiKey: string,
) {
  configureGoogleMaps(apiKey);

  const [maps, marker] =
    await Promise.all([
      importLibrary("maps"),
      importLibrary("marker"),
    ]);

  return {
    maps:
      maps as google.maps.MapsLibrary,

    marker:
      marker as google.maps.MarkerLibrary,
  };
}

export async function loadTrackingMapLibraries(
  apiKey: string,
) {
  configureGoogleMaps(apiKey);

  const [maps, geometry] =
    await Promise.all([
      importLibrary("maps"),
      importLibrary("geometry"),
    ]);

  return {
    maps:
      maps as google.maps.MapsLibrary,

    geometry:
      geometry as google.maps.GeometryLibrary,
  };
}
