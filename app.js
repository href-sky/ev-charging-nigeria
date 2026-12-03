/* ═══════════════════════════════════════════════════════════════
   KILO — dashboard engine (Vanilla JS)
   Handles: map node render, station selection, live state toggling,
   slot selection, reservation flow + countdown, mobile bottom sheet.
   ═══════════════════════════════════════════════════════════════ */

(function () {
  "use strict";

  /* ── Station network (real Lagos coordinates) ── */
  const STATIONS = [
    { id: "ikoyi",   name: "Kilo Hub — Ikoyi",         addr: "Bourdillon Road · 4 min away",       lng: 3.4350, lat: 6.4520, state: "online", avail: 3, total: 4, kw: 150, tag: "Ultra-Fast DC" },
    { id: "lekki",   name: "Kilo Hub — Lekki Phase 1", addr: "Admiralty Way · 9 min away",         lng: 3.4720, lat: 6.4410, state: "solar",  avail: 2, total: 6, kw: 120, tag: "Fast DC · Solar" },
    { id: "vi",      name: "Kilo Hub — Victoria Island", addr: "Adeola Odeku · 6 min away",        lng: 3.4220, lat: 6.4280, state: "online", avail: 5, total: 6, kw: 180, tag: "Ultra-Fast DC" },
    { id: "yaba",    name: "Kilo Hub — Yaba",          addr: "Herbert Macaulay · 14 min away",     lng: 3.3790, lat: 6.5095, state: "busy",   avail: 0, total: 4, kw: 90,  tag: "Fast DC" },
    { id: "ikeja",   name: "Kilo Hub — Ikeja GRA",     addr: "Joel Ogunnaike · 21 min away",       lng: 3.3510, lat: 6.5790, state: "online", avail: 4, total: 4, kw: 150, tag: "Ultra-Fast DC" },
    { id: "ajah",    name: "Kilo Hub — Ajah",          addr: "Lekki-Epe Expressway · 24 min away", lng: 3.5680, lat: 6.4660, state: "solar",  avail: 1, total: 4, kw: 120, tag: "Fast DC · Solar" },
  ];

  const POWER_COPY = {
    online: "Drawing from grid · 100% uptime today",
    solar:  "Grid Independent · running on solar backup",
    busy:   "All plugs in use · grid stable",
  };
  /* ── CONFIG ──
     Paste your Mapbox public token below to go live. Get one free at
     https://account.mapbox.com/access-tokens/  — if left blank, the
     dashboard falls back to the styled placeholder grid automatically. */
  const MAPBOX_TOKEN = "YOUR_MAPBOX_TOKEN_HERE";
  const LAGOS_CENTER = [3.4250, 6.4700];

  const STATUS_LABEL = { online: "Online", solar: "Grid Independent (Solar)", busy: "Fully Occupied" };

  /* ── Element refs ── */
  const el = (id) => document.getElementById(id);
  const panel = el("panel");
  const handle = el("panelHandle");
  const slotsWrap = el("slots");
  const reserveBtn = el("reserveBtn");
  const reserveLabel = reserveBtn.querySelector(".reserve__label");
  const confirmBox = el("confirm");
  const booking = el("booking");

  let activeStation = STATIONS[0];
  let selectedSlot = null;
  let countdownTimer = null;
  let map = null;
  const markers = {};   // id -> { el, marker }

  /* ── Initialize the map (Mapbox GL) ──
     Builds a dark vector map of Lagos and drops a custom marker per hub.
     If no token is configured, we skip and keep the placeholder grid. */
  function initMap() {
    const tokenSet = MAPBOX_TOKEN && MAPBOX_TOKEN !== "YOUR_MAPBOX_TOKEN_HERE";
    if (typeof mapboxgl === "undefined" || !tokenSet) {
      renderFallbackNodes();   // styled placeholder if no token
      return;
    }

    mapboxgl.accessToken = MAPBOX_TOKEN;
    map = new mapboxgl.Map({
      container: "mapCanvas",
      style: "mapbox://styles/mapbox/dark-v11",
      center: LAGOS_CENTER,
      zoom: 11.4,
      pitch: 45,
      bearing: -12,
      attributionControl: false,
    });

    map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), "bottom-right");

    map.on("load", () => {
      // tint the base map toward the brand charcoal
      try {
        map.setPaintProperty("water", "fill-color", "#0b0c0e");
      } catch (e) { /* style layer names vary; non-fatal */ }

      STATIONS.forEach((s) => {
        const node = document.createElement("button");
        node.className = "node";
        node.dataset.id = s.id;
        node.dataset.state = s.state;
        node.setAttribute("aria-label", s.name);
        node.innerHTML =
          '<span class="node__ring"></span>' +
          '<span class="node__core"><svg viewBox="0 0 24 24"><path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z" fill="currentColor"/></svg></span>';
        node.addEventListener("click", () => { selectStation(s.id); map.flyTo({ center: [s.lng, s.lat], zoom: 13, speed: 0.8 }); });

        const marker = new mapboxgl.Marker({ element: node })
          .setLngLat([s.lng, s.lat])
          .addTo(map);
        markers[s.id] = { el: node, marker };
      });

      setActiveMarker(activeStation.id);
    });

    el("liveCount").textContent = STATIONS.filter((s) => s.state !== "busy").length;
  }

  /* ── Fallback: percentage-positioned nodes over the placeholder grid ── */
  function renderFallbackNodes() {
    const map = el("map");
    let layer = document.querySelector(".map__nodes");
    if (!layer) {
      layer = document.createElement("div");
      layer.className = "map__nodes";
      layer.id = "mapNodes";
      el("mapCanvas").after(layer);
    }
    // approximate screen positions for the 6 hubs
    const POS = { ikoyi: [38,46], lekki: [58,62], vi: [47,55], yaba: [30,28], ikeja: [18,18], ajah: [76,74] };
    layer.innerHTML = "";
    STATIONS.forEach((s) => {
      const btn = document.createElement("button");
      btn.className = "node";
      btn.dataset.id = s.id;
      btn.dataset.state = s.state;
      btn.style.left = POS[s.id][0] + "%";
      btn.style.top = POS[s.id][1] + "%";
      btn.setAttribute("aria-label", s.name);
      btn.innerHTML =
        '<span class="node__ring"></span>' +
        '<span class="node__core"><svg viewBox="0 0 24 24"><path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z" fill="currentColor"/></svg></span>' +
        '<span class="node__label">' + s.name.replace("Kilo Hub — ", "") + "</span>";
      btn.addEventListener("click", () => selectStation(s.id));
      layer.appendChild(btn);
      markers[s.id] = { el: btn };
    });
    el("liveCount").textContent = STATIONS.filter((s) => s.state !== "busy").length;
  }

  function setActiveMarker(id) {
    Object.keys(markers).forEach((k) => {
      if (markers[k].el) markers[k].el.classList.toggle("is-active", k === id);
    });
  }

  /* ── Select a station → hydrate the panel ── */
  function selectStation(id) {
    const s = STATIONS.find((x) => x.id === id);
    if (!s) return;
    activeStation = s;

    document.querySelectorAll(".node").forEach((n) => n.classList.toggle("is-active", n.dataset.id === id));
    setActiveMarker(id);

    el("stationName").textContent = s.name;
    el("stationAddr").textContent = s.addr;
    el("plugsAvail").textContent = s.avail;
    el("plugsTotal").textContent = s.total;
    el("speedKw").textContent = s.kw;
    el("speedTag").textContent = s.tag;

    // status badge
    const badge = el("statusBadge");
    badge.dataset.state = s.state;
    badge.querySelector(".badge__label").textContent = STATUS_LABEL[s.state];

    // power row
    const power = el("powerRow");
    power.dataset.state = s.state;
    el("powerText").innerHTML = POWER_COPY[s.state];

    // plug viz
    const viz = el("plugsViz");
    viz.innerHTML = "";
    for (let i = 0; i < s.total; i++) {
      const p = document.createElement("span");
      p.className = "plug" + (i < s.avail ? " is-free" : "");
      viz.appendChild(p);
    }

    renderSlots(s);
    resetReservation();

    // on mobile, open the sheet when a station is chosen
    if (window.matchMedia("(max-width: 860px)").matches) panel.classList.add("is-open");
  }

  /* ── Booking slots — 30-min windows, some randomly taken ── */
  function renderSlots(s) {
    slotsWrap.innerHTML = "";
    selectedSlot = null;
    const now = new Date();
    let h = now.getHours();
    let m = now.getMinutes() < 30 ? 30 : 0;
    if (m === 0) h += 1;

    // seed "taken" slots deterministically from station + fullness
    const takenRatio = 1 - s.avail / s.total;

    for (let i = 0; i < 8; i++) {
      const label = String(h % 24).padStart(2, "0") + ":" + String(m).padStart(2, "0");
      const slot = document.createElement("button");
      slot.className = "slot";
      slot.textContent = label;
      slot.setAttribute("role", "option");

      // pseudo-random taken pattern
      const taken = ((i * 7 + s.name.length) % 10) / 10 < takenRatio * 0.8;
      if (taken || s.state === "busy") {
        slot.disabled = true;
      } else {
        slot.addEventListener("click", () => chooseSlot(slot, label));
      }
      slotsWrap.appendChild(slot);

      m += 30;
      if (m >= 60) { m = 0; h += 1; }
    }
  }

  function chooseSlot(node, label) {
    document.querySelectorAll(".slot").forEach((s) => s.classList.remove("is-selected"));
    node.classList.add("is-selected");
    selectedSlot = label;
    reserveBtn.disabled = false;
    reserveLabel.textContent = "Reserve Plug · " + label;
  }

  /* ── Reservation flow ── */
  reserveBtn.addEventListener("click", () => {
    if (!selectedSlot || reserveBtn.disabled) return;
    reserveBtn.classList.add("is-loading");

    // simulate a network lock
    setTimeout(() => {
      reserveBtn.classList.remove("is-loading");
      booking.hidden = true;
      confirmBox.hidden = false;
      el("confirmHub").textContent = activeStation.name;
      el("confirmSlot").textContent = selectedSlot;
      startCountdown(15 * 60);
    }, 1400);
  });

  function startCountdown(seconds) {
    clearInterval(countdownTimer);
    const out = el("countdown");
    const tick = () => {
      const mm = String(Math.floor(seconds / 60)).padStart(2, "0");
      const ss = String(seconds % 60).padStart(2, "0");
      out.textContent = mm + ":" + ss;
      if (seconds <= 0) {
        clearInterval(countdownTimer);
        out.textContent = "Expired";
        return;
      }
      seconds--;
    };
    tick();
    countdownTimer = setInterval(tick, 1000);
  }

  el("cancelBtn").addEventListener("click", resetReservation);

  function resetReservation() {
    clearInterval(countdownTimer);
    confirmBox.hidden = true;
    booking.hidden = false;
    reserveBtn.classList.remove("is-loading");
    reserveBtn.disabled = true;
    reserveLabel.textContent = "Select a time slot";
    selectedSlot = null;
    document.querySelectorAll(".slot").forEach((s) => s.classList.remove("is-selected"));
  }

  /* ── Live network simulation — availability drifts over time ── */
  function simulateLive() {
    setInterval(() => {
      const s = STATIONS[Math.floor(Math.random() * STATIONS.length)];
      if (s.state === "busy") return;
      const delta = Math.random() > 0.5 ? 1 : -1;
      s.avail = Math.max(0, Math.min(s.total, s.avail + delta));
      // reflect on the active panel if it's the one shown
      if (s.id === activeStation.id) {
        el("plugsAvail").textContent = s.avail;
        const viz = el("plugsViz");
        [...viz.children].forEach((p, i) => p.classList.toggle("is-free", i < s.avail));
      }
    }, 4000);
  }

  /* ── Mobile bottom-sheet drag ── */
  function wireSheet() {
    let startY = 0, currentY = 0, dragging = false;
    const onStart = (e) => {
      if (!window.matchMedia("(max-width: 860px)").matches) return;
      dragging = true;
      startY = (e.touches ? e.touches[0].clientY : e.clientY);
      panel.style.transition = "none";
    };
    const onMove = (e) => {
      if (!dragging) return;
      currentY = (e.touches ? e.touches[0].clientY : e.clientY) - startY;
      const open = panel.classList.contains("is-open");
      const base = open ? 0 : (panel.offsetHeight - 168);
      panel.style.transform = "translateY(" + Math.max(0, base + currentY) + "px)";
    };
    const onEnd = () => {
      if (!dragging) return;
      dragging = false;
      panel.style.transition = "";
      panel.style.transform = "";
      if (currentY < -40) panel.classList.add("is-open");
      else if (currentY > 40) panel.classList.remove("is-open");
      currentY = 0;
    };
    handle.addEventListener("touchstart", onStart, { passive: true });
    handle.addEventListener("touchmove", onMove, { passive: true });
    handle.addEventListener("touchend", onEnd);
    handle.addEventListener("mousedown", onStart);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onEnd);
    // tap handle toggles too
    handle.addEventListener("click", () => panel.classList.toggle("is-open"));
  }

  /* ── Boot ── */
  initMap();
  selectStation("ikoyi");
  simulateLive();
  wireSheet();
})();