// The big map behind everything. Uses free OpenStreetMap tiles through Leaflet.
import { icons, esc, showDialog } from './ui.js';

let map;
const markers = {}; // pickup, dropoff, car, me

const ICONS = {
  pickup: () => L.divIcon({ className: '', html: '<div class="pin"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }),
  dropoff: () => L.divIcon({ className: '', html: '<div class="pin drop"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }),
  me: () => L.divIcon({ className: '', html: '<div class="pin me"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }),
  car: () => L.divIcon({ className: '', html: `<div class="car-pin">${icons.car}</div>`, iconSize: [38, 38], iconAnchor: [19, 19] }),
};

let routeLine;

export function initMap() {
  map = L.map('map', { zoomControl: false, attributionControl: true }).setView([20, 0], 2);
  map.attributionControl.setPrefix(false);
  // Free OpenStreetMap tiles, no key needed. Dark mode darkens these same tiles with CSS (see app.css).
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);
  return map;
}

// Draws the driving route as a line. line is a list of [lat, lng], or null to remove it.
export function setRoute(line) {
  if (routeLine) { routeLine.remove(); routeLine = null; }
  if (line && line.length > 1) {
    routeLine = L.polyline(line, { className: 'route-line', weight: 5, opacity: 0.85, interactive: false }).addTo(map);
  }
}

// Gets the road between two points from the server (null if it can't). Remembers recent answers.
const routeCache = new Map();
export async function fetchRoute(api, from, to) {
  const key = `${from.lat},${from.lng};${to.lat},${to.lng}`;
  if (!routeCache.has(key)) {
    try {
      const r = await api('GET', `/route?from=${from.lat},${from.lng}&to=${to.lat},${to.lng}`);
      routeCache.set(key, r.line);
    } catch {
      return null;
    }
  }
  return routeCache.get(key);
}

// Puts a marker at {lat, lng}, or removes it when point is null.
export function setMarker(name, point) {
  if (!point || point.lat == null) {
    if (markers[name]) { markers[name].remove(); delete markers[name]; }
    return;
  }
  const latlng = [point.lat, point.lng];
  if (markers[name]) markers[name].setLatLng(latlng);
  else markers[name] = L.marker(latlng, { icon: ICONS[name](), keyboard: false, zIndexOffset: name === 'car' ? 1000 : 0 }).addTo(map);
}

export function clearMarkers(except = []) {
  for (const name of Object.keys(markers)) if (!except.includes(name)) setMarker(name, null);
  if (!except.includes('route')) setRoute(null);
}

// Zooms the map to show every point given, leaving room for the bottom sheet.
export function fit(points) {
  const valid = points.filter((p) => p && p.lat != null);
  if (!valid.length) return;
  const sheetH = Math.min(document.getElementById('sheet').offsetHeight || 0, window.innerHeight * 0.62);
  const wide = window.innerWidth >= 700;
  const padding = {
    paddingTopLeft: [wide ? 440 : 40, 80],
    paddingBottomRight: [40, wide ? 40 : sheetH + 40],
    maxZoom: 16,
  };
  if (valid.length === 1) {
    map.setView([valid[0].lat, valid[0].lng], 15);
    if (!wide && sheetH) map.panBy([0, sheetH / 2], { animate: false });
  } else {
    map.fitBounds(L.latLngBounds(valid.map((p) => [p.lat, p.lng])), padding);
  }
}

const isIphone = () => /iphone|ipad|ipod/i.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isAndroid = () => /android/i.test(navigator.userAgent);
const isInstalled = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

// Explains how to allow location. A Home Screen app has no entry of its own in the phone's Settings:
// it uses Safari's location setting on iPhone and Chrome's on Android, so say exactly where to look.
export function showLocationHelp() {
  let steps;
  if (isIphone()) {
    steps = `<ol>
      <li>Open <b>Settings → Privacy &amp; Security → Location Services</b>. Make sure it's on, then scroll down to <b>Safari Websites</b> and pick <b>While Using the App</b>.</li>
      <li>Go back to Settings and open <b>Apps → Safari → Location</b> (on older iPhones, <b>Settings → Safari → Location</b>) and pick <b>Ask</b> or <b>Allow</b>.</li>
      ${isInstalled()
        ? '<li>If you tapped <b>Don\'t Allow</b> before, your iPhone remembers that for the Home Screen app. Remove Dekaiah Dash from your Home Screen, open the site in Safari, add it to the Home Screen again, then tap <b>Allow</b> when asked.</li>'
        : '<li>In Safari, tap <b>aA</b> next to the web address, then <b>Website Settings → Location → Allow</b>.</li>'}
    </ol>
    <p class="small muted">There's no Dekaiah Dash entry in Settings. Home Screen apps use Safari's location setting.</p>`;
  } else if (isAndroid()) {
    steps = `<ol>
      <li>Swipe down from the top of the screen and make sure <b>Location</b> is on.</li>
      <li>Open <b>Settings → Apps → Chrome → Permissions → Location</b> and pick <b>Allow only while using the app</b>.</li>
      <li>Open Chrome, tap <b>⋮ → Settings → Site settings → Location</b>. If ${esc(location.hostname)} is under <b>Blocked</b>, tap it and choose <b>Allow</b>.</li>
    </ol>
    <p class="small muted">There's no separate Dekaiah Dash entry. Home Screen apps use Chrome's location setting.</p>`;
  } else {
    steps = `<p>Click the icon to the left of the web address, set <b>Location</b> to <b>Allow</b>, then reload the page.</p>`;
  }
  showDialog('Allow location', steps);
}

// True only if this phone already allowed location, so using it won't pop up a question.
// iPhone Home Screen apps quietly refuse location requests that don't come from a tap, and then
// treat location as blocked until the app is reopened, so anything else must wait for a tap.
export async function locationAllowed() {
  try {
    return (await navigator.permissions.query({ name: 'geolocation' })).state === 'granted';
  } catch {
    return false;
  }
}

// Gets the phone's current location once. Resolves to {lat, lng} or rejects with a friendly message.
// When location is blocked it also shows how to allow it, unless explain is false (quiet checks on start-up).
export function currentLocation({ explain = true } = {}) {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("This phone can't share its location."));
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      (err) => {
        if (err.code === 1) {
          if (explain) showLocationHelp();
          return reject(new Error('Location is blocked for Dekaiah Dash.'));
        }
        reject(new Error("Couldn't find your location. Make sure Location is on, then try again."));
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 }
    );
  });
}

export function directionsLinks(dest) {
  const ll = `${dest.lat},${dest.lng}`;
  return {
    google: `https://www.google.com/maps/dir/?api=1&destination=${ll}&travelmode=driving`,
    apple: `https://maps.apple.com/?daddr=${ll}&dirflg=d`,
  };
}
