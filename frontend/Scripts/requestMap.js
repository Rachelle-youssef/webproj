// Request map: split screen with a filterable request list and a Leaflet map.
// Data: GET /feed/map (open requests with a treating-hospital pin, inside Lebanon).
// Clustering and the demand layer are computed in the browser from those rows.
import { api } from './api.js';
import { watchUpdates } from './liveRefresh.js';
import { createLebanonMap } from './lebanonMap.js';
import { icon } from './ui/icons.js';
import { reducedMotion } from './ui/motion.js';

const URGENCY_RANK = { sos: 3, urgent: 2, normal: 1 };
const CLUSTER_PX = 54;

export function mountRequestMap(root, user, types, escapeHtml, onSessionExpired) {
  root.classList.add('map-page');
  const options = types
    .map((type) => `<option value="${Number(type.id)}">${escapeHtml(type.label)}</option>`)
    .join('');
  let workspace;
  if (user.role === 'donor') workspace = ['donor', 'Offer to donate'];
  else if (user.role === 'admin') workspace = ['admin', 'Open blood coordination'];
  else workspace = ['requests', 'Open my blood requests'];
  const handed = new URLSearchParams(location.hash.split('?')[1] || '');
  const initialCity = (handed.get('city') || '').slice(0, 60);

  root.innerHTML = `<header class="donor-heading page-head map-head"><span class="page-icon">${icon('map', { size: 22 })}</span><div><div class="eyebrow">Connections across Lebanon</div><h1>Blood request map</h1>
    <p class="mute">Open requests at treating hospitals. Personal home locations are never shown.</p></div>
    <div class="map-kpis" data-map-kpis aria-live="polite"></div></header>
    <section class="map-split" aria-label="Find blood requests">
      <div class="map-side">
        <form class="map-filters" data-map-filters>
          <label class="map-search">${icon('search', { size: 17 })}<span class="sr-only">City</span><input name="city" type="search" maxlength="60" placeholder="Search a city" value="${escapeHtml(initialCity)}"></label>
          <div class="map-filter-row">
            <label><span class="sr-only">Blood type</span><select name="blood_type_id"><option value="">All blood types</option>${options}</select></label>
            <fieldset class="seg" aria-label="Urgency"><legend class="sr-only">Urgency</legend>
              <label><input type="radio" name="urgency" value="" checked><span>All</span></label>
              <label class="u-sos"><input type="radio" name="urgency" value="sos"><span><i></i>SOS</span></label>
              <label class="u-urgent"><input type="radio" name="urgency" value="urgent"><span><i></i>Urgent</span></label>
              <label class="u-normal"><input type="radio" name="urgency" value="normal"><span><i></i>Normal</span></label>
            </fieldset>
          </div>
          <div class="map-filter-actions"><button class="btn sm" type="submit">${icon('filter', { size: 15 })}Apply</button><button class="btn ghost sm" type="button" data-map-clear>Clear</button></div>
        </form>
        <p data-map-status class="map-status" role="status">Loading mapped requests…</p>
        <div class="request-map-list" data-map-list aria-live="polite">${'<article class="map-request-card is-skeleton" aria-hidden="true"><span class="sk sk-line w40"></span><span class="sk sk-line w80"></span><span class="sk sk-bar"></span></article>'.repeat(4)}</div>
        <div data-map-pages class="acts donor-pages"></div>
      </div>
      <div class="map-stage">
        <div class="map-toolbar glass">
          <div class="seg" role="group" aria-label="Map layer"><button type="button" data-map-layer="markers" aria-pressed="true">${icon('map-pin', { size: 15 })}Requests</button><button type="button" data-map-layer="demand" aria-pressed="false">${icon('layers', { size: 15 })}Demand</button></div>
          <button class="icon-btn" type="button" data-map-fit disabled aria-label="Fit shown requests" data-tip="Fit shown requests">${icon('maximize', { size: 17 })}</button>
        </div>
        <p data-map-note class="note warn map-note" role="status" hidden></p>
        <div data-request-map class="request-map-canvas" role="region" aria-label="Interactive hospital blood request map"></div>
        <div class="map-legend glass" aria-hidden="true"><span><i class="sos"></i>SOS</span><span><i class="urgent"></i>Urgent</span><span><i class="normal"></i>Normal</span><span class="lg-cluster"><b>3</b>Cluster</span></div>
      </div>
    </section>
    <section class="note map-explanation"><div>${icon('shield-check', { size: 20 })}<p>Pins identify treating hospitals on open requests, including patient requests. Demand circles group the units still needed by city.</p></div>
      <a class="btn ghost sm" href="#/${workspace[0]}">${workspace[1]}${icon('arrow-right', { size: 15 })}</a></section>`;
  const form = root.querySelector('[data-map-filters]');
  const status = root.querySelector('[data-map-status]');
  const list = root.querySelector('[data-map-list]');
  const pages = root.querySelector('[data-map-pages]');
  const notice = root.querySelector('[data-map-note]');
  const canvas = root.querySelector('[data-request-map]');
  const fit = root.querySelector('[data-map-fit]');
  const kpis = root.querySelector('[data-map-kpis]');
  let page = 1;
  let filters = initialCity ? { city: initialCity } : {};
  let records = [];
  let dataReady = false;
  let busy = false;
  let disposed = false;
  let leaflet;
  let map;
  let fitCountry;
  let markerLayer;
  let demandLayer;
  let layer = 'markers';
  let resizeObserver;
  let selectedId = null;
  const markers = new Map(); // request id -> Leaflet marker (location group)
  let fitted = false;

  function showNotice(text) {
    if (disposed) return;
    notice.textContent = text;
    notice.hidden = false;
  }
  function fitRequests() {
    if (!map || !records.length) return;
    const points = records.map((row) => [Number(row.latitude), Number(row.longitude)]);
    map.invalidateSize({ pan: false });
    map.fitBounds(leaflet.latLngBounds(points), { paddingTopLeft: [48, 72], paddingBottomRight: [48, 48], maxZoom: 13, animate: !reducedMotion() });
  }
  function requestContent(row) {
    const need = Number(row.units_needed);
    const got = Number(row.units_received);
    const pct = need ? Math.min(100, Math.round((got / need) * 100)) : 0;
    return `<div class="popup-head"><span class="type-chip">${escapeHtml(row.blood_type)}</span><span class="urgency-badge ${escapeHtml(row.urgency)}"><i></i>${row.urgency === 'sos' ? 'SOS' : escapeHtml(row.urgency)}</span></div>
      <b>${escapeHtml(row.hospital_name)}</b><p>Request #${Number(row.id)}${row.city ? ' · ' + escapeHtml(row.city) : ''}</p>
      <div class="meter sm"><span style="--w:${pct}%"></span></div><p>${got} of ${need} units received</p>`;
  }

  // Group rows that share an exact hospital pin (as before), then cluster those
  // groups on screen so nearby hospitals merge into one counter at low zoom.
  function locationGroups() {
    const locations = new Map();
    for (const row of records) {
      const key = Number(row.latitude).toFixed(6) + ',' + Number(row.longitude).toFixed(6);
      if (!locations.has(key)) locations.set(key, []);
      locations.get(key).push(row);
    }
    return [...locations.values()];
  }
  const topUrgency = (rows) =>
    rows.reduce((best, r) => (URGENCY_RANK[r.urgency] > URGENCY_RANK[best] ? r.urgency : best), 'normal');

  function drawMarkers() {
    if (!map) return;
    const openId = [...markers].find(([, marker]) => marker.isPopupOpen())?.[0];
    markerLayer.clearLayers();
    markers.clear();
    const groups = locationGroups();
    // Screen-space clustering at the current zoom.
    const clusters = [];
    for (const group of groups) {
      const point = map.latLngToLayerPoint([Number(group[0].latitude), Number(group[0].longitude)]);
      const near = clusters.find((c) => c.point.distanceTo(point) < CLUSTER_PX);
      if (near && map.getZoom() < 13) near.groups.push(group);
      else clusters.push({ point, groups: [group] });
    }
    for (const cluster of clusters) {
      if (cluster.groups.length > 1) {
        const rows = cluster.groups.flat();
        const urgency = topUrgency(rows);
        const bounds = leaflet.latLngBounds(cluster.groups.map((g) => [Number(g[0].latitude), Number(g[0].longitude)]));
        const marker = leaflet
          .marker(bounds.getCenter(), {
            icon: leaflet.divIcon({
              className: 'lifelink-map-icon',
              iconSize: [52, 52],
              iconAnchor: [26, 26],
              html: `<span class="map-cluster ${urgency}"><b>${rows.length}</b></span>`
            }),
            title: `${rows.length} requests in this area. Zoom in.`,
            keyboard: true
          })
          .addTo(markerLayer);
        marker.getElement()?.setAttribute('aria-label', `${rows.length} requests in this area. Press to zoom in.`);
        marker.on('click', () => map.fitBounds(bounds.pad(0.6), { maxZoom: 14, animate: !reducedMotion() }));
        for (const row of rows) markers.set(Number(row.id), marker);
        continue;
      }
      const group = cluster.groups[0];
      const urgency = topUrgency(group);
      const first = group[0];
      const label = group.length > 1 ? group.length + ' requests at this location' : `${first.hospital_name}, ${first.blood_type}, ${first.urgency}`;
      const marker = leaflet
        .marker([Number(first.latitude), Number(first.longitude)], {
          icon: leaflet.divIcon({
            className: 'lifelink-map-icon',
            iconSize: [44, 52],
            iconAnchor: [22, 50],
            popupAnchor: [0, -46],
            html: `<span class="map-pin ${urgency}${group.some((r) => Number(r.id) === selectedId) ? ' is-selected' : ''}"><span class="map-pin-pulse"></span><span class="map-pin-head"><span>${group.length > 1 ? group.length : escapeHtml(first.blood_type)}</span></span></span>`
          }),
          title: label,
          keyboard: true,
          riseOnHover: true
        })
        .addTo(markerLayer);
      marker.getElement()?.setAttribute('aria-label', label);
      const content = document.createElement('div');
      content.className = 'request-map-popup';
      content.innerHTML = group.map((row) => `<div>${requestContent(row)}</div>`).join('') + `<a href="#/${workspace[0]}">${workspace[1]} →</a>`;
      marker.bindPopup(content, { maxWidth: 290, maxHeight: 280 });
      marker.on('click', () => select(Number(first.id), { fromMap: true }));
      for (const row of group) markers.set(Number(row.id), marker);
    }
    if (openId && markers.get(openId)?.getPopup()) markers.get(openId).openPopup();
  }

  function drawDemand() {
    if (!map) return;
    demandLayer.clearLayers();
    const byCity = new Map();
    for (const row of records) {
      const key = (row.city || row.hospital_name || '').trim().toLowerCase();
      if (!byCity.has(key)) byCity.set(key, { name: row.city || row.hospital_name, rows: [] });
      byCity.get(key).rows.push(row);
    }
    for (const { name, rows } of byCity.values()) {
      const outstanding = rows.reduce((sum, r) => sum + Math.max(0, Number(r.units_needed) - Number(r.units_received)), 0);
      const lat = rows.reduce((s, r) => s + Number(r.latitude), 0) / rows.length;
      const lng = rows.reduce((s, r) => s + Number(r.longitude), 0) / rows.length;
      const urgency = topUrgency(rows);
      leaflet
        .circle([lat, lng], {
          radius: 1800 + Math.sqrt(outstanding) * 1500,
          className: `demand-circle ${urgency}`,
          weight: 1.5
        })
        .bindTooltip(`${escapeHtml(name)} · ${outstanding} units still needed · ${rows.length} request(s)`, { direction: 'top' })
        .addTo(demandLayer);
    }
  }

  function renderLayers() {
    if (!map) return;
    drawMarkers();
    drawDemand();
    if (layer === 'demand') {
      map.removeLayer(markerLayer);
      demandLayer.addTo(map);
    } else {
      map.removeLayer(demandLayer);
      markerLayer.addTo(map);
    }
    fit.disabled = !records.length || busy;
    if (!fitted) {
      fitCountry();
      fitted = true;
    }
  }

  function paintKpis() {
    const outstanding = records.reduce((sum, r) => sum + Math.max(0, Number(r.units_needed) - Number(r.units_received)), 0);
    const sos = records.filter((r) => r.urgency === 'sos').length;
    kpis.innerHTML = `<span><b>${records.length}</b> shown</span><span class="u-sos"><i></i><b>${sos}</b> SOS</span><span><b>${outstanding}</b> units needed</span>`;
  }

  function renderList() {
    list.innerHTML =
      records
        .map((row) => {
          const need = Number(row.units_needed);
          const got = Number(row.units_received);
          const pct = need ? Math.min(100, Math.round((got / need) * 100)) : 0;
          const id = Number(row.id);
          return `<article class="map-request-card urgency-${escapeHtml(row.urgency)}${id === selectedId ? ' is-selected' : ''}" data-map-card="${id}">
            <div class="acts"><span class="urgency-badge ${escapeHtml(row.urgency)}"><i></i>${row.urgency === 'sos' ? 'SOS' : escapeHtml(row.urgency)}</span><span class="type-chip">${escapeHtml(row.blood_type)}</span></div>
            <h3>${escapeHtml(row.hospital_name)}</h3><p>${icon('map-pin', { size: 14 })}${row.city ? escapeHtml(row.city) : 'Lebanon'} · Request #${id}</p>
            <div class="meter sm" role="img" aria-label="${got} of ${need} units received"><span style="--w:${pct}%"></span></div>
            <p class="units"><b>${got}</b> of ${need} units received</p>
            <button class="btn ghost sm" type="button" data-map-focus="${id}"${map ? '' : ' disabled'}>${icon('locate', { size: 15 })}Show on map</button></article>`;
        })
        .join('') ||
      `<div class="empty-state">${icon('map-pin', { size: 28 })}<b>No mapped requests match.</b><span>Try another city or clear the filters.</span></div>`;
  }

  function select(id, { fromMap = false } = {}) {
    selectedId = id;
    list.querySelectorAll('[data-map-card]').forEach((card) => card.classList.toggle('is-selected', Number(card.dataset.mapCard) === id));
    if (fromMap) {
      const card = list.querySelector(`[data-map-card="${id}"]`);
      card?.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'instant' : 'smooth' });
    }
  }

  async function load() {
    if (busy || disposed) return;
    busy = true;
    status.textContent = 'Loading mapped requests…';
    root.querySelectorAll('button').forEach((button) => {
      button.disabled = true;
    });
    try {
      const query = new URLSearchParams({ ...filters, page, limit: 100, sort: '-created_at' });
      let result = await api('/feed/map?' + query, { includeMeta: true });
      if (disposed || !root.isConnected) return;
      if (page > result.meta.pages) {
        page = result.meta.pages;
        query.set('page', page);
        result = await api('/feed/map?' + query, { includeMeta: true });
        if (disposed || !root.isConnected) return;
      }
      const { data, meta } = result;
      records = data;
      dataReady = true;
      status.textContent = `${data.length} shown of ${meta.total} matching request(s)${meta.pages > 1 ? ` · Page ${meta.page} of ${meta.pages}` : ''}`;
      renderList();
      renderLayers();
      paintKpis();
      pages.innerHTML =
        meta.pages > 1
          ? `${meta.page > 1 ? `<button class="btn ghost sm" type="button" data-map-page="${meta.page - 1}">Previous</button>` : ''}
        <span>Page ${Number(meta.page)} of ${Number(meta.pages)}</span>${meta.page < meta.pages ? `<button class="btn ghost sm" type="button" data-map-page="${meta.page + 1}">Next</button>` : ''}`
          : '';
    } catch (error) {
      if (disposed || !root.isConnected) return;
      if (error.status === 401) {
        onSessionExpired();
        return;
      }
      records = [];
      dataReady = false;
      renderLayers();
      pages.innerHTML = '';
      status.textContent = 'Mapped requests could not be loaded.';
      list.innerHTML = `<p class="empty" role="alert">${escapeHtml(error.message)}</p>`;
    } finally {
      busy = false;
      root.querySelectorAll('button').forEach((button) => {
        button.disabled = false;
      });
      fit.disabled = !map || !records.length;
      root.querySelectorAll('[data-map-focus]').forEach((button) => {
        button.disabled = !map;
      });
    }
  }

  async function initializeMap() {
    try {
      const result = await createLebanonMap(canvas);
      if (disposed || !root.isConnected) {
        result.map.remove();
        return;
      }
      ({ map, leaflet, fitCountry } = result);
      markerLayer = leaflet.layerGroup().addTo(map);
      demandLayer = leaflet.layerGroup();
      map.on('zoomend', () => {
        if (layer === 'markers') drawMarkers();
      });
      canvas.addEventListener('map-tile-error', () =>
        showNotice('Some background tiles could not load. Request pins and the list are still available.')
      );
      resizeObserver = new ResizeObserver(() => {
        if (!disposed) result.resize();
      });
      resizeObserver.observe(canvas);
      renderLayers();
      if (dataReady) renderList();
      fit.disabled = !records.length || busy;
    } catch {
      showNotice('The interactive map could not be loaded. You can still browse the request list.');
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (busy) return;
    filters = Object.fromEntries(
      [...new FormData(form)].map(([key, value]) => [key, String(value).trim()]).filter(([, value]) => value !== '')
    );
    page = 1;
    selectedId = null;
    load();
  });
  // Urgency chips apply immediately.
  form.addEventListener('change', (event) => {
    if (event.target.name === 'urgency' || event.target.name === 'blood_type_id') form.requestSubmit();
  });
  root.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button || busy) return;
    if (button.hasAttribute('data-map-clear')) {
      form.reset();
      form.elements.city.value = '';
      filters = {};
      page = 1;
      selectedId = null;
      load();
    } else if (button.hasAttribute('data-map-fit')) {
      fitRequests();
    } else if (button.dataset.mapLayer) {
      layer = button.dataset.mapLayer;
      root.querySelectorAll('[data-map-layer]').forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
      renderLayers();
    } else if (button.dataset.mapPage) {
      page = Number(button.dataset.mapPage);
      load();
    } else if (button.dataset.mapFocus) {
      const id = Number(button.dataset.mapFocus);
      const row = records.find((r) => Number(r.id) === id);
      if (!row || !map) return;
      select(id);
      if (layer !== 'markers') {
        layer = 'markers';
        root.querySelectorAll('[data-map-layer]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mapLayer === 'markers')));
        renderLayers();
      }
      if (matchMedia('(max-width: 1023px)').matches) canvas.scrollIntoView({ block: 'center' });
      const target = [Number(row.latitude), Number(row.longitude)];
      const openPopup = () => {
        drawMarkers();
        markers.get(id)?.openPopup();
      };
      if (reducedMotion()) {
        map.setView(target, 14, { animate: false });
        openPopup();
      } else {
        let done = false;
        const finish = () => {
          if (done || disposed) return;
          done = true;
          openPopup();
        };
        map.once('moveend', finish);
        setTimeout(finish, 1200);
        map.flyTo(target, 14, { duration: 0.8 });
      }
    }
  });
  load();
  initializeMap();
  const stopLive = watchUpdates(root, load, () => busy);
  return () => {
    stopLive();
    disposed = true;
    resizeObserver?.disconnect();
    map?.remove();
  };
}
