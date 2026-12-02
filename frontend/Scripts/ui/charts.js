// Lightweight SVG charts (the Chart.js role, but same-origin and ~200 lines).
// Every chart includes a visually hidden table so the numbers are available to
// screen readers, and data points carry [data-tip] for the shared tooltip.
const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );

function hiddenTable(caption, rows, headers) {
  return `<table class="sr-only"><caption>${esc(caption)}</caption><thead><tr>${headers
    .map((h) => `<th scope="col">${esc(h)}</th>`)
    .join('')}</tr></thead><tbody>${rows
    .map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`)
    .join('')}</tbody></table>`;
}

function smoothPath(points) {
  if (points.length < 2) return points.length ? `M${points[0][0]},${points[0][1]}` : '';
  let d = `M${points[0][0]},${points[0][1]}`;
  for (let i = 0; i < points.length - 1; i++) {
    const [x0, y0] = points[i - 1] || points[i];
    const [x1, y1] = points[i];
    const [x2, y2] = points[i + 1];
    const [x3, y3] = points[i + 2] || points[i + 1];
    const c1x = x1 + (x2 - x0) / 6;
    const c1y = y1 + (y2 - y0) / 6;
    const c2x = x2 - (x3 - x1) / 6;
    const c2y = y2 - (y3 - y1) / 6;
    d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${x2},${y2}`;
  }
  return d;
}

/**
 * Smooth area chart. series: [{ label, value }]
 */
export function areaChart(series, { title = 'Chart', unit = '', height = 180 } = {}) {
  const width = 640;
  const pad = { top: 16, right: 12, bottom: 26, left: 30 };
  const values = series.map((p) => Number(p.value) || 0);
  const max = Math.max(4, ...values);
  const niceMax = Math.ceil(max / 4) * 4;
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const x = (i) => pad.left + (series.length > 1 ? (i / (series.length - 1)) * innerW : innerW / 2);
  const y = (v) => pad.top + innerH - (v / niceMax) * innerH;
  const pts = values.map((v, i) => [Number(x(i).toFixed(1)), Number(y(v).toFixed(1))]);
  const line = smoothPath(pts);
  const area = pts.length
    ? `${line} L${pts[pts.length - 1][0]},${pad.top + innerH} L${pts[0][0]},${pad.top + innerH} Z`
    : '';
  const grid = [0, 0.25, 0.5, 0.75, 1]
    .map((f) => {
      const gy = pad.top + innerH - f * innerH;
      return `<line x1="${pad.left}" x2="${width - pad.right}" y1="${gy}" y2="${gy}"/><text x="${pad.left - 8}" y="${gy + 3}" text-anchor="end">${Math.round(f * niceMax)}</text>`;
    })
    .join('');
  const step = Math.max(1, Math.ceil(series.length / 7));
  const labels = series
    .map((p, i) =>
      i % step === 0 || i === series.length - 1
        ? `<text x="${x(i)}" y="${height - 6}" text-anchor="middle">${esc(p.short ?? p.label)}</text>`
        : ''
    )
    .join('');
  const slot = series.length > 1 ? innerW / (series.length - 1) : innerW;
  const hits = series
    .map(
      (p, i) =>
        `<g class="chart-hit" tabindex="0" data-tip="${esc(p.label)} · ${esc(values[i].toLocaleString())}${unit ? ' ' + esc(unit) : ''}"><rect x="${x(i) - slot / 2}" y="${pad.top}" width="${slot}" height="${innerH}"/><circle cx="${pts[i][0]}" cy="${pts[i][1]}" r="4.5"/></g>`
    )
    .join('');
  const id = 'g' + Math.random().toString(36).slice(2, 8);
  return `<figure class="chart chart-area" aria-label="${esc(title)}">
    <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="presentation">
      <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".32"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
      <g class="chart-grid">${grid}</g><g class="chart-axis">${labels}</g>
      <path class="chart-fill" d="${area}" fill="url(#${id})"/>
      <path class="chart-line" d="${line}" pathLength="1"/>
      ${hits}
    </svg>${hiddenTable(title, series.map((p, i) => [p.label, values[i]]), ['Date', unit || 'Value'])}</figure>`;
}

