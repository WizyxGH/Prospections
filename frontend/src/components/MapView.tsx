import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Expand, Layers, MapPin, Minimize2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { clusterByPixelGrid, type MapCluster } from "@/lib/map-clusters";
import { DEFAULT_MAP_CENTER } from "@/lib/geo";

export interface MapMarkerItem<T> {
  id: string;
  title: string;
  subtitle: string;
  score: number;
  latitude: number;
  longitude: number;
  badge?: string;
  data: T;
}

interface MapViewProps<T> {
  items: MapMarkerItem<T>[];
  unlocatedCount: number;
  entityLabel: string;
  onOpenItem: (item: T) => void;
}

type MapStyle = "plan" | "satellite";

const CLUSTER_CELL_PX = 56;
const MAX_CLUSTER_ZOOM = 16;

function tileConfig(style: MapStyle): { url: string; attribution: string; maxZoom: number } {
  if (style === "satellite") {
    return {
      url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      attribution: "Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics",
      maxZoom: 19,
    };
  }
  return {
    url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: "&copy; OpenStreetMap contributors",
    maxZoom: 19,
  };
}

function escapeHtml(raw: string): string {
  return (raw || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildMarkerIcon<T>(cluster: MapCluster<MapMarkerItem<T>>): L.DivIcon {
  const count = cluster.items.length;
  const topScore = Math.max(...cluster.items.map((i) => i.score || 0));
  const bg =
    topScore >= 75 ? "#0f172a" : topScore >= 55 ? "#1d4ed8" : "#475569";

  if (count > 1) {
    return L.divIcon({
      className: "",
      iconSize: [38, 38],
      iconAnchor: [19, 19],
      html: `<div style="width:38px;height:38px;border-radius:9999px;background:${bg};color:#fff;border:2.5px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,.28);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:12px;cursor:pointer;">${count}</div>`,
    });
  }

  const single = cluster.items[0];
  const label = single.score > 0 ? `${Math.round(single.score)}` : "•";
  return L.divIcon({
    className: "",
    iconSize: [34, 24],
    iconAnchor: [17, 12],
    html: `<div title="${escapeHtml(single.title)}" style="height:24px;min-width:34px;padding:0 7px;border-radius:9999px;background:${bg};color:#fff;border:2px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.25);display:inline-flex;align-items:center;justify-content:center;font-weight:700;font-size:11px;cursor:pointer;white-space:nowrap;">${label}</div>`,
  });
}

export function MapView<T>({ items, unlocatedCount, entityLabel, onOpenItem }: MapViewProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const tilesRef = useRef<L.TileLayer | null>(null);
  const [mapStyle, setMapStyle] = useState<MapStyle>("plan");
  const [fullscreen, setFullscreen] = useState(false);
  const [selectedCluster, setSelectedCluster] = useState<MapMarkerItem<T>[] | null>(null);

  const itemsSignature = useMemo(
    () => items.slice(0, 50).map((i) => i.id).join("|") + `::${items.length}`,
    [items]
  );

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, { scrollWheelZoom: true }).setView(
      [DEFAULT_MAP_CENTER[0], DEFAULT_MAP_CENTER[1]],
      12
    );
    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);
    return () => {
      map.stop();
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
      tilesRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tilesRef.current) tilesRef.current.remove();
    const cfg = tileConfig(mapStyle);
    tilesRef.current = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: cfg.maxZoom,
      updateWhenIdle: true,
      keepBuffer: 2,
    }).addTo(map);
  }, [mapStyle]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (selectedCluster) setSelectedCluster(null);
        else if (fullscreen) setFullscreen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fullscreen, selectedCluster]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const timer = setTimeout(() => {
      map.invalidateSize();
    }, 180);
    return () => clearTimeout(timer);
  }, [fullscreen]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || items.length === 0) return;
    const bounds = L.latLngBounds(items.map((i) => [i.latitude, i.longitude] as [number, number]));
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 13, animate: false });
    }
  }, [itemsSignature]);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;

    const renderClusters = () => {
      layer.clearLayers();
      const mapBounds = map.getBounds().pad(0.15);
      const south = mapBounds.getSouth();
      const north = mapBounds.getNorth();
      const west = mapBounds.getWest();
      const east = mapBounds.getEast();
      const visible: MapMarkerItem<T>[] = [];
      for (const i of items) {
        if (i.latitude >= south && i.latitude <= north && i.longitude >= west && i.longitude <= east) {
          visible.push(i);
        }
      }
      const zoom = map.getZoom();
      const clusters = clusterByPixelGrid(
        visible,
        (i) => [i.latitude, i.longitude],
        (lat, lng) => {
          const pt = map.project([lat, lng], zoom);
          return [pt.x, pt.y];
        },
        CLUSTER_CELL_PX
      );

      for (const c of clusters) {
        const marker = L.marker([c.latitude, c.longitude], { icon: buildMarkerIcon(c) });
        marker.on("click", () => {
          if (c.items.length > 1 && map.getZoom() < MAX_CLUSTER_ZOOM) {
            const subBounds = L.latLngBounds(c.items.map((x) => [x.latitude, x.longitude] as [number, number]));
            const sameSpot =
              subBounds.getNorthEast().equals(subBounds.getSouthWest());
            if (!sameSpot) {
              map.fitBounds(subBounds, { padding: [48, 48], maxZoom: MAX_CLUSTER_ZOOM });
              return;
            }
          }
          setSelectedCluster([...c.items]);
        });
        marker.addTo(layer);
      }
    };

    renderClusters();
    setSelectedCluster(null);
    map.on("moveend zoomend", renderClusters);
    return () => {
      map.off("moveend zoomend", renderClusters);
    };
  }, [items]);

  return (
    <div
      className={
        fullscreen
          ? "fixed inset-0 z-50 flex flex-col bg-background"
          : "relative overflow-hidden rounded-xl border bg-card shadow-xs"
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/30 px-3 py-2 text-xs">
        <div className="flex items-center gap-2 text-muted-foreground">
          <MapPin className="h-3.5 w-3.5 text-primary" />
          <span>
            <strong className="text-foreground">{items.length}</strong> {entityLabel} géolocalisée(s)
            {unlocatedCount > 0 && ` · ${unlocatedCount} sans coordonnées précises`}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant={mapStyle === "plan" ? "secondary" : "ghost"}
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => setMapStyle("plan")}
          >
            <Layers className="mr-1 h-3 w-3" />
            Plan
          </Button>
          <Button
            type="button"
            variant={mapStyle === "satellite" ? "secondary" : "ghost"}
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => setMapStyle("satellite")}
          >
            Satellite
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => setFullscreen((f) => !f)}
            title={fullscreen ? "Quitter le plein écran (Échap)" : "Plein écran"}
          >
            {fullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Expand className="h-3.5 w-3.5" />}
          </Button>
        </div>
      </div>

      <div className="relative flex-1">
        <div
          ref={containerRef}
          className={fullscreen ? "h-[calc(100vh-44px)] w-full" : "h-[520px] w-full"}
        />

        {selectedCluster && selectedCluster.length > 0 && (
          <div className="absolute right-3 bottom-3 left-3 z-[450] max-h-64 overflow-y-auto rounded-xl border bg-background/95 p-3 shadow-xl backdrop-blur-md sm:left-auto sm:w-96">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">
                {selectedCluster.length > 1
                  ? `${selectedCluster.length} ${entityLabel} à cet endroit`
                  : selectedCluster[0].title}
              </span>
              <button
                type="button"
                onClick={() => setSelectedCluster(null)}
                className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label="Fermer l'aperçu"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="space-y-1.5">
              {selectedCluster.slice(0, 30).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onOpenItem(item.data)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg border bg-card p-2 text-left text-xs transition-colors hover:bg-accent"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="truncate font-semibold text-foreground">{item.title}</div>
                    <div className="truncate text-[11px] text-muted-foreground">{item.subtitle}</div>
                    {item.badge && (
                      <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
                        {item.badge}
                      </Badge>
                    )}
                  </div>
                </button>
              ))}
              {selectedCluster.length > 30 && (
                <p className="pt-1 text-center text-[11px] text-muted-foreground">
                  Affichage des 30 premières sur {selectedCluster.length} — filtrez pour affiner.
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
