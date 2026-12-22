import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import type { RunActivity, ThemeMode } from '../types/run';

interface RealStreetMapProps {
  runs: RunActivity[];
  focusedRun: RunActivity | null;
  highlightedRunIds?: Set<string>;
  theme: ThemeMode;
  mapStyle?: 'streets' | 'minimal';
  interactive?: boolean;
  dragEnabled?: boolean;
  showZoomControl?: boolean;
  showAttribution?: boolean;
  zoomPosition?: 'topleft' | 'topright';
  replayProgress?: number;
  leftPaddingPx?: number;
  bottomPaddingPx?: number;
  onSelectRun?: (run: RunActivity) => void;
  className?: string;
}

const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ESRI_LIGHT_GRAY_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}';
const ESRI_DARK_GRAY_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}';
const TILE_ATTR =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
const ESRI_ATTR = 'Tiles &copy; Esri';

function interpolateLatLng(points: [number, number][], progress: number): [number, number] {
  if (points.length === 0) return [31.21, 121.48];
  if (points.length === 1 || progress <= 0) return points[0];
  if (progress >= 1) return points[points.length - 1];

  const scaled = progress * (points.length - 1);
  const idx = Math.floor(scaled);
  const frac = scaled - idx;
  const p1 = points[idx];
  const p2 = points[Math.min(points.length - 1, idx + 1)];
  return [p1[0] + (p2[0] - p1[0]) * frac, p1[1] + (p2[1] - p1[1]) * frac];
}