/**
 * Donut chart. segments: [{ label, value, tone }] where tone is a CSS class suffix.
 */
export function donut(segments, { title = 'Breakdown', centerLabel = 'total' } = {}) {
  const total = segments.reduce((sum, s) => sum + (Number(s.value) || 0), 0);
  const r = 42;
  const c = 2 * Math.PI * r;
  let offset = 0;
  const arcs = total
    ? segments
        .filter((s) => Number(s.value) > 0)
        .map((s) => {
          const length = (Number(s.value) / total) * c;
          const gap = segments.filter((x) => Number(x.value) > 0).length > 1 ? 2 : 0;
          const arc = `<circle class="donut-arc tone-${esc(s.tone)}" r="${r}" cx="60" cy="60" stroke-dasharray="${Math.max(0, length - gap).toFixed(2)} ${c.toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" tabindex="0" data-tip="${esc(s.label)} · ${Number(s.value).toLocaleString()}"/>`;
          offset += length;
          return arc;
        })
        .join('')
    : '';
  return `<figure class="chart chart-donut" aria-label="${esc(title)}">
    <div class="donut-wrap"><svg viewBox="0 0 120 120" role="presentation"><circle class="donut-track" r="${r}" cx="60" cy="60"/>${arcs}</svg>
    <div class="donut-center"><b data-count="${total}">0</b><span>${esc(centerLabel)}</span></div></div>
    <ul class="chart-legend">${segments
      .map(
        (s) =>
          `<li><i class="tone-${esc(s.tone)}"></i><span>${esc(s.label)}</span><b>${Number(s.value).toLocaleString()}</b></li>`
      )
      .join('')}</ul>${hiddenTable(title, segments.map((s) => [s.label, s.value]), ['Category', 'Count'])}</figure>`;
}

/** Diverging daily bars: positive (in) above the axis, negative (out) below. */
export function flowBars(days, { title = 'Stock movements' } = {}) {
  const width = 640;
  const height = 170;
  const mid = 92;
  const max = Math.max(2, ...days.map((d) => Math.max(d.in, d.out)));
  const slot = (width - 20) / Math.max(1, days.length);
  const bw = Math.max(3, Math.min(14, slot * 0.6));
  const scale = (v) => (v / max) * 70;
  const bars = days
    .map((d, i) => {
      const cx = 10 + slot * i + slot / 2;
      return `<g class="chart-hit" tabindex="0" data-tip="${esc(d.label)} · +${d.in} in · −${d.out} out"><rect class="hit" x="${cx - slot / 2}" y="0" width="${slot}" height="${height}"/>
        <rect class="bar-in" x="${cx - bw / 2}" y="${mid - scale(d.in)}" width="${bw}" height="${scale(d.in)}" rx="2"/>
        <rect class="bar-out" x="${cx - bw / 2}" y="${mid + 1}" width="${bw}" height="${scale(d.out)}" rx="2"/></g>`;
    })
    .join('');
  const step = Math.max(1, Math.ceil(days.length / 6));
  const labels = days
    .map((d, i) =>
      i % step === 0
        ? `<text x="${10 + slot * i + slot / 2}" y="${height - 2}" text-anchor="middle">${esc(d.short)}</text>`
        : ''
    )
    .join('');
  return `<figure class="chart chart-flow" aria-label="${esc(title)}"><svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="presentation">
    <line class="axis" x1="0" x2="${width}" y1="${mid}" y2="${mid}"/>${bars}<g class="chart-axis">${labels}</g></svg>
    ${hiddenTable(title, days.map((d) => [d.label, d.in, d.out]), ['Date', 'Units in', 'Units out'])}</figure>`;
}

/** Tiny inline trend line. */
export function sparkline(values, { width = 96, height = 28 } = {}) {
  const max = Math.max(1, ...values);
  const min = Math.min(0, ...values);
  const pts = values.map((v, i) => [
    Number(((i / Math.max(1, values.length - 1)) * (width - 4) + 2).toFixed(1)),
    Number((height - 3 - ((v - min) / (max - min || 1)) * (height - 6)).toFixed(1))
  ]);
  return `<svg class="sparkline" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" aria-hidden="true"><path d="${smoothPath(pts)}" pathLength="1"/></svg>`;
}
