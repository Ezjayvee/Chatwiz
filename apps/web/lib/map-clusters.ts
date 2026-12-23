type Pixel = { x: number; y: number };

// Anchor buckets to projected world pixels so panning never changes the grouping.
export function clusterPoints<T>(points: T[], project: (point: T) => Pixel, radius = 48) {
  type Cluster = { anchor: Pixel; items: T[] };
  const buckets = new Map<string, Cluster[]>();
  const clusters: Cluster[] = [];
  for (const point of points) {
    const pixel = project(point);
    const x = Math.floor(pixel.x / radius);
    const y = Math.floor(pixel.y / radius);
    let match: Cluster | undefined;
    for (let dx = -1; dx <= 1 && !match; dx++) {
      for (let dy = -1; dy <= 1 && !match; dy++) {
        match = buckets.get([x + dx, y + dy].join(","))?.find(({ anchor }) =>
          Math.hypot(pixel.x - anchor.x, pixel.y - anchor.y) < radius);
      }
    }
    if (match) match.items.push(point);
    else {
      const key = [x, y].join(",");
      const cluster = { anchor: pixel, items: [point] };
      buckets.set(key, [...(buckets.get(key) ?? []), cluster]);
      clusters.push(cluster);
    }
  }
  return clusters.map(cluster => cluster.items);
}
