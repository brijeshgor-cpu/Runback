// Streaming Apple Health export.xml parser.
// The export can be several GB, almost all of it <Record> elements. We never build a DOM:
// WorkoutScanner looks only for <Workout …> elements in a text stream and hands each one
// to parseWorkoutElement(), which understands old (attribute-based) and newer
// (WorkoutStatistics-based, iOS 16+) export formats.
import { lengthToMeters, durationToSeconds } from '../core/units.js';
import { dayNumFromYMD, DAY_MS } from '../core/dates.js';

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export function decodeEntities(s) {
  if (s.indexOf('&') < 0) return s;
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENT[e.toLowerCase()] ?? m;
  });
}
const ATTR_RE = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
export function parseAttrs(tag) {
  const out = {};
  ATTR_RE.lastIndex = 0;
  let m;
  while ((m = ATTR_RE.exec(tag))) out[m[1]] = decodeEntities(m[2] ?? m[3] ?? '');
  return out;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(?:(Z)|([+-])(\d{2}):?(\d{2}))?$/;
/** Parses "2024-03-02 07:15:44 +0100". Local date/time are taken from the wall clock as recorded. */
export function parseHKDate(s) {
  const m = DATE_RE.exec(String(s || '').trim());
  if (!m) return null;
  const [y, mo, d, h, mi, se] = [m[1], m[2], m[3], m[4], m[5], m[6] || '0'].map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || se > 60) return null;
  let tzOffsetMin = null;
  if (m[7]) tzOffsetMin = 0;
  else if (m[8]) tzOffsetMin = (m[8] === '-' ? -1 : 1) * (Number(m[9]) * 60 + Number(m[10]));
  const wallMs = dayNumFromYMD(y, mo, d) * DAY_MS + ((h * 60 + mi) * 60 + se) * 1000;
  const ms = wallMs - (tzOffsetMin ?? 0) * 60000;
  const localDate = `${m[1]}-${m[2]}-${m[3]}`;
  return { ms, tzOffsetMin, localDate, localMinutes: h * 60 + mi };
}

/** "4500 cm" -> metres; "152 count/min" -> 152 */
function splitValueUnit(v) {
  const m = /^\s*(-?[\d.]+(?:e[+-]?\d+)?)\s*(.*)$/i.exec(String(v || ''));
  return m ? { value: Number(m[1]), unit: m[2].trim() } : null;
}

const RUN_TYPES = new Set(['HKWorkoutActivityTypeRunning']);
const DIST_STAT = 'HKQuantityTypeIdentifierDistanceWalkingRunning';

/**
 * @returns {{status:'run', workout:Object, routeRef:string|null} | {status:'other', type:string} | {status:'invalid', reason:string}}
 */
export function parseWorkoutElement(xml) {
  const startTagEnd = findTagEnd(xml, 0);
  const attrs = parseAttrs(xml.slice(0, startTagEnd + 1));
  const type = attrs.workoutActivityType || '';
  if (!RUN_TYPES.has(type)) return { status: 'other', type };

  const start = parseHKDate(attrs.startDate);
  const end = parseHKDate(attrs.endDate);
  if (!start) return { status: 'invalid', reason: 'Missing or unreadable start date' };

  // Children (only present in the non-self-closing form)
  const body = startTagEnd + 1 < xml.length ? xml.slice(startTagEnd + 1) : '';
  const routeMatch = /<WorkoutRoute\b[^>]*?(?:\/>|>[\s\S]*?<\/WorkoutRoute>)/.exec(body);
  const bodyNoRoute = routeMatch ? body.replace(routeMatch[0], '') : body;
  const stats = {};
  for (const m of bodyNoRoute.matchAll(/<WorkoutStatistics\b([^>]*?)\/?>/g)) {
    const a = parseAttrs(m[1]);
    if (a.type) stats[a.type] = a;
  }
  const meta = {};
  for (const m of bodyNoRoute.matchAll(/<MetadataEntry\b([^>]*?)\/?>/g)) {
    const a = parseAttrs(m[1]);
    if (a.key) meta[a.key] = a.value;
  }
  let routeRef = null;
  if (routeMatch) {
    const fr = /<FileReference\b([^>]*?)\/?>/.exec(routeMatch[0]);
    if (fr) routeRef = parseAttrs(fr[1]).path || null;
  }

  // Duration: recorded (moving) duration first, otherwise elapsed time from timestamps.
  let durationSec = null, durationKind = 'moving';
  if (attrs.duration != null && attrs.duration !== '') durationSec = durationToSeconds(attrs.duration, attrs.durationUnit || 'min');
  if ((durationSec == null || durationSec <= 0) && end && end.ms > start.ms) { durationSec = (end.ms - start.ms) / 1000; durationKind = 'elapsed'; }
  if (durationSec == null || durationSec <= 0) return { status: 'invalid', reason: 'Missing duration' };

  // Distance: legacy attribute, else WorkoutStatistics.
  let distanceM = null;
  if (attrs.totalDistance != null && attrs.totalDistance !== '') distanceM = lengthToMeters(attrs.totalDistance, attrs.totalDistanceUnit || 'km');
  if ((distanceM == null || distanceM <= 0) && stats[DIST_STAT]?.sum != null) distanceM = lengthToMeters(stats[DIST_STAT].sum, stats[DIST_STAT].unit || 'km');
  if (distanceM != null && distanceM <= 0) distanceM = null;

  // Heart rate
  let avgHR = null;
  const hr = stats.HKQuantityTypeIdentifierHeartRate;
  if (hr?.average != null && /count\/min|bpm/i.test(hr.unit || 'count/min')) avgHR = Number(hr.average);
  if (avgHR == null && meta.HKAverageHeartRate) { const v = splitValueUnit(meta.HKAverageHeartRate); if (v) avgHR = v.value; }

  // Cadence: average steps per minute, derived from the recorded step count over moving time.
  let cadence = null, cadenceKind = null;
  const steps = stats.HKQuantityTypeIdentifierStepCount;
  if (steps?.sum != null && durationSec >= 120) { cadence = Number(steps.sum) / (durationSec / 60); cadenceKind = 'derived-steps'; }

  // Elevation gain
  let elevationGainM = null;
  if (meta.HKElevationAscended) { const v = splitValueUnit(meta.HKElevationAscended); if (v) elevationGainM = lengthToMeters(v.value, v.unit || 'm'); }

  // Indoor / outdoor
  let indoor = null;
  if (meta.HKIndoorWorkout != null) indoor = /^(1|true|yes)$/i.test(String(meta.HKIndoorWorkout).trim());

  const durR = Math.round(durationSec);
  return {
    status: 'run',
    routeRef,
    workout: {
      id: `hk-${start.ms}-${durR}`,
      source: 'apple-health',
      sourceName: attrs.sourceName || null,
      startMs: start.ms,
      tzOffsetMin: start.tzOffsetMin,
      localDate: start.localDate,
      localMinutes: start.localMinutes,
      durationSec,
      durationKind,
      distanceM,
      avgHR: Number.isFinite(avgHR) ? avgHR : null,
      cadence: Number.isFinite(cadence) ? Math.round(cadence) : null,
      cadenceKind,
      elevationGainM: Number.isFinite(elevationGainM) ? elevationGainM : null,
      indoor,
      route: null,
    },
  };
}

