// Reusable map component for all map games.
//
// Needs the globals d3 and topojson (vendor/d3.min.js and
// vendor/topojson-client.min.js loaded with classic <script> tags).
//
//   const world = await loadWorld();
//   const map = createMap(container, { world, region: 'europe', onTap });
//   onTap({ lonLat: [lon, lat], feature })   // a tap, never a pan or pinch
//   map.setMarkers([...]); map.setLines([...]); map.fitLonLats([...]);
//   map.highlight(id, style); map.zoomTo(feature); map.reset();
//
// Zoom and pan use d3-zoom (pinch, drag, wheel). The container gets
// touch-action: none so the page itself never zooms or scrolls.

const d3 = globalThis.d3;
const topojson = globalThis.topojson;

const REGIONS = {
  europe: {
    projection: () => d3.geoConicConformal().parallels([40, 64]).rotate([-14, 0]),
    // [[west, south], [east, north]] that must be visible at zoom level 1.
    bounds: [[-24, 35], [40, 71]],
    // Countries whose bounding box touches this box are drawn.
    keep: [[-50, 15], [75, 85]],
  },
};

const WORLD_URL = new URL('../data/countries-50m.json', import.meta.url);
let worldPromise;

/** Loads the countries TopoJSON once and returns a GeoJSON FeatureCollection. */
export function loadWorld() {
  worldPromise ??= fetch(WORLD_URL)
    .then((r) => {
      if (!r.ok) throw new Error(`Map data failed to load (${r.status})`);
      return r.json();
    })
    .then((topo) => topojson.feature(topo, topo.objects.countries));
  return worldPromise;
}

// Points along the edges of a lon/lat box, so fitting works for curved
// (conic) projections too.
function boundsOutline([[w, s], [e, n]]) {
  const pts = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    pts.push([w + (e - w) * t, s], [w + (e - w) * t, n]);
    pts.push([w, s + (n - s) * t], [e, s + (n - s) * t]);
  }
  return { type: 'MultiPoint', coordinates: pts };
}

function touchesBox(feature, [[kw, ks], [ke, kn]]) {
  let [[w, s], [e, n]] = d3.geoBounds(feature);
  if (w > e) [w, e] = [-180, 180]; // crosses the antimeridian (Russia, Fiji)
  return !(e < kw || w > ke || n < ks || s > kn);
}

const RESET_ICON =
  '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// Teardrop pin with its tip at (0, 0).
const PIN_PATH = 'M0,0 C-3,-9 -15,-16 -15,-29 A15,15 0 1 1 15,-29 C15,-16 3,-9 0,0 Z';

