/**
 * Regroupement des marqueurs de la carte par cases de pixels (repris de Maïoun).
 */

export interface MapCluster<T> {
  readonly latitude: number;
  readonly longitude: number;
  readonly items: readonly T[];
}

export type PixelProjection = (latitude: number, longitude: number) => readonly [number, number];

export function clusterByPixelGrid<T>(
  items: Iterable<T>,
  positionOf: (item: T) => readonly [number, number],
  project: PixelProjection,
  cellPx: number
): MapCluster<T>[] {
  const cells = new Map<string, { items: T[]; latitudes: number; longitudes: number }>();
  for (const item of items) {
    const [latitude, longitude] = positionOf(item);
    const [x, y] = project(latitude, longitude);
    const key = `${Math.floor(x / cellPx)}:${Math.floor(y / cellPx)}`;
    const cell = cells.get(key);
    if (cell === undefined) {
      cells.set(key, { items: [item], latitudes: latitude, longitudes: longitude });
    } else {
      cell.items.push(item);
      cell.latitudes += latitude;
      cell.longitudes += longitude;
    }
  }
  return [...cells.values()].map((cell) => ({
    latitude: cell.latitudes / cell.items.length,
    longitude: cell.longitudes / cell.items.length,
    items: cell.items,
  }));
}
