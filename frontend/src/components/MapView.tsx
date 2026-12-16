import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Expand, Home, Layers, MapPin, Minimize2, X } from "lucide-react";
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

export interface HomeLocation {
  lat: number;
  lng: number;
  address?: string;
}

interface MapViewProps<T> {
  items: MapMarkerItem<T>[];
  unlocatedCount: number;
  entityLabel: string;
  onOpenItem: (item: T) => void;
  homeLocation?: HomeLocation | null;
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

function buildMarkerIcon<T>(cluster: MapCluster<MapMarkerItem<T>>, isActive = false): L.DivIcon {
  const count = cluster.items.length;
  const topScore = Math.max(...cluster.items.map((i) => i.score || 0));
  const bg = isActive
    ? "#2563eb"
    : topScore >= 75
      ? "#0f172a"
      : topScore >= 55
        ? "#475569"
        : "#64748b";
  const ringShadow = isActive
    ? "0 0 0 4px rgba(37,99,235,0.35),0 4px 12px rgba(0,0,0,0.35)"
    : "0 3px 10px rgba(0,0,0,.28)";

  if (count > 1) {
    return L.divIcon({
      className: "",
      iconSize: [38, 38],
      iconAnchor: [19, 19],
      html: `<div style="width:38px;height:38px;border-radius:9999px;background:${bg};color:#fff;border:2.5px solid #fff;box-shadow:${ringShadow};transform:${isActive ? "scale(1.14)" : "scale(1)"};display:flex;align-items:center;justify-content:center;font-weight:700;font-size:12px;cursor:pointer;transition:transform .12s ease;">${count}</div>`,
    });
  }

  const single = cluster.items[0];
  const scoreTitle = single.score > 0 ? ` (Score ${Math.round(single.score)})` : "";
  return L.divIcon({
    className: "",
    iconSize: [24, 24],
    iconAnchor: [12, 22],
    html: `<div title="${escapeHtml(single.title + scoreTitle)}" style="width:22px;height:22px;border-radius:9999px 9999px 9999px 2px;transform:rotate(-45deg)${isActive ? " scale(1.2)" : ""};background:${bg};border:2.5px solid #fff;box-shadow:${ringShadow};display:flex;align-items:center;justify-content:center;cursor:pointer;transition:transform .12s ease;"><span style="width:6px;height:6px;border-radius:9999px;background:#fff;transform:rotate(45deg);"></span></div>`,
  });
}

export function MapView<T>({ items, unlocatedCount, entityLabel, onOpenItem, homeLocation }: MapViewProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const homeLayerRef = useRef<L.LayerGroup | null>(null);
  const tilesRef = useRef<L.TileLayer | null>(null);
  const [mapStyle, setMapStyle] = useState<MapStyle>("plan");
  const [fullscreen, setFullscreen] = useState(false);
  const showSidebar = false;
  const [visibleItems, setVisibleItems] = useState<MapMarkerItem<T>[]>(items);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [selectedCluster, setSelectedCluster] = useState<MapMarkerItem<T>[] | null>(null);
  const selectedIdsKey = useMemo(
    () => (selectedCluster ? selectedCluster.map((i) => i.id).sort().join("|") : ""),
    [selectedCluster]
  );
  const selectedIdsRef = useRef<string>("");
  selectedIdsRef.current = selectedIdsKey;
  const renderClustersRef = useRef<(() => void) | null>(null);

  const itemsSignature = useMemo(
    () => items.slice(0, 50).map((i) => i.id).join("|") + `::${items.length}`,
    [items]
  );

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const el = containerRef.current;
    const map = L.map(el, { scrollWheelZoom: true }).setView(
      [DEFAULT_MAP_CENTER[0], DEFAULT_MAP_CENTER[1]],
      12
    );
    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);
    homeLayerRef.current = L.layerGroup().addTo(map);
    const t0 = setTimeout(() => map.invalidateSize(), 60);
    const t1 = setTimeout(() => map.invalidateSize(), 260);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => map.invalidateSize());
      ro.observe(el);
    }
    return () => {
      clearTimeout(t0);
      clearTimeout(t1);
      ro?.disconnect();
      map.stop();
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
      homeLayerRef.current = null;
      tilesRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tilesRef.current) tilesRef.current.remove();
    const cfg = tileConfig(mapStyle);
    const layer = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: cfg.maxZoom,
      updateWhenIdle: false,
      keepBuffer: 2,
    });
    if (mapStyle === "plan") {
      let switchedFallback = false;
      layer.on("tileerror", () => {
        if (switchedFallback) return;
        switchedFallback = true;
        layer.setUrl("https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png");
      });
    }
    tilesRef.current = layer.addTo(map);
  }, [mapStyle]);

  useEffect(() => {
    const homeLayer = homeLayerRef.current;
    if (!homeLayer) return;
    homeLayer.clearLayers();
    if (!homeLocation || !Number.isFinite(homeLocation.lat) || !Number.isFinite(homeLocation.lng)) return;
    const homeIcon = L.divIcon({
      className: "",
      iconSize: [30, 30],
      iconAnchor: [15, 15],
      html: `<div title="Mon domicile" style="width:30px;height:30px;border-radius:9999px;background:#059669;color:#fff;border:2.5px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,0.35);display:flex;align-items:center;justify-content:center;cursor:pointer;"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg></div>`,
    });
    const marker = L.marker([homeLocation.lat, homeLocation.lng], {
      icon: homeIcon,
      zIndexOffset: 900,
    });
    const addrText = homeLocation.address ? `<br/><span style="opacity:.85">${escapeHtml(homeLocation.address)}</span>` : "";
    marker.bindTooltip(`<strong>Mon domicile</strong>${addrText}`, { direction: "top", offset: [0, -14] });
    marker.addTo(homeLayer);
  }, [homeLocation?.lat, homeLocation?.lng, homeLocation?.address]);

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
  }, [fullscreen, showSidebar]);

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
      const mapBounds = map.getBounds();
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
      setVisibleItems(visible);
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
        const cKey = c.items.map((i) => i.id).sort().join("|");
        const isActive = Boolean(selectedIdsRef.current && cKey === selectedIdsRef.current);
        const marker = L.marker([c.latitude, c.longitude], {
          icon: buildMarkerIcon(c, isActive),
          zIndexOffset: isActive ? 1000 : 0,
        });
        if (c.items.length === 1) {
          marker.bindTooltip(
            `<strong>${escapeHtml(c.items[0].title)}</strong><br/><span style="opacity:.8">${escapeHtml(c.items[0].subtitle)}</span>`,
            { direction: "top", offset: [0, -10] }
          );
        } else {
          marker.bindTooltip(`${c.items.length} ${entityLabel}`, { direction: "top", offset: [0, -14] });
        }
        marker.on("click", () => {
          if (c.items.length > 1 && map.getZoom() < MAX_CLUSTER_ZOOM) {
            const subBounds = L.latLngBounds(c.items.map((x) => [x.latitude, x.longitude] as [number, number]));
            const sameSpot =
              subBounds.getNorthEast().equals(subBounds.getSouthWest());
            if (!sameSpot) {
              map.fitBounds(subBounds, { padding: [48, 48], maxZoom: MAX_CLUSTER_ZOOM, animate: true });
              return;
            }
          }
          setSelectedCluster([...c.items]);
          if (c.items.length === 1) setHighlightedId(c.items[0].id);
        });
        marker.addTo(layer);
      }
    };

    renderClustersRef.current = renderClusters;
    renderClusters();
    setSelectedCluster(null);
    map.on("moveend zoomend", renderClusters);
    return () => {
      renderClustersRef.current = null;
      map.off("moveend zoomend", renderClusters);
    };
  }, [items]);

  useEffect(() => {
    renderClustersRef.current?.();
  }, [selectedIdsKey]);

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
            <strong className="text-foreground">{visibleItems.length}</strong> dans la zone ·{" "}
            <strong className="text-foreground">{items.length}</strong> {entityLabel} géolocalisée(s)
            {unlocatedCount > 0 && ` · ${unlocatedCount} sans coordonnées précises`}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {homeLocation && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2 text-xs text-emerald-700 border-emerald-200 hover:bg-emerald-50"
              onClick={() => mapRef.current?.setView([homeLocation.lat, homeLocation.lng], 14, { animate: true })}
              title={homeLocation.address ? `Centrer sur mon domicile (${homeLocation.address})` : "Centrer sur mon domicile"}
            >
              <Home className="mr-1 h-3 w-3" />
              Domicile
            </Button>
          )}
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

      <div className="relative flex flex-1 flex-col md:flex-row">
        {showSidebar && (
          <div className={fullscreen ? "h-56 w-full shrink-0 overflow-y-auto border-b bg-background/95 p-2.5 md:h-[calc(100vh-44px)] md:w-80 md:border-r md:border-b-0" : "h-56 w-full shrink-0 overflow-y-auto border-b bg-background/95 p-2.5 md:h-[520px] md:w-80 md:border-r md:border-b-0"}>
            <div className="mb-2 flex items-center justify-between px-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <span>Dans cette zone ({visibleItems.length})</span>
            </div>
            <div className="space-y-1.5">
              {visibleItems.slice(0, 60).map((item) => (
                <div
                  key={item.id}
                  onMouseEnter={() => {
                    setHighlightedId(item.id);
                    const map = mapRef.current;
                    if (map) map.panTo([item.latitude, item.longitude], { animate: true, duration: 0.25 });
                  }}
                  className={
                    highlightedId === item.id
                      ? "rounded-lg border border-primary bg-accent/60 p-2 text-xs transition-colors"
                      : "rounded-lg border bg-card p-2 text-xs transition-colors hover:bg-accent/40"
                  }
                >
                  <button
                    type="button"
                    onClick={() => onOpenItem(item.data)}
                    className="w-full text-left space-y-0.5"
                  >
                    <div className="line-clamp-1 font-semibold text-foreground">{item.title}</div>
                    <div className="line-clamp-1 text-[11px] text-muted-foreground">{item.subtitle}</div>
                    <div className="flex items-center gap-1.5 pt-0.5">
                      {item.score > 0 && (
                        <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                          {Math.round(item.score)}
                        </Badge>
                      )}
                      {item.badge && (
                        <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
                          {item.badge}
                        </Badge>
                      )}
                    </div>
                  </button>
                </div>
              ))}
              {visibleItems.length === 0 && (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  Dézoomez ou déplacez la carte pour voir les résultats dans la zone.
                </p>
              )}
              {visibleItems.length > 60 && (
                <p className="pt-1 text-center text-[11px] text-muted-foreground">
                  60 premiers résultats affichés sur {visibleItems.length} — zoomez pour affiner.
                </p>
              )}
            </div>
          </div>
        )}
        <div
          ref={containerRef}
          className={fullscreen ? "h-[calc(100vh-44px)] min-h-0 w-full flex-1" : "h-[520px] min-h-[520px] w-full md:flex-1"}
        />

        {selectedCluster && selectedCluster.length > 0 && (
          <div className="absolute inset-x-0 bottom-0 top-[42%] z-[450] flex flex-col border-t bg-background/95 shadow-2xl backdrop-blur-md sm:inset-x-auto sm:top-0 sm:bottom-0 sm:left-0 sm:w-88 sm:border-t-0 sm:border-r">
            <div className="flex shrink-0 items-center justify-between gap-2 border-b px-3.5 py-2.5">
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-foreground">
                  {selectedCluster.length > 1
                    ? `${selectedCluster.length} ${entityLabel} à cet endroit`
                    : selectedCluster[0].title}
                </div>
                {selectedCluster.length > 1 && (
                  <div className="text-[11px] text-muted-foreground">
                    Faites défiler pour parcourir toutes les annonces
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedCluster(null)}
                className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label="Fermer le panneau"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-2.5 space-y-2 overscroll-contain">
              {selectedCluster.slice(0, 150).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onOpenItem(item.data)}
                  className="flex w-full items-start justify-between gap-2 rounded-lg border bg-card p-2.5 text-left text-xs transition-colors hover:border-primary/40 hover:bg-accent/60"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="line-clamp-2 font-semibold text-foreground">{item.title}</div>
                    <div className="line-clamp-1 text-[11px] text-muted-foreground">{item.subtitle}</div>
                    {item.badge && (
                      <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
                        {item.badge}
                      </Badge>
                    )}
                  </div>
                </button>
              ))}
              {selectedCluster.length > 150 && (
                <p className="py-2 text-center text-[11px] text-muted-foreground">
                  150 premières affichées sur {selectedCluster.length} — filtrez pour affiner.
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