export function createMap(container, { world, region = 'europe', onTap, maxZoom = 40 } = {}) {
  const R = REGIONS[region];
  if (!R) throw new Error(`Unknown map region: ${region}`);

  container.classList.add('gt-map');
  const svg = d3.select(container).append('svg').attr('class', 'gt-map-svg');
  const ocean = svg.append('rect').attr('class', 'gt-ocean');
  const zoomLayer = svg.append('g');
  const countriesG = zoomLayer.append('g').attr('class', 'gt-countries');
  const linesG = svg.append('g').attr('class', 'gt-lines');
  const markersG = svg.append('g').attr('class', 'gt-markers');

  const controls = document.createElement('div');
  controls.className = 'gt-map-controls';
  controls.innerHTML = `
    <button type="button" data-z="in" aria-label="Zoom in">+</button>
    <button type="button" data-z="out" aria-label="Zoom out">&minus;</button>
    <button type="button" data-z="reset" aria-label="Show whole map">${RESET_ICON}</button>`;
  container.append(controls);
  controls.addEventListener('click', (e) => {
    const z = e.target.closest('button')?.dataset.z;
    if (z === 'in') zoomBy(2);
    else if (z === 'out') zoomBy(0.5);
    else if (z === 'reset') reset();
  });

  const features = world.features.filter((f) => touchesBox(f, R.keep));

  let width = 0;
  let height = 0;
  let projection;
  let transform = d3.zoomIdentity;
  let markers = [];
  let lines = [];
  let activeFit = null; // last fitLonLats() call, redone after a resize

  const zoom = d3
    .zoom()
    .scaleExtent([1, maxZoom])
    .on('zoom', (e) => {
      if (e.sourceEvent) activeFit = null; // the user took over
      transform = e.transform;
      zoomLayer.attr('transform', transform);
      drawOverlay();
    });
  svg.call(zoom).on('dblclick.zoom', null); // double tap must not zoom

  function layout() {
    const rect = container.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    if (w === width && h === height) return;
    // Keep what the user was looking at when the size changes (rotation,
    // a panel below the map growing).
    const prevCenter = projection ? projection.invert(transform.invert([width / 2, height / 2])) : null;
    const prevK = transform.k;
    width = w;
    height = h;
    svg.attr('viewBox', `0 0 ${width} ${height}`).attr('width', width).attr('height', height);
    ocean.attr('width', width).attr('height', height);
    projection = R.projection()
      .fitExtent([[10, 10], [width - 10, height - 10]], boundsOutline(R.bounds))
      .postclip(d3.geoClipRectangle(-20, -20, width + 20, height + 20));
    const path = d3.geoPath(projection);
    countriesG
      .selectAll('path')
      .data(features)
      .join('path')
      .attr('class', 'gt-country')
      .attr('d', path);
    zoom.extent([[0, 0], [width, height]]).translateExtent([[0, 0], [width, height]]);
    if (activeFit) {
      fitLonLats(activeFit.points, activeFit.opts);
    } else if (prevCenter && prevK > 1) {
      const p = projection(prevCenter);
      transitionTo(d3.zoomIdentity.translate(width / 2, height / 2).scale(prevK).translate(-p[0], -p[1]), 0);
    } else {
      svg.interrupt();
      svg.call(zoom.transform, d3.zoomIdentity);
    }
  }

  const resizeObserver = new ResizeObserver(() => layout());
  resizeObserver.observe(container);
  layout();

  // --- Tap detection: a short touch or click that did not move. ---------
  const pointers = new Set();
  let gesture = null;
  svg.on('pointerdown', (e) => {
    pointers.add(e.pointerId);
    if (pointers.size === 1) {
      gesture = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), valid: true };
    } else if (gesture) {
      gesture.valid = false; // pinch
    }
  });
  svg.on('pointermove', (e) => {
    if (gesture && e.pointerId === gesture.id && Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y) > 10) {
      gesture.valid = false;
    }
  });
  svg.on('pointerup', (e) => {
    pointers.delete(e.pointerId);
    const g = gesture;
    if (pointers.size === 0) gesture = null;
    if (!g || !g.valid || e.pointerId !== g.id || performance.now() - g.t > 700) return;
    if (!onTap) return;
    const [x, y] = d3.pointer(e, svg.node());
    const lonLat = projection.invert(transform.invert([x, y]));
    if (!lonLat || !Number.isFinite(lonLat[0]) || !Number.isFinite(lonLat[1])) return;
    const target = e.target;
    const feature = target.classList?.contains('gt-country') ? d3.select(target).datum() : null;
    onTap({ lonLat, feature });
  });
  svg.on('pointercancel', (e) => {
    pointers.delete(e.pointerId);
    gesture = null;
  });

  // --- Overlay (markers and lines keep their screen size when zooming) ---
  function toScreen(lonLat) {
    const p = projection(lonLat);
    return p ? transform.apply(p) : null;
  }

  function linePath(d) {
    const interp = d3.geoInterpolate(d.from, d.to);
    const pts = d3.range(0, 1.0001, 1 / 32).map((t) => toScreen(interp(t))).filter(Boolean);
    return pts.length ? `M${pts.map((p) => p.join(',')).join('L')}` : '';
  }

  function buildMarker(g) {
    g.attr('class', (d) => `gt-marker gt-marker-${d.kind}`);
    const inner = g.append('g').attr('class', 'gt-marker-inner');
    inner.each(function (d) {
      const m = d3.select(this);
      if (d.kind === 'answer') {
        m.append('circle').attr('r', 13).attr('class', 'gt-answer-ring');
        m.append('circle').attr('r', 5).attr('class', 'gt-answer-dot');
      } else {
        m.append('path').attr('d', PIN_PATH).attr('fill', d.color ?? '#e63946');
        m.append('circle').attr('cy', -29).attr('r', 11).attr('class', 'gt-pin-face');
        if (d.emoji) m.append('text').attr('y', -29).attr('class', 'gt-pin-emoji').text(d.emoji);
      }
      if (d.label) {
        const y = d.kind === 'answer' ? 32 : 18;
        m.append('text').attr('y', y).attr('class', 'gt-marker-label').text(d.label);
      }
    });
  }

  function drawOverlay() {
    if (!projection) return;
    linesG
      .selectAll('path')
      .data(lines)
      .join('path')
      .attr('class', 'gt-line')
      .attr('stroke', (d) => d.color ?? '#333')
      .attr('d', linePath);
    // Keyed on everything that changes how a marker looks, so unchanged
    // markers are kept (no replayed animation) and changed ones are rebuilt.
    markersG
      .selectAll('g.gt-marker')
      .data(markers, (d) => [d.id, d.kind, d.color, d.emoji, d.label, d.lonLat].join('|'))
      .join((enter) => enter.append('g').call(buildMarker))
      .attr('transform', (d) => {
        const p = toScreen(d.lonLat);
        return p ? `translate(${p[0]},${p[1]})` : 'translate(-9999,-9999)';
      });
    // Answer marker on top of pins.
    markersG.selectAll('g.gt-marker-answer').raise();
  }

  // --- Public API --------------------------------------------------------
  /** markers: [{ id, kind: 'pin' | 'answer', lonLat, color?, emoji?, label? }] */
  function setMarkers(list) {
    markers = list;
    drawOverlay();
  }

  /** lines: [{ from: lonLat, to: lonLat, color? }] (drawn as great circles) */
  function setLines(list) {
    lines = list;
    drawOverlay();
  }

  function clearOverlay() {
    setMarkers([]);
    setLines([]);
  }

  function transitionTo(t, duration) {
    const constrained = zoom.constrain()(t, [[0, 0], [width, height]], zoom.translateExtent());
    svg.interrupt();
    if (duration > 0) svg.transition().duration(duration).call(zoom.transform, constrained);
    else svg.call(zoom.transform, constrained);
  }

  function fitBox([[x0, y0], [x1, y1]], { padding = 50, maxScale = 8, duration = 750 } = {}) {
    const bw = Math.max(x1 - x0, 1);
    const bh = Math.max(y1 - y0, 1);
    const k = Math.max(1, Math.min(maxScale, (width - 2 * padding) / bw, (height - 2 * padding) / bh));
    const t = d3.zoomIdentity
      .translate(width / 2, height / 2)
      .scale(k)
      .translate(-(x0 + x1) / 2, -(y0 + y1) / 2);
    transitionTo(t, duration);
  }

  /** Zooms so all [lon, lat] points are visible. */
  function fitLonLats(points, opts) {
    activeFit = { points, opts };
    const pts = points.map((p) => projection(p)).filter(Boolean);
    if (!pts.length) return;
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    fitBox([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], opts);
  }

  function zoomTo(feature, opts) {
    fitBox(d3.geoPath(projection).bounds(feature), opts);
  }

  /** style: { fill?, stroke? } or null to clear. */
  function highlight(id, style) {
    countriesG
      .selectAll('path')
      .filter((d) => d.id === id)
      .style('fill', style?.fill ?? null)
      .style('stroke', style?.stroke ?? null)
      .raise();
  }

  function zoomBy(factor) {
    activeFit = null;
    svg.interrupt();
    svg.transition().duration(250).call(zoom.scaleBy, factor);
  }

  function reset(duration = 500) {
    activeFit = null;
    transitionTo(d3.zoomIdentity, duration);
  }

  function destroy() {
    resizeObserver.disconnect();
    svg.interrupt();
    container.replaceChildren();
    container.classList.remove('gt-map');
  }

  return { setMarkers, setLines, clearOverlay, fitLonLats, zoomTo, highlight, zoomBy, reset, destroy };
}