export function RealStreetMap({
  runs,
  focusedRun,
  highlightedRunIds,
  theme,
  mapStyle = 'streets',
  interactive = true,
  dragEnabled = true,
  showZoomControl,
  showAttribution,
  zoomPosition = 'topright',
  replayProgress,
  leftPaddingPx = 36,
  bottomPaddingPx = 44,
  onSelectRun,
  className = '',
}: RealStreetMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const baseLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const focusLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const replayTrailRef = useRef<L.Polyline | null>(null);
  const replayMarkerRef = useRef<L.Marker | null>(null);
  const hasFittedOnceRef = useRef(false);
  const onSelectRunRef = useRef(onSelectRun);
  onSelectRunRef.current = onSelectRun;

  const [tileOffline, setTileOffline] = useState(false);

  const zoomVisible = showZoomControl ?? interactive;
  const attrVisible = showAttribution ?? interactive;

  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: [31.206, 121.486],
      zoom: 13,
      zoomControl: zoomVisible,
      dragging: interactive && dragEnabled,
      scrollWheelZoom: false,
      doubleClickZoom: interactive,
      touchZoom: interactive && dragEnabled,
      keyboard: interactive,
      attributionControl: attrVisible,
      preferCanvas: false,
    });

    if (zoomVisible && map.zoomControl) {
      map.zoomControl.setPosition(zoomPosition);
    }

    baseLayerGroupRef.current = L.layerGroup().addTo(map);
    focusLayerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const timer = window.setTimeout(() => map.invalidateSize({ animate: false }), 120);
    const ro = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    ro.observe(el);

    return () => {
      window.clearTimeout(timer);
      ro.disconnect();
      replayTrailRef.current = null;
      replayMarkerRef.current = null;
      tileLayerRef.current = null;
      map.remove();
      mapRef.current = null;
      baseLayerGroupRef.current = null;
      focusLayerGroupRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interactive, zoomVisible, attrVisible]);

  // Swap tile layer cleanly when theme or mapStyle changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
      tileLayerRef.current = null;
    }

    const url =
      mapStyle === 'minimal'
        ? theme === 'dark'
          ? ESRI_DARK_GRAY_URL
          : ESRI_LIGHT_GRAY_URL
        : OSM_TILE_URL;

    let tileErrors = 0;
    const layer = L.tileLayer(url, {
      attribution: mapStyle === 'minimal' ? ESRI_ATTR : TILE_ATTR,
      maxZoom: mapStyle === 'minimal' ? 16 : 19,
    });
    layer.on('tileerror', () => {
      tileErrors += 1;
      if (tileErrors >= 4) setTileOffline(true);
    });
    layer.on('tileload', () => setTileOffline(false));
    layer.addTo(map);
    tileLayerRef.current = layer;
  }, [theme, mapStyle]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !interactive) return;
    if (dragEnabled) {
      map.dragging.enable();
      map.touchZoom.enable();
    } else {
      map.dragging.disable();
      map.touchZoom.disable();
    }
  }, [dragEnabled, interactive]);

  // Render Periwinkle dotted & active GPS corridors with square waypoint pins
  useEffect(() => {
    const map = mapRef.current;
    const baseGroup = baseLayerGroupRef.current;
    const focusGroup = focusLayerGroupRef.current;
    if (!map || !baseGroup || !focusGroup) return;

    baseGroup.clearLayers();
    focusGroup.clearLayers();

    const hasHighlightSet = Boolean(highlightedRunIds && highlightedRunIds.size > 0);
    const hasFocus = Boolean(focusedRun);

    const irisPrimary = theme === 'dark' ? '#7c85f2' : '#525bce';
    const irisDim = theme === 'dark' ? '#646ee0' : '#6871dc';

    const allBounds = L.latLngBounds([]);
    const highlightBounds = L.latLngBounds([]);

    for (const run of runs) {
      if (!run.gpsPoints || run.gpsPoints.length < 2) continue;
      if (focusedRun && run.id === focusedRun.id) continue;

      const isMember = highlightedRunIds?.has(run.id) ?? false;
      const dimmed = (hasFocus || hasHighlightSet) && !isMember;

      const poly = L.polyline(run.gpsPoints, {
        color: isMember ? irisPrimary : irisDim,
        weight: isMember ? 2.6 : dimmed ? 1.5 : 2,
        opacity: isMember ? 0.78 : dimmed ? 0.16 : 0.42,
        dashArray: isMember ? undefined : '2 6',
        lineJoin: 'round',
        lineCap: 'round',
        interactive: interactive && Boolean(onSelectRunRef.current),
      });

      if (interactive && onSelectRunRef.current) {
        poly.on('click', () => onSelectRunRef.current?.(run));
      }

      poly.addTo(baseGroup);
      const b = poly.getBounds();
      allBounds.extend(b);
      if (isMember) highlightBounds.extend(b);
    }

    if (focusedRun && focusedRun.gpsPoints.length >= 2) {
      const isMinimal = mapStyle === 'minimal';

      if (!isMinimal) {
        // Subtle translucent casing for full replay view
        L.polyline(focusedRun.gpsPoints, {
          color: irisPrimary,
          weight: 8,
          opacity: theme === 'dark' ? 0.22 : 0.14,
          lineJoin: 'round',
          lineCap: 'round',
          interactive: false,
        }).addTo(focusGroup);
      }

      // Crisp dotted Periwinkle route (honoring the Dribbble map card!)
      const activePoly = L.polyline(focusedRun.gpsPoints, {
        color: irisPrimary,
        weight: isMinimal ? 2.4 : 3.2,
        opacity: 0.98,
        dashArray: isMinimal ? '1.5 5' : '3 6',
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(focusGroup);

      const startPt = focusedRun.gpsPoints[0];
      const endPt = focusedRun.gpsPoints[focusedRun.gpsPoints.length - 1];

      // Square Periwinkle waypoint marker
      const pinSize = isMinimal ? 8 : 10;
      const startIcon = L.divIcon({
        className: '',
        html: `<div style="width:${pinSize}px;height:${pinSize}px;border-radius:1.5px;background:${irisPrimary};border:${isMinimal ? '1.5px' : '2px'} solid #ffffff;box-shadow:0 1px 4px rgba(82,91,206,0.35);"></div>`,
        iconSize: [pinSize, pinSize],
        iconAnchor: [pinSize / 2, pinSize / 2],
      });

      L.marker(startPt, { icon: startIcon, interactive: false }).addTo(focusGroup);

      if (!isMinimal) {
        const endIcon = L.divIcon({
          className: '',
          html: `<div style="width:10px;height:10px;border-radius:2px;background:#111214;border:2px solid #ffffff;box-shadow:0 1px 4px rgba(0,0,0,0.25);"></div>`,
          iconSize: [10, 10],
          iconAnchor: [5, 5],
        });
        L.marker(endPt, { icon: endIcon, interactive: false }).addTo(focusGroup);
      }

      const bounds = activePoly.getBounds();
      if (bounds.isValid()) {
        map.whenReady(() => {
          map.invalidateSize();
          if (isMinimal) {
            const shouldAnimate = hasFittedOnceRef.current;
            hasFittedOnceRef.current = true;
            map.fitBounds(bounds, {
              paddingTopLeft: [leftPaddingPx, 18],
              paddingBottomRight: [20, bottomPaddingPx],
              animate: shouldAnimate,
              duration: shouldAnimate ? 0.45 : 0,
              maxZoom: 15,
            });
          } else {
            hasFittedOnceRef.current = true;
            map.flyToBounds(bounds, {
              paddingTopLeft: [leftPaddingPx, 36],
              paddingBottomRight: [36, bottomPaddingPx],
              duration: 0.85,
              maxZoom: 15,
            });
          }
        });
      }
    } else if (hasHighlightSet && highlightBounds.isValid()) {
      map.flyToBounds(highlightBounds, {
        paddingTopLeft: [leftPaddingPx, 36],
        paddingBottomRight: [36, bottomPaddingPx],
        duration: 0.8,
        maxZoom: 14,
      });
    } else if (allBounds.isValid()) {
      map.flyToBounds(allBounds, {
        paddingTopLeft: [leftPaddingPx, 30],
        paddingBottomRight: [30, bottomPaddingPx],
        duration: 0.7,
        maxZoom: 13,
      });
    }
  }, [runs, focusedRun, highlightedRunIds, theme, mapStyle, interactive, leftPaddingPx, bottomPaddingPx]);

  // Persistent zero-churn animated replay trail + square periwinkle runner pin
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!focusedRun || replayProgress === undefined || focusedRun.gpsPoints.length < 2) {
      if (replayTrailRef.current) {
        map.removeLayer(replayTrailRef.current);
        replayTrailRef.current = null;
      }
      if (replayMarkerRef.current) {
        map.removeLayer(replayMarkerRef.current);
        replayMarkerRef.current = null;
      }
      return;
    }

    const pts = focusedRun.gpsPoints;
    const clamped = Math.max(0, Math.min(1, replayProgress));
    const currentPos = interpolateLatLng(pts, clamped);
    const sliceCount = Math.max(1, Math.floor(clamped * (pts.length - 1)) + 1);
    const traversed = [...pts.slice(0, sliceCount), currentPos];
    const solidColor = theme === 'dark' ? '#7c85f2' : '#525bce';

    if (!replayTrailRef.current) {
      replayTrailRef.current = L.polyline(traversed, {
        color: solidColor,
        weight: 4,
        opacity: 1,
        lineJoin: 'round',
        lineCap: 'round',
        interactive: false,
      }).addTo(map);
    } else {
      replayTrailRef.current.setStyle({ color: solidColor });
      replayTrailRef.current.setLatLngs(traversed);
    }

    if (!replayMarkerRef.current) {
      const icon = L.divIcon({
        className: '',
        html: '<div class="iris-runner-square"></div>',
        iconSize: [12, 12],
        iconAnchor: [6, 6],
      });
      replayMarkerRef.current = L.marker(currentPos, { icon, interactive: false }).addTo(map);
    } else {
      replayMarkerRef.current.setLatLng(currentPos);
    }
  }, [focusedRun, replayProgress, theme]);

  return (
    <div className={`relative w-full h-full map-style-${mapStyle} ${className}`}>
      <div
        ref={containerRef}
        className="w-full h-full"
        aria-label="真实街道跑步 GPS 轨迹地图"
      />
      {tileOffline && (
        <div
          className="absolute top-3 left-3 z-[400] px-3 py-1.5 rounded-[4px] text-[11px] font-din border"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--line-strong)',
            color: 'var(--ink-secondary)',
          }}
        >
          离线轨迹模式 · 地图瓦片暂不可用，已保留 GPS 路线
        </div>
      )}
    </div>
  );
}
