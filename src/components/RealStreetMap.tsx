import { memo, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { RunActivity, ThemeMode } from '../types/run';

interface RealStreetMapProps {
  runs: RunActivity[];
  focusedRun: RunActivity | null;
  theme: ThemeMode;
  mapStyle?: 'streets' | 'minimal';
  interactive?: boolean;
  dragEnabled?: boolean;
  showZoomControl?: boolean;
  showAttribution?: boolean;
  zoomPosition?: 'topleft' | 'topright';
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
const ESRI_ATTR = '&copy; Esri';

export const RealStreetMap = memo(function RealStreetMap({
  runs,
  focusedRun,
  theme,
  mapStyle = 'streets',
  interactive = true,
  dragEnabled = true,
  showZoomControl,
  showAttribution,
  zoomPosition = 'topright',
  leftPaddingPx = 36,
  bottomPaddingPx = 44,
  onSelectRun,
  className = '',
}: RealStreetMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const lightLayerRef = useRef<L.TileLayer | null>(null);
  const darkLayerRef = useRef<L.TileLayer | null>(null);
  const ensureLayerRef = useRef<((which: 'light' | 'dark', opacity: number) => void) | null>(null);
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const baseLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const focusLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const activeBoundsRef = useRef<L.LatLngBounds | null>(null);
  const lastFittedKeyRef = useRef<string>('');
  const paddingRef = useRef({ left: leftPaddingPx, bottom: bottomPaddingPx, minimal: mapStyle === 'minimal' });
  paddingRef.current = { left: leftPaddingPx, bottom: bottomPaddingPx, minimal: mapStyle === 'minimal' };
  const hasFittedOnceRef = useRef(false);
  const onSelectRunRef = useRef(onSelectRun);
  onSelectRunRef.current = onSelectRun;

  const [tileOffline, setTileOffline] = useState(false);
  const [tilesUnlocked, setTilesUnlocked] = useState(false);

  const hasValidRoute =
    Boolean(focusedRun && focusedRun.gpsPoints && focusedRun.gpsPoints.length >= 2) ||
    runs.some((r) => r.gpsPoints && r.gpsPoints.length >= 2);

  useEffect(() => {
    if (hasValidRoute && !tilesUnlocked) {
      setTilesUnlocked(true);
    }
  }, [hasValidRoute, tilesUnlocked]);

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
    // 只保留瓦片来源署名，去掉 Leaflet 前缀与图标
    if (attrVisible && map.attributionControl) {
      map.attributionControl.setPrefix(false);
    }

    baseLayerGroupRef.current = L.layerGroup().addTo(map);
    focusLayerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const timer = window.setTimeout(() => map.invalidateSize({ animate: false }), 120);
    let lastW = el.clientWidth;
    let lastH = el.clientHeight;
    let rafId = 0;
    const ro = new ResizeObserver(() => {
      const nextW = el.clientWidth;
      const nextH = el.clientHeight;
      if (nextW === lastW && nextH === lastH) return;
      lastW = nextW;
      lastH = nextH;
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        if (mapRef.current !== map) return;
        map.invalidateSize({ animate: false });
        const b = activeBoundsRef.current;
        if (b && b.isValid()) {
          const { left, bottom, minimal } = paddingRef.current;
          map.fitBounds(b, {
            paddingTopLeft: [left, minimal ? 18 : 36],
            paddingBottomRight: [minimal ? 20 : 36, bottom],
            animate: false,
            maxZoom: 15,
          });
        }
      });
    });
    ro.observe(el);

    return () => {
      window.clearTimeout(timer);
      if (rafId) window.cancelAnimationFrame(rafId);
      ro.disconnect();
      lightLayerRef.current = null;
      darkLayerRef.current = null;
      ensureLayerRef.current = null;
      activeBoundsRef.current = null;
      lastFittedKeyRef.current = '';
      drawSignatureRef.current = '';
      drawnFocusedPointsRef.current = undefined;
      map.remove();
      mapRef.current = null;
      baseLayerGroupRef.current = null;
      focusLayerGroupRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interactive, zoomVisible, attrVisible]);

  // Both theme tile sets are kept alive in the same map: the active one paints immediately,
  // the other is fetched in the background after the first load. Switching theme only flips
  // opacity — zero network, instant dark/light switch even on slow mobile networks.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    let cancelled = false;

    const teardown = () => {
      for (const layer of [lightLayerRef.current, darkLayerRef.current]) {
        if (!layer) continue;
        layer.off();
        if (mapRef.current === map) map.removeLayer(layer);
      }
      lightLayerRef.current = null;
      darkLayerRef.current = null;
    };

    teardown();

    const createLayer = (which: 'light' | 'dark') => {
      const url =
        which === 'dark'
          ? ESRI_DARK_GRAY_URL
          : mapStyle === 'minimal'
            ? ESRI_LIGHT_GRAY_URL
            : OSM_TILE_URL;
      let tileErrors = 0;
      const layer = L.tileLayer(url, {
        attribution: which === 'dark' || mapStyle === 'minimal' ? ESRI_ATTR : TILE_ATTR,
        maxZoom: mapStyle === 'minimal' ? 16 : 19,
        opacity: 0,
      });
      layer.on('tileerror', () => {
        if (cancelled) return;
        tileErrors += 1;
        if (tileErrors >= 4) setTileOffline(true);
      });
      layer.on('tileload', () => {
        if (!cancelled) setTileOffline(false);
      });
      layer.addTo(map);
      return layer;
    };

    const ensure = (which: 'light' | 'dark', opacity: number) => {
      if (which === 'dark' && mapStyle !== 'minimal') {
        // OSM streets tiles are shared by both themes (CSS filter handles dark mode)
        which = 'light';
      }
      const ref = which === 'dark' ? darkLayerRef : lightLayerRef;
      let layer = ref.current;
      if (!layer) {
        layer = createLayer(which);
        ref.current = layer;
        // Warm the opposite theme's tiles once the visible set has finished loading
        layer.once('load', () => {
          if (cancelled || mapRef.current !== map) return;
          const other: 'light' | 'dark' = which === 'dark' ? 'light' : 'dark';
          if (mapStyle !== 'minimal' && other === 'dark') return;
          ensure(other, themeRef.current === other ? 1 : 0);
        });
      }
      layer.setOpacity(opacity);
    };

    ensureLayerRef.current = ensure;
    // Wait until the first real GPS route arrives before fetching map tiles (never flashes a placeholder city),
    // then keep both theme layers mounted forever so switching runs or themes never tears down pre-warmed tiles.
    if (tilesUnlocked) {
      ensure(themeRef.current === 'dark' ? 'dark' : 'light', 1);
    }

    return () => {
      cancelled = true;
      ensureLayerRef.current = null;
      teardown();
    };
  }, [mapStyle, tilesUnlocked]);

  // Theme switch = opacity flip between the two pre-warmed tile layers (no refetch)
  useEffect(() => {
    const ensure = ensureLayerRef.current;
    if (!ensure || !tilesUnlocked) return;
    if (theme === 'dark') {
      ensure('dark', 1);
      lightLayerRef.current?.setOpacity(0);
    } else {
      ensure('light', 1);
      darkLayerRef.current?.setOpacity(0);
    }
  }, [theme, tilesUnlocked]);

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

  const focusedRunId = focusedRun?.id ?? null;
  const focusedGpsPoints = focusedRun?.gpsPoints;
  const drawSignatureRef = useRef<string>('');
  const drawnRunsRef = useRef<RunActivity[]>(runs);
  const drawnFocusedPointsRef = useRef<RunActivity['gpsPoints'] | undefined>(undefined);

  // Render Periwinkle dotted & active GPS corridors with square waypoint pins
  useEffect(() => {
    const map = mapRef.current;
    const baseGroup = baseLayerGroupRef.current;
    const focusGroup = focusLayerGroupRef.current;
    if (!map || !baseGroup || !focusGroup) return;

    const baseIds = runs
      .filter((r) => r.id !== focusedRunId && r.gpsPoints && r.gpsPoints.length >= 2)
      .map((r) => `${r.id}:${r.gpsPoints.length}`)
      .join(',');
    const nextSig = `${baseIds}|${focusedRunId ?? ''}:${focusedGpsPoints?.length ?? 0}|${mapStyle}|${interactive ? 1 : 0}|${leftPaddingPx}|${bottomPaddingPx}`;
    const sameFocusPoints =
      drawnFocusedPointsRef.current === focusedGpsPoints ||
      ((drawnFocusedPointsRef.current?.length ?? 0) === 0 && (focusedGpsPoints?.length ?? 0) === 0);
    if (drawSignatureRef.current === nextSig && sameFocusPoints && drawnRunsRef.current.length === runs.length && baseIds === '') {
      return;
    }
    drawSignatureRef.current = nextSig;
    drawnRunsRef.current = runs;
    drawnFocusedPointsRef.current = focusedGpsPoints;

    baseGroup.clearLayers();
    focusGroup.clearLayers();

    const hasFocus = Boolean(focusedRun);

    const irisPrimary = 'var(--iris)';
    const irisDim = 'var(--iris-dim)';

    const allBounds = L.latLngBounds([]);

    for (const run of runs) {
      if (!run.gpsPoints || run.gpsPoints.length < 2) continue;
      if (focusedRun && run.id === focusedRun.id) continue;

      const poly = L.polyline(run.gpsPoints, {
        color: irisDim,
        weight: hasFocus ? 1.5 : 2,
        opacity: hasFocus ? 0.16 : 0.42,
        dashArray: '2 6',
        lineJoin: 'round',
        lineCap: 'round',
        interactive: interactive && Boolean(onSelectRunRef.current),
      });

      if (interactive && onSelectRunRef.current) {
        poly.on('click', () => onSelectRunRef.current?.(run));
      }

      poly.addTo(baseGroup);
      allBounds.extend(poly.getBounds());
    }

    if (focusedRun && focusedRun.gpsPoints.length >= 2) {
      const isMinimal = mapStyle === 'minimal';

      if (!isMinimal) {
        // Subtle translucent casing for full replay view
        L.polyline(focusedRun.gpsPoints, {
          color: irisPrimary,
          weight: 8,
          opacity: 0.18,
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
        html: `<div style="width:${pinSize}px;height:${pinSize}px;border-radius:1.5px;background:${irisPrimary};border:${isMinimal ? '1.5px' : '2px'} solid var(--map-pin-border);box-shadow:0 1px 4px rgba(var(--iris-rgb), 0.35);"></div>`,
        iconSize: [pinSize, pinSize],
        iconAnchor: [pinSize / 2, pinSize / 2],
      });

      L.marker(startPt, { icon: startIcon, interactive: false, keyboard: false }).addTo(focusGroup);

      if (!isMinimal) {
        const endIcon = L.divIcon({
          className: '',
          html: `<div style="width:10px;height:10px;border-radius:2px;background:var(--map-pin-end);border:2px solid var(--map-pin-border);box-shadow:0 1px 4px rgba(0,0,0,0.25);"></div>`,
          iconSize: [10, 10],
          iconAnchor: [5, 5],
        });
        L.marker(endPt, { icon: endIcon, interactive: false, keyboard: false }).addTo(focusGroup);
      }

      const bounds = activePoly.getBounds();
      const fitKey = `${focusedRun.id}|${leftPaddingPx}|${bottomPaddingPx}|${mapStyle}`;
      if (bounds.isValid()) {
        activeBoundsRef.current = bounds;
        if (lastFittedKeyRef.current !== fitKey) {
          lastFittedKeyRef.current = fitKey;
          map.whenReady(() => {
            if (mapRef.current !== map) return;
            map.invalidateSize();
            const prefersReduced =
              window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
            if (isMinimal) {
              const shouldAnimate = hasFittedOnceRef.current && !prefersReduced;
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
              if (prefersReduced) {
                map.fitBounds(bounds, {
                  paddingTopLeft: [leftPaddingPx, 36],
                  paddingBottomRight: [36, bottomPaddingPx],
                  animate: false,
                  maxZoom: 15,
                });
              } else {
                map.flyToBounds(bounds, {
                  paddingTopLeft: [leftPaddingPx, 36],
                  paddingBottomRight: [36, bottomPaddingPx],
                  duration: 0.85,
                  maxZoom: 15,
                });
              }
            }
          });
        }
      }
    } else if (allBounds.isValid()) {
      activeBoundsRef.current = allBounds;
      const prefersReduced =
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      if (prefersReduced) {
        map.fitBounds(allBounds, {
          paddingTopLeft: [leftPaddingPx, 30],
          paddingBottomRight: [30, bottomPaddingPx],
          animate: false,
          maxZoom: 13,
        });
      } else {
        map.flyToBounds(allBounds, {
          paddingTopLeft: [leftPaddingPx, 30],
          paddingBottomRight: [30, bottomPaddingPx],
          duration: 0.7,
          maxZoom: 13,
        });
      }
    }
  }, [runs, focusedRun, mapStyle, interactive, leftPaddingPx, bottomPaddingPx]);

  return (
    <div
      className={`relative w-full h-full map-style-${mapStyle} ${className}`}
      role="group"
      aria-label="真实街道跑步 GPS 轨迹地图"
    >
      <div ref={containerRef} className="w-full h-full" />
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
});
