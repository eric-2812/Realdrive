// Map editor: draw a road (waypoints snapped to real roads) or an area (a box).

import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { routeThrough } from '../data/routing.js';
import { boxArea, polylineLength } from '../core/geo.js';

const dotIcon = (cls, label = '') =>
  L.divIcon({ className: 'rd-pin ' + cls, html: label ? `<span>${label}</span>` : '', iconSize: [22, 22], iconAnchor: [11, 11] });

export class MapEditor {
  constructor(el, { onChange = () => {}, onRouteStatus = () => {}, labels = {} } = {}) {
    this.onChange = onChange;
    this.onRouteStatus = onRouteStatus;
    this.map = L.map(el, { zoomControl: true, worldCopyJump: true, zoomSnap: 0.5 }).setView([42.53, 1.58], 12);
    const osm = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
    const base = {
      [labels.map || 'Map']: L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: osm,
      }),
      [labels.satellite || 'Satellite']: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
        maxZoom: 19,
        attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics',
      }),
      [labels.terrain || 'Terrain']: L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
        maxZoom: 17,
        attribution: `${osm}, <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)`,
      }),
    };
    Object.values(base)[0].addTo(this.map);
    L.control.layers(base, null, { position: 'topright' }).addTo(this.map);

    this.mode = 'road';
    this.waypoints = [];
    this.route = [];
    this.snapped = false;
    this.snap = true;
    this.corridor = 200;
    this.box = null;
    this.start = null;
    this.corner = null;

    this.layer = L.layerGroup().addTo(this.map);
    this.map.on('click', (e) => this.handleClick(e));
    this.map.on('mousemove', (e) => this.handleMove(e));
    this.map.on('zoomend', () => this.redraw());
    this.routeToken = 0;
  }

  setMode(mode) {
    if (mode === this.mode) return;
    this.mode = mode;
    this.corner = null;
    this.redraw();
    this.onChange();
  }

  setCorridor(m) {
    this.corridor = m;
    this.redraw();
  }

  setSnap(on) {
    this.snap = on;
    this.updateRoute();
  }

  // --- selection state -----------------------------------------------------------

  /** What the builder needs: {route} or {box, start}. */
  selection() {
    if (this.mode === 'road') return this.route.length >= 2 ? { route: this.route, corridor: this.corridor } : null;
    return this.box ? { box: this.box, start: this.start } : null;
  }

  summary() {
    if (this.mode === 'road') return { km: this.route.length >= 2 ? polylineLength(this.route) / 1000 : 0, points: this.waypoints.length, snapped: this.snapped };
    return { km2: this.box ? boxArea(this.box) / 1e6 : 0 };
  }

  toJSON() {
    return { mode: this.mode, waypoints: this.waypoints, route: this.route, snapped: this.snapped, box: this.box, start: this.start, corridor: this.corridor };
  }

  load(p) {
    this.mode = p.mode || (p.box ? 'area' : 'road');
    this.waypoints = p.waypoints || [];
    this.route = p.route || this.waypoints;
    this.snapped = !!p.snapped;
    this.box = p.box || null;
    this.start = p.start || (this.box ? [(this.box.south + this.box.north) / 2, (this.box.west + this.box.east) / 2] : null);
    if (p.corridor) this.corridor = p.corridor;
    this.redraw();
    this.fit();
    this.onChange();
  }

  /** A route from a GPX / KML / GeoJSON file: kept exactly as recorded. */
  loadRoute(pts) {
    this.mode = 'road';
    // Keep a handful of editable waypoints, but drive the exact recorded line.
    const n = Math.min(pts.length, 8);
    this.waypoints = Array.from({ length: n }, (_, i) => pts[Math.round((i * (pts.length - 1)) / (n - 1))]);
    this.route = pts;
    this.snapped = false;
    this.routeToken++;
    this.onRouteStatus('');
    this.redraw();
    this.fit();
    this.onChange();
  }

  loadBox(box) {
    this.mode = 'area';
    this.box = box;
    this.start = [(box.south + box.north) / 2, (box.west + box.east) / 2];
    this.redraw();
    this.fit();
    this.onChange();
  }

  fit() {
    const pts = this.mode === 'road' ? this.route : this.box ? [[this.box.south, this.box.west], [this.box.north, this.box.east]] : [];
    if (pts.length >= 2) this.map.fitBounds(L.latLngBounds(pts), { padding: [40, 40] });
  }

  undo() {
    if (this.mode === 'road') {
      this.waypoints.pop();
      this.updateRoute();
    } else {
      this.box = null;
      this.start = null;
      this.corner = null;
      this.redraw();
      this.onChange();
    }
  }

  reverse() {
    if (this.mode !== 'road') return;
    this.waypoints.reverse();
    this.route = this.route.slice().reverse();
    this.redraw();
    this.onChange();
  }

  clear() {
    if (this.mode === 'road') {
      this.routeToken++;
      this.onRouteStatus('');
      this.waypoints = [];
      this.route = [];
      this.snapped = false;
    } else {
      this.box = null;
      this.start = null;
      this.corner = null;
    }
    this.redraw();
    this.onChange();
  }

  useView() {
    const b = this.map.getBounds();
    // A little inside the visible edges, so the whole box stays on screen.
    const padLat = (b.getNorth() - b.getSouth()) * 0.08, padLon = (b.getEast() - b.getWest()) * 0.08;
    this.loadBox({ south: b.getSouth() + padLat, north: b.getNorth() - padLat, west: b.getWest() + padLon, east: b.getEast() - padLon });
  }

  flyTo(place) {
    if (place.bbox) this.map.fitBounds([[place.bbox[0], place.bbox[2]], [place.bbox[1], place.bbox[3]]], { maxZoom: 15 });
    else this.map.setView([place.lat, place.lon], 14);
  }

  // --- interaction -------------------------------------------------------------------

  handleClick(e) {
    const p = [e.latlng.lat, e.latlng.lng];
    if (this.mode === 'road') {
      this.waypoints.push(p);
      this.updateRoute();
      return;
    }
    if (!this.corner) {
      this.corner = p;
      this.box = null;
      this.redraw();
      return;
    }
    const a = this.corner;
    this.corner = null;
    this.loadBoxNoFit({ south: Math.min(a[0], p[0]), north: Math.max(a[0], p[0]), west: Math.min(a[1], p[1]), east: Math.max(a[1], p[1]) });
  }

  loadBoxNoFit(box) {
    this.box = box;
    this.start = [(box.south + box.north) / 2, (box.west + box.east) / 2];
    this.redraw();
    this.onChange();
  }

  handleMove(e) {
    if (this.mode !== 'area' || !this.corner) return;
    if (!this.rubber) this.rubber = L.rectangle([this.corner, this.corner], { className: 'rd-box rd-rubber', interactive: false }).addTo(this.map);
    this.rubber.setBounds([this.corner, [e.latlng.lat, e.latlng.lng]]);
  }

  async updateRoute() {
    const token = ++this.routeToken;
    if (this.waypoints.length < 2) {
      this.onRouteStatus('');
      this.route = this.waypoints.slice();
      this.snapped = false;
      this.redraw();
      this.onChange();
      return;
    }
    if (!this.snap) {
      this.onRouteStatus('');
      this.route = this.waypoints.slice();
      this.snapped = false;
      this.redraw();
      this.onChange();
      return;
    }
    this.route = this.waypoints.slice();
    this.redraw();
    this.onRouteStatus('loading');
    const r = await routeThrough(this.waypoints);
    if (token !== this.routeToken) return;
    this.route = r.pts;
    this.snapped = r.snapped;
    this.onRouteStatus(r.snapped ? 'ok' : 'failed');
    this.redraw();
    this.onChange();
  }

  // --- drawing ---------------------------------------------------------------------------

  metresToPixels(m) {
    const lat = this.map.getCenter().lat;
    const mpp = (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** this.map.getZoom();
    return m / mpp;
  }

  redraw() {
    this.layer.clearLayers();
    if (this.rubber && (this.mode !== 'area' || !this.corner)) {
      this.rubber.remove();
      this.rubber = null;
    }
    if (this.mode === 'road') {
      if (this.route.length >= 2) {
        L.polyline(this.route, { className: 'rd-corridor', weight: Math.max(4, this.metresToPixels(this.corridor * 2)), interactive: false, lineCap: 'round', lineJoin: 'round' }).addTo(this.layer);
        // Drawn like a road: asphalt with a dashed centre line.
        L.polyline(this.route, { className: 'rd-route', weight: 9, interactive: false, lineCap: 'round', lineJoin: 'round' }).addTo(this.layer);
        L.polyline(this.route, { className: 'rd-route-line', weight: 2, dashArray: '7 9', interactive: false }).addTo(this.layer);
      }
      this.waypoints.forEach((p, i) => {
        const last = i === this.waypoints.length - 1;
        const cls = i === 0 ? 'rd-pin-start' : last ? 'rd-pin-end' : 'rd-pin-mid';
        const label = i === 0 ? 'A' : last ? 'B' : '';
        const m = L.marker(p, { draggable: true, icon: dotIcon(cls, label), keyboard: false }).addTo(this.layer);
        m.on('dragend', () => {
          const ll = m.getLatLng();
          this.waypoints[i] = [ll.lat, ll.lng];
          this.updateRoute();
        });
        m.on('contextmenu', () => {
          this.waypoints.splice(i, 1);
          this.updateRoute();
        });
      });
    } else {
      if (this.corner) L.marker(this.corner, { icon: dotIcon('rd-pin-mid'), interactive: false }).addTo(this.layer);
      if (this.box) {
        L.rectangle([[this.box.south, this.box.west], [this.box.north, this.box.east]], { className: 'rd-box', interactive: false }).addTo(this.layer);
        const m = L.marker(this.start, { draggable: true, icon: dotIcon('rd-pin-start rd-pin-flag', '⚑') }).addTo(this.layer);
        m.on('dragend', () => {
          const ll = m.getLatLng();
          this.start = [ll.lat, ll.lng];
          this.onChange();
        });
      }
    }
  }
}