/** Index of the '>' closing the tag that starts at `from`, respecting quoted attribute values. */
export function findTagEnd(s, from) {
  let q = null;
  for (let i = from; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (q) { if (c === q) q = null; }
    else if (c === 34 || c === 39) q = c;
    else if (c === 62) return i;
  }
  return -1;
}

const OPEN = '<Workout ';
const OPEN_ALT = '<Workout\n';
const CLOSE = '</Workout>';
const MAX_ELEMENT = 8 * 1024 * 1024;

export class WorkoutScanner {
  constructor(onElement) {
    this.onElement = onElement;
    this.buf = '';
    this.sawHealthData = false;
    this.exportDate = null;
    this.headerScanned = 0;
    this.oversized = 0;
  }
  push(chunk) {
    let buf = this.buf + chunk;
    if (this.headerScanned < 200000) {
      // Header checks only look at the start of the file.
      if (!this.sawHealthData && buf.indexOf('<HealthData') >= 0) this.sawHealthData = true;
      if (!this.exportDate) {
        const m = /<ExportDate\b[^>]*value="([^"]+)"/.exec(buf);
        if (m) this.exportDate = parseHKDate(m[1]);
      }
      this.headerScanned += chunk.length;
    }
    let pos = 0;
    for (;;) {
      let i = buf.indexOf(OPEN, pos);
      const j = buf.indexOf(OPEN_ALT, pos);
      if (j >= 0 && (i < 0 || j < i)) i = j;
      if (i < 0) { pos = Math.max(pos, buf.length - OPEN.length); break; }
      const gt = findTagEnd(buf, i);
      if (gt < 0) { pos = i; break; }
      if (buf.charCodeAt(gt - 1) === 47 /* / */) { this.onElement(buf.slice(i, gt + 1)); pos = gt + 1; continue; }
      const close = buf.indexOf(CLOSE, gt);
      if (close < 0) {
        if (buf.length - i > MAX_ELEMENT) { this.oversized++; pos = gt + 1; continue; }
        pos = i; break;
      }
      this.onElement(buf.slice(i, close + CLOSE.length));
      pos = close + CLOSE.length;
    }
    this.buf = buf.slice(pos);
  }
  end() { this.buf = ''; }
}

/** Minimal GPX reader: returns simplified [lat, lon] points (at most maxPoints). */
export function parseGpxPoints(gpx, maxPoints = 150) {
  const pts = [];
  for (const m of gpx.matchAll(/<trkpt\b([^>]*)>/g)) {
    const a = parseAttrs(m[1]);
    const lat = Number(a.lat), lon = Number(a.lon);
    if (Number.isFinite(lat) && Number.isFinite(lon)) pts.push([lat, lon]);
  }
  if (pts.length <= maxPoints) return { points: pts.map(roundPt), n: pts.length };
  const step = (pts.length - 1) / (maxPoints - 1);
  const out = [];
  for (let k = 0; k < maxPoints; k++) out.push(roundPt(pts[Math.round(k * step)]));
  return { points: out, n: pts.length };
}
const roundPt = ([a, b]) => [Math.round(a * 1e5) / 1e5, Math.round(b * 1e5) / 1e5];
