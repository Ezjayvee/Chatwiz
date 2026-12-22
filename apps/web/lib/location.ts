export type CoarsePoint = { latCell: number; lonCell: number };
export type GpsFix = { latitude: number; longitude: number; accuracy: number };

export function gpsFix({ coords }: GeolocationPosition): GpsFix {
  return { latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy };
}

export function coarsePoint({ latitude, longitude }: GpsFix): CoarsePoint {
  return {
    latCell: Math.min(899, Math.max(-900, Math.floor(latitude * 10))),
    lonCell: Math.min(1799, Math.max(-1800, Math.floor(longitude * 10)))
  };
}

export function locationError(error: GeolocationPositionError) {
  return new Error(error.code === 1
    ? "Location permission is off. You can still use the community feed."
    : "Your location is unavailable right now.");
}

export function currentLocation(): Promise<GpsFix> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Location is unavailable in this browser. You can still use the community feed."));
      return;
    }
    navigator.geolocation.getCurrentPosition(position => resolve(gpsFix(position)), error => reject(locationError(error)), {
      enableHighAccuracy: true, timeout: 15_000, maximumAge: 15_000
    });
  });
}

export async function coarseLocation(): Promise<CoarsePoint> {
  return coarsePoint(await currentLocation());
}
