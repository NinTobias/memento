(function () {
	// ===== Configuration =====
	// Without js/config.js (see config.example.js) the app runs as a demo with sample data.
	const DEMO = window.MEMENTO_DEMO;
	const IS_DEMO = !window.MEMENTO_CONFIG;
	const CONFIG = IS_DEMO ? DEMO.config : window.MEMENTO_CONFIG;
	const CEMETERIES = CONFIG.CEMETERIES;
	const HOME = CONFIG.HOME;
	const OTHER_CEMETERY = "Sonstige";

	// ===== State =====
	let graves = [];
	let pickedLatitude = null, pickedLongitude = null, pickedAccuracy = null;
	let mainMap, nearbyMap, pickMap, detailMap, pickMarker;
	let nearbyMapInitialized = false;
	let mainMarkers = [];
	let nearbyUserMarker = null;
	let nearbyHomeMarker = null;
	const nearbyGraveMarkers = new Map();
	let userLoc = null;
	let currentDetailId = null;
	let currentSort = "name-asc";

	const filters = {
		cemetery: "",
		abteil: "",
		feld: "",
		reihe: "",
		birthFrom: "",
		birthTo: "",
		deathFrom: "",
		deathTo: "",
		joinFrom: "",
		joinTo: "",
		photo: "",
		vita: "",
		gps: "",
		joined: "",
		position: "",
		dissolved: ""
	};

	const collapsedNearbyGroups = new Set();

	const DEFAULT_CENTER = [HOME.latitude, HOME.longitude];
	const DEFAULT_ZOOM = 13;

	const homeIcon = L.icon({
		iconUrl: "https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-black.png",
		shadowUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png",
		iconSize: [25, 41],
		iconAnchor: [12, 41],
		popupAnchor: [1, -34],
		shadowSize: [41, 41]
	});

	function showSpinner(show) {
		if (show) {
			window.parent.postMessage({ type: "scrollTop" }, "*");
		}
		document.getElementById('spinner').classList.toggle('show', show);
	}

	// ===== Helpers =====
	function isYearOnly(value) {
		return /^\d{4}$/.test(String(value ?? "").trim());
	}
	function yearOf(value) {
		if (!value) return null;
		if (isYearOnly(value)) return Number(String(value).trim());
		const d = new Date(value);
		return Number.isFinite(d.getTime()) ? d.getFullYear() : null;
	}
	function posValue(v) {
		const t = String(v ?? "").trim();
		return t === "0" ? "" : t;
	}
	function isDissolved(g) {
		const v = g && g.aufgeloest;
		return v === true || ["ja", "true", "1", "x"].includes(String(v ?? "").trim().toLowerCase());
	}

	const HAS = {
		photo: g => !!g.bildData,
		vita: g => !!String(g.vita ?? "").trim(),
		gps: g => isDissolved(g) ? null : (g.latitude != null && g.longitude != null),
		joined: g => !!g.beitritt,
		position: g => isDissolved(g) ? null
			: [g.abteil, g.feld, g.reihe, g.nummer].every(v => posValue(v) !== ""),
		dissolved: g => isDissolved(g)
	};
	function matchesTri(mode, has) {
		if (!mode) return true;
		if (has === null) return false;
		return mode === "yes" ? has : !has;
	}
	function inYearRange(year, from, to) {
		if (!from && !to) return true;
		if (year === null) return false;
		return (!from || year >= Number(from)) && (!to || year <= Number(to));
	}

	const posCollator = new Intl.Collator("de", { numeric: true, sensitivity: "base" });
	function comparePos(a, b) {
		const x = posValue(a), y = posValue(b);
		if (!x && !y) return 0;
		if (!x) return 1;
		if (!y) return -1;
		return posCollator.compare(x, y);
	}

	function isFullDate(value) {
		return /^\d{4}-\d{2}-\d{2}/.test(String(value ?? "").trim());
	}
	function parseCoordinate(value) {
		if (value === "" || value == null) return null;
		const n = typeof value === "number" ? value : parseFloat(String(value).replace(",", "."));
		return Number.isFinite(n) ? n : null;
	}
	function gravePosition(g) {
		return [["Abteil", g.abteil], ["Feld", g.feld], ["Reihe", g.reihe], ["Nr.", g.nummer]]
			.filter(([, value]) => String(value ?? '').trim() !== '' && String(value).trim() !== '0')
			.map(([label, value]) => `${label} ${value}`)
			.join(" · ");
	}
	function fmtDate(value) {
		if (!value) return "—";
		if (isYearOnly(value)) return String(value).trim();
		const d = new Date(value);
		if (!isNaN(d)) return d.toLocaleDateString("de-DE");
		return value;
	}
	function toInputDate(value) {
		if (!value || isYearOnly(value)) return "";
		const d = new Date(value);
		if (isNaN(d)) return "";
		const year = d.getFullYear();
		const month = String(d.getMonth() + 1).padStart(2, "0");
		const day = String(d.getDate()).padStart(2, "0");
		return `${year}-${month}-${day}`;
	}
	function distMeters(lat1, lon1, lat2, lon2) {
		const R = 6371000;
		const dLat = (lat2 - lat1) * Math.PI / 180;
		const dLon = (lon2 - lon1) * Math.PI / 180;
		const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
		return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
	}
	function fmtDist(m) {
		if (m < 1000) return Math.round(m) + ' m';
		return (m / 1000).toFixed(2) + ' km';
	}
	function distanceBadge(m) {
		if (m < 300) return "🟢";
		if (m < 1000) return "🟡";
		return "🔴";
	}
	function escapeHtml(value) {
		return String(value ?? "").replace(/[&<>"']/g, c => ({
			"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
		}[c]));
	}
	function openNavigation(lat, lng) {
		const url = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
		window.open(url, "_blank");
	}
	function generateOptimalRoute(graves) {
		if (!userLoc) {
			alert("Bitte zuerst deinen Standort ermitteln.");
			return;
		}
		if (!graves || graves.length === 0) {
			alert("Für diesen Friedhof sind keine Gräber vorhanden.");
			return;
		}
		const remaining = [...graves];
		const ordered = [];
		let currentLat = userLoc.latitude;
		let currentLng = userLoc.longitude;

		while (remaining.length) {
			remaining.sort((a, b) =>
				distMeters(currentLat, currentLng, a.latitude, a.longitude) -
				distMeters(currentLat, currentLng, b.latitude, b.longitude)
			);
			const next = remaining.shift();
			ordered.push(next);
			currentLat = next.latitude;
			currentLng = next.longitude;
		}
		const legs = splitRoute(ordered, L.Browser.mobile ? 3 : 9);
		if (legs.length === 1) {
			window.open(legs[0].url, "_blank");
		} else {
			openRouteLegs(legs, ordered.length);
		}
	}
	// Google Maps links allow only a few waypoints (3 on mobile, 9 elsewhere), so long
	// routes are split into legs. Each leg starts where the previous one ends.
	function splitRoute(stops, maxWaypoints) {
		const point = p => `${p.latitude},${p.longitude}`;
		const size = maxWaypoints + 1; // waypoints + destination
		const legs = [];
		let origin = userLoc;
		for (let i = 0; i < stops.length; i += size) {
			const part = stops.slice(i, i + size);
			const destination = part[part.length - 1];
			const waypoints = part.slice(0, -1).map(point).join("|");
			legs.push({
				from: i + 1,
				to: i + part.length,
				url: `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(point(origin))}&destination=${encodeURIComponent(point(destination))}`
					+ (waypoints ? `&waypoints=${encodeURIComponent(waypoints)}` : "")
					+ "&travelmode=walking"
			});
			origin = destination;
		}
		return legs;
	}
	const routeOverlay = document.getElementById("routeOverlay");
	function openRouteLegs(legs, total) {
		window.parent.postMessage({ type: "scrollTop" }, "*");
		document.getElementById("routeHint").textContent =
			`Google Maps zeigt nur wenige Stopps auf einmal. Die ${total} Gräber sind deshalb auf ${legs.length} Etappen verteilt.`;
		document.getElementById("routeLegs").innerHTML = legs.map((leg, i) => {
			const range = leg.from === leg.to ? `Grab ${leg.from}` : `Gräber ${leg.from}–${leg.to}`;
			return `<a class="btn" href="${escapeHtml(leg.url)}" target="_blank" rel="noopener">Etappe ${i + 1}: ${range}</a>`;
		}).join("");
		routeOverlay.classList.add("show");
	}
	document.getElementById("closeRoute").addEventListener("click", () => routeOverlay.classList.remove("show"));
	routeOverlay.addEventListener("click", e => {
		if (e.target === routeOverlay) routeOverlay.classList.remove("show");
	});
	// The attribution is required by OpenStreetMap.
	function createMap(elementId) {
		const map = L.map(elementId);
		map.attributionControl.setPrefix(false);
		L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
			attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>-Mitwirkende',
			maxZoom: 19
		}).addTo(map);
		enableMobileMapDragging(map);
		return map;
	}
	function addHomeMarker(map) {
		return L.marker([HOME.latitude, HOME.longitude], { icon: homeIcon })
			.addTo(map)
			.bindPopup(`<b>${escapeHtml(HOME.title)}</b><br>${escapeHtml(HOME.text)}`);
	}
	function enableMobileMapDragging(map) {
		if (!L.Browser.mobile) return;
		map.dragging.disable();
		const container = map.getContainer();
		container.addEventListener("touchstart", () => { map.dragging.enable(); });
		document.addEventListener("touchstart", (e) => {
			if (!map._container) return;
			if (!map._container.contains(e.target)) { map.dragging.disable(); }
		});
	}
	function updateCoordinateFields(lat, lng) {
		document.getElementById("f_latitude").value = lat.toFixed(6);
		document.getElementById("f_longitude").value = lng.toFixed(6);
		document.getElementById("coordDisplay").textContent = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
	}
	function sortGraves(list) {
		switch (currentSort) {
			case "name-desc":
				return list.sort((a, b) => (b.nachname || "").localeCompare(a.nachname || "", "de") || (b.vorname || "").localeCompare(a.vorname || "", "de"));
			case "first-name-asc":
				return list.sort((a, b) => (a.vorname || "").localeCompare(b.vorname || "", "de"));
			case "first-name-desc":
				return list.sort((a, b) => (b.vorname || "").localeCompare(a.vorname || "", "de"));
			case "spitzname-asc":
				return list.sort((a, b) => (a.spitzname || "").localeCompare(b.spitzname || "", "de") || (a.nachname || "").localeCompare(b.nachname || "", "de"));
			case "spitzname-desc":
				return list.sort((a, b) => (b.spitzname || "").localeCompare(a.spitzname || "", "de") || (b.nachname || "").localeCompare(a.nachname || "", "de"));
			case "birth-asc":
				return list.sort((a, b) => new Date(a.geboren) - new Date(b.geboren));
			case "birth-desc":
				return list.sort((a, b) => new Date(b.geboren) - new Date(a.geboren));
			case "death-asc":
				return list.sort((a, b) => new Date(a.gestorben) - new Date(b.gestorben));
			case "death-desc":
				return list.sort((a, b) => new Date(b.gestorben) - new Date(a.gestorben));
			case "position-asc":
				return list.sort((a, b) => comparePos(a.friedhof, b.friedhof) || comparePos(a.abteil, b.abteil) || comparePos(a.feld, b.feld) || comparePos(a.reihe, b.reihe) || comparePos(a.nummer, b.nummer) || (a.nachname || "").localeCompare(b.nachname || "", "de"));
			default:
				return list.sort((a, b) => (a.nachname || "").localeCompare(b.nachname || "", "de") || (a.vorname || "").localeCompare(b.vorname || "", "de"));
		}
	}
	function fullName(g) {
		return [g.anrede, g.vorname, g.nachname, g.spitzname ? `„${g.spitzname}“` : ""].filter(Boolean).join(" ");
	}

	function filterGraves(list) {
		const terms = document.getElementById("searchBox").value.toLowerCase().trim().split(/\s+/).filter(Boolean);
		return list.filter(g => {
			if (terms.length) {
				const haystack = [g.anrede, g.vorname, g.nachname, g.spitzname, g.vita, g.friedhof].filter(Boolean).join(" ").toLowerCase();
				if (!terms.every(t => haystack.includes(t))) return false;
			}
			if (filters.cemetery && g.friedhof !== filters.cemetery) return false;
			if (filters.abteil) {
				if (filters.abteil === "__missing__") {
					if (posValue(g.abteil) !== "") return false;
				} else {
					if (posValue(g.abteil) !== filters.abteil) return false;
				}
			}
			if (filters.feld) {
				if (filters.feld === "__missing__") {
					if (posValue(g.feld) !== "") return false;
				} else {
					if (posValue(g.feld) !== filters.feld) return false;
				}
			}
			if (filters.reihe) {
				if (filters.reihe === "__missing__") {
					if (posValue(g.reihe) !== "") return false;
				} else {
					if (posValue(g.reihe) !== filters.reihe) return false;
				}
			}
			if (!inYearRange(yearOf(g.geboren), filters.birthFrom, filters.birthTo)) return false;
			if (!inYearRange(yearOf(g.gestorben), filters.deathFrom, filters.deathTo)) return false;
			if (!inYearRange(yearOf(g.beitritt), filters.joinFrom, filters.joinTo)) return false;
			return Object.keys(HAS).every(key => matchesTri(filters[key], HAS[key](g)));
		});
	}

	// ===== Backend =====
	const CACHE_KEY = 'memento_graves_v1';
	function readCache() {
		try { return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch (e) { return null; }
	}
	function writeCache(data) {
		try { localStorage.setItem(CACHE_KEY, JSON.stringify(data)); } catch (e) { }
	}
	function applyGraves(data) {
		graves = data.map(g => ({
			...g,
			latitude: parseCoordinate(g.latitude),
			longitude: parseCoordinate(g.longitude)
		}));
	}

	async function loadGraves() {
		if (IS_DEMO) {
			// Keep changes made during this session
			applyGraves(graves.length ? graves : DEMO.graves);
			renderDailyMemory();
			renderList();
			if (mainMap) renderMainMarkers();
			return;
		}
		const cached = readCache();
		if (cached && Array.isArray(cached) && cached.length) {
			applyGraves(cached);
			renderDailyMemory();
			renderList();
			if (mainMap) renderMainMarkers();
		} else {
			showSpinner(true);
		}

		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), 45000);
		try {
			const res = await fetch(`${CONFIG.APPS_SCRIPT_URL}?secret=${encodeURIComponent(CONFIG.SECRET)}`, { signal: controller.signal });
			if (!res.ok) throw new Error(`Serverfehler (HTTP ${res.status})`);
			const data = await res.json();
			if (data.error) throw new Error(data.error === 'unauthorized' ? 'Geheimwort stimmt nicht überein' : data.error);
			writeCache(data);
			applyGraves(data);
		} catch (e) {
			console.error(e);
			if (!(cached && cached.length)) {
				const msg = e.name === 'AbortError' ? 'Zeitüberschreitung – bitte Seite neu laden' : (e.message || 'Unbekannter Fehler');
				alert(`Die Gräber konnten nicht geladen werden: ${msg}`);
				graves = [];
			}
		} finally {
			clearTimeout(timer);
		}
		showSpinner(false);
		renderDailyMemory();
		renderList();
		if (mainMap) renderMainMarkers();
	}

	async function upsertGrave(grave, image) {
		if (IS_DEMO) {
			const old = graves.find(g => String(g.id) === String(grave.id));
			const saved = { ...grave, bildData: image || (old ? old.bildData : ""), updatedAt: new Date().toISOString() };
			graves = old ? graves.map(g => g === old ? saved : g) : [...graves, saved];
			return true;
		}
		showSpinner(true);
		try {
			const res = await fetch(CONFIG.APPS_SCRIPT_URL, {
				method: 'POST',
				headers: { 'Content-Type': 'text/plain;charset=utf-8' },
				body: JSON.stringify({ secret: CONFIG.SECRET, action: 'upsert', grave, image })
			});
			if (!res.ok) throw new Error(`Serverfehler (HTTP ${res.status})`);
			const data = await res.json();
			if (data.error) throw new Error(data.error);
			return true;
		} catch (e) {
			alert('Fehler beim Speichern: ' + e.message);
			return false;
		} finally {
			showSpinner(false);
		}
	}

	async function deleteGraveRemote(id) {
		if (IS_DEMO) {
			graves = graves.filter(g => String(g.id) !== String(id));
			return true;
		}
		showSpinner(true);
		try {
			const res = await fetch(CONFIG.APPS_SCRIPT_URL, {
				method: 'POST',
				headers: { 'Content-Type': 'text/plain;charset=utf-8' },
				body: JSON.stringify({ secret: CONFIG.SECRET, action: 'delete', id })
			});
			if (!res.ok) throw new Error(`Serverfehler (HTTP ${res.status})`);
			const data = await res.json();
			if (data.error) throw new Error(data.error);
			return true;
		} catch (e) {
			alert('Fehler beim Löschen: ' + e.message);
			return false;
		} finally {
			showSpinner(false);
		}
	}

	document.getElementById('refreshBtn').addEventListener('click', loadGraves);

	// ===== Tabs =====
	document.querySelectorAll('.tab-btn').forEach(btn => {
		btn.addEventListener('click', () => {
			document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
			btn.classList.add('active');
			const tab = btn.dataset.tab;
			document.getElementById('listTab').style.display = tab === 'list' ? 'block' : 'none';
			document.getElementById('mapView').style.display = tab === 'map' ? 'block' : 'none';
			document.getElementById('nearbyView').style.display = tab === 'nearby' ? 'block' : 'none';
			if (tab === 'map') {
				initMainMapIfNeeded();
				setTimeout(() => mainMap && mainMap.invalidateSize(), 50);
			}
			if (tab === 'nearby') {
				setTimeout(() => { if (nearbyMap) nearbyMap.invalidateSize(); }, 50);
			}
			setTimeout(resizeParent, 120);
		});
	});

	// ===== List =====
	function renderMissingStats() {
		const box = document.getElementById("missingStats");
		const defs = [
			["photo", n => "ohne Foto"],
			["gps", n => "ohne GPS"],
			["position", n => n === 1 ? "Liegeplatz unvollständig" : "Liegeplätze unvollständig"],
			["vita", n => "ohne Vita"],
			["joined", n => "ohne Beitritt"]
		];
		const chips = defs
			.map(([key, label]) => {
				const n = graves.filter(g => HAS[key](g) === false).length;
				return { key, n, text: label(n) };
			})
			.filter(c => c.n > 0 || filters[c.key] === "no");
		if (!chips.length) { box.innerHTML = ""; return; }
		box.innerHTML = '<span class="ms-label">Fehlt noch:</span>' + chips.map(c =>
			`<button type="button" class="stat-chip${filters[c.key] === "no" ? " active" : ""}" data-key="${c.key}"><b>${c.n}</b> ${c.text}</button>`
		).join("");
		box.querySelectorAll(".stat-chip").forEach(btn => {
			btn.addEventListener("click", () => {
				const key = btn.dataset.key;
				filters[key] = filters[key] === "no" ? "" : "no";
				updateFilterBadge();
				renderList();
			});
		});
	}

	function renderList() {
		renderMissingStats();
		const container = document.getElementById('listView');
		const filtered = sortGraves(filterGraves(graves));

		const summary = document.getElementById("listSummary");
		if (filtered.length === graves.length) {
			summary.textContent = `${graves.length} Einträge im Verzeichnis`;
		} else {
			summary.textContent = `${filtered.length} von ${graves.length} Einträgen angezeigt`;
		}

		if (filtered.length === 0) {
			container.innerHTML = `<div class="empty">${graves.length === 0 ? 'Noch keine Einträge vorhanden.' : 'Keine Treffer für diese Suche.'}</div>`;
			return;
		}
		container.innerHTML = filtered.map(g => `
			<div class="grave-card${isDissolved(g) ? " dissolved" : ""}" data-id="${escapeHtml(g.id)}">
				${isDissolved(g) ? '<div class="dissolved-tag">Aufgelöst</div>' : ""}
				<div class="name">${escapeHtml(fullName(g))}</div>
				<div class="dates">${escapeHtml(fmtDate(g.geboren))} – ${escapeHtml(fmtDate(g.gestorben))}</div>
				${(g.friedhof || gravePosition(g)) ? `
				<div class="loc">
					📍 ${escapeHtml(g.friedhof || "")}
					${gravePosition(g) ? `<br>${escapeHtml(gravePosition(g))}` : ""}
				</div>` : ""}
				${g.beitritt ? `<div class="beitritt">🗓️ Beitritt: ${escapeHtml(fmtDate(g.beitritt))}</div>` : ""}
			</div>
		`).join("");
		container.querySelectorAll('.grave-card').forEach(card => {
			card.addEventListener('click', () => openDetail(card.dataset.id));
		});
		setTimeout(resizeParent, 50);
	}
	document.getElementById('searchBox').addEventListener('input', renderList);
	document.getElementById('sortSelect').addEventListener('change', function () {
		currentSort = this.value;
		renderList();
	});

	function renderDailyMemory() {
		const box = document.getElementById("dailyMemory");
		const today = new Date();
		const month = today.getMonth() + 1;
		const day = today.getDate();
		const memories = [];
		graves.forEach(g => {
			if (isFullDate(g.gestorben)) {
				const death = new Date(g.gestorben);
				if (death.getMonth() + 1 === month && death.getDate() === day) {
					memories.push({ type: "death", years: today.getFullYear() - death.getFullYear(), grave: g });
				}
			}
			if (isFullDate(g.geboren)) {
				const birth = new Date(g.geboren);
				if (birth.getMonth() + 1 === month && birth.getDate() === day) {
					memories.push({ type: "birth", years: today.getFullYear() - birth.getFullYear(), grave: g });
				}
			}
		});

		if (memories.length === 0) {
			box.style.display = "none";
			return;
		}

		memories.sort((a, b) => b.years - a.years);
		box.style.display = "block";
		box.innerHTML = `
			<h2>🕯️ Memento des Tages</h2>
			${memories.slice(0, 3).map(m => `
				<div class="person">
					<div class="title">${escapeHtml(fullName(m.grave))}</div>
					<div class="subtitle">
						${m.type === "death"
				? `Heute ist der <strong>${m.years}. Todestag</strong>.`
				: `Heute wäre der <strong>${m.years}. Geburtstag</strong>.`
			}
					</div>
					<div>${escapeHtml(fmtDate(m.grave.geboren))} – ${escapeHtml(fmtDate(m.grave.gestorben))}</div>
					${m.grave.friedhof ? `<div class="location">📍 ${escapeHtml(m.grave.friedhof)}</div>` : ""}
					<div style="margin-top:14px;">
						<button class="btn small memory-detail-btn wine" data-id="${escapeHtml(m.grave.id)}">Mehr erfahren →</button>
					</div>
				</div>
			`).join("")}
		`;
		box.querySelectorAll(".memory-detail-btn").forEach(btn => {
			btn.addEventListener("click", () => openDetail(btn.dataset.id));
		});
	}

	// ===== Map =====
	function initMainMapIfNeeded() {
		if (mainMap) return;
		mainMap = createMap('mainMap').setView(DEFAULT_CENTER, DEFAULT_ZOOM);
		addHomeMarker(mainMap);
		renderMainMarkers();
		const points = [DEFAULT_CENTER, ...mainMarkers.map(m => m.getLatLng())];
		mainMap.fitBounds(L.latLngBounds(points), { padding: [45, 45], maxZoom: DEFAULT_ZOOM });
	}
	function renderMainMarkers() {
		mainMarkers.forEach(m => mainMap.removeLayer(m));
		mainMarkers = [];
		const withCoords = graves.filter(g => !isDissolved(g) && g.latitude != null && g.longitude != null);
		withCoords.forEach(g => {
			const marker = L.marker([g.latitude, g.longitude]).addTo(mainMap);
			marker.bindPopup(`
				<b>${escapeHtml(fullName(g))}</b><br>
				${escapeHtml(fmtDate(g.geboren))} – ${escapeHtml(fmtDate(g.gestorben))}<br>
				${escapeHtml(gravePosition(g))}
			`);
			mainMarkers.push(marker);
		});
	}

	// ===== Nearby =====
	let locationWatcher = null;
	document.getElementById('locateBtn').addEventListener('click', () => {
		if (!navigator.geolocation) {
			alert('Standortbestimmung wird von diesem Browser nicht unterstützt.');
			return;
		}
		if (locationWatcher !== null) {
			navigator.geolocation.clearWatch(locationWatcher);
		}
		locationWatcher = navigator.geolocation.watchPosition(pos => {
			userLoc = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
			renderNearby();
		}, err => {
			alert('Standort konnte nicht ermittelt werden: ' + err.message);
		}, { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 });
	});

	function renderNearby() {
		document.getElementById('locateBox').style.display = 'none';
		const withCoords = graves.filter(g => !isDissolved(g) && g.latitude != null && g.longitude != null);
		const mapDiv = document.getElementById('nearbyMap');
		mapDiv.style.display = 'block';

		if (!nearbyMap) {
			nearbyMap = createMap('nearbyMap');
		}

		if (!nearbyUserMarker) {
			nearbyUserMarker = L.circleMarker([userLoc.latitude, userLoc.longitude], { radius: 8, color: '#7a2e2e', fillColor: '#7a2e2e', fillOpacity: 0.9 }).addTo(nearbyMap);
			nearbyUserMarker.bindPopup('Dein Standort');
		} else {
			nearbyUserMarker.setLatLng([userLoc.latitude, userLoc.longitude]);
		}

		if (!nearbyHomeMarker) {
			nearbyHomeMarker = addHomeMarker(nearbyMap);
		}

		const withDist = withCoords.map(g => ({ ...g, dist: distMeters(userLoc.latitude, userLoc.longitude, g.latitude, g.longitude) })).sort((a, b) => a.dist - b.dist);

		const seenIds = new Set();
		withDist.forEach(g => {
			seenIds.add(String(g.id));
			const popupHtml = `<b>${escapeHtml(fullName(g))}</b><br>${escapeHtml(fmtDate(g.geboren))} – ${escapeHtml(fmtDate(g.gestorben))}<br>${escapeHtml(gravePosition(g))}`;
			let marker = nearbyGraveMarkers.get(String(g.id));
			if (!marker) {
				marker = L.marker([g.latitude, g.longitude]).addTo(nearbyMap);
				marker.bindPopup(popupHtml);
				nearbyGraveMarkers.set(String(g.id), marker);
			} else {
				marker.setPopupContent(popupHtml);
			}
		});
		nearbyGraveMarkers.forEach((marker, id) => {
			if (!seenIds.has(id)) {
				nearbyMap.removeLayer(marker);
				nearbyGraveMarkers.delete(id);
			}
		});

		if (!nearbyMapInitialized) {
			const allPts = [[userLoc.latitude, userLoc.longitude], ...withCoords.map(g => [g.latitude, g.longitude])];
			if (allPts.length > 1) {
				nearbyMap.fitBounds(L.latLngBounds(allPts), { padding: [30, 30], maxZoom: 17 });
			} else {
				nearbyMap.setView([userLoc.latitude, userLoc.longitude], 16);
			}
			nearbyMapInitialized = true;
			setTimeout(() => nearbyMap.invalidateSize(), 50);
		}

		const listEl = document.getElementById('nearbyList');
		const summaryEl = document.getElementById('nearbySummary');
		const nearestCard = document.getElementById('nearestCard');

		if (withDist.length === 0) {
			summaryEl.innerHTML = "";
			nearestCard.style.display = "none";
			listEl.innerHTML = '<div class="empty">Noch keine Gräber mit hinterlegtem Standort.</div>';
			return;
		}

		summaryEl.innerHTML = `<strong style="display: inline-block; padding-top: 10px;">${withDist.length}</strong> Gräber mit Standort gefunden`;

		const nearest = withDist[0];
		nearestCard.style.display = "block";
		nearestCard.innerHTML = `
			<div class="daily-memory">
				<h2 style="color:var(--gold);">⭐ Nächstes Grab</h2>
				<div class="person">
					<div class="title">${escapeHtml(fullName(nearest))}</div>
					<div class="subtitle">${distanceBadge(nearest.dist)} ${fmtDist(nearest.dist)} entfernt</div>
					<div class="location">
						${escapeHtml(nearest.friedhof || "Unbekannter Friedhof")}<br>
						${escapeHtml(gravePosition(nearest))}
					</div>
					<div style="margin-top:18px;display:flex;gap:10px;flex-wrap:wrap;">
						<button class="btn primary-highlight" id="nearestNavigate">🧭 Navigation starten</button>
						<button class="btn wine" id="nearestDetail">Mehr erfahren →</button>
					</div>
				</div>
			</div>
		`;

		document.getElementById("nearestNavigate").addEventListener("click", () => {
			openNavigation(nearest.latitude, nearest.longitude);
		});
		document.getElementById("nearestDetail").addEventListener("click", () => {
			openDetail(nearest.id);
		});

		const groups = Object.fromEntries([...CEMETERIES, OTHER_CEMETERY].map(name => [name, []]));
		withDist.forEach(g => groups[CEMETERIES.includes(g.friedhof) ? g.friedhof : OTHER_CEMETERY].push(g));

		listEl.innerHTML = "";
		Object.entries(groups).forEach(([title, graves]) => {
			if (!graves.length) return;
			listEl.innerHTML += `
				<div class="nearby-group ${collapsedNearbyGroups.has(title) ? "collapsed" : ""}">
					<div class="nearby-group-header">
						<div class="group-title">
							<span class="toggle">${collapsedNearbyGroups.has(title) ? "▶" : "▼"} ${escapeHtml(title)}</span>
							<span class="count">(${graves.length})</span>
						</div>
						<button class="btn secondary route-btn" data-cemetery="${escapeHtml(title)}">🧭 Route</button>
					</div>
					<div class="nearby-group-content">
						${graves.map(g => `
							<div class="nearby-item" data-id="${escapeHtml(g.id)}">
								<span>${escapeHtml(fullName(g))}</span>
								<span class="dist">${distanceBadge(g.dist)} ${fmtDist(g.dist)}</span>
							</div>
						`).join("")}
					</div>
				</div>
			`;
		});

		listEl.querySelectorAll(".nearby-item").forEach(item => {
			item.addEventListener("click", () => openDetail(item.dataset.id));
		});
		listEl.querySelectorAll(".nearby-group-header").forEach(header => {
			header.addEventListener("click", () => {
				const group = header.parentElement;
				group.classList.toggle("collapsed");
				const groupName = header.querySelector("span:first-child").textContent.substring(2);

				if (group.classList.contains("collapsed")) collapsedNearbyGroups.add(groupName);
				else collapsedNearbyGroups.delete(groupName);

				const title = header.querySelector("span:first-child");
				const name = title.textContent.substring(2);
				title.textContent = (group.classList.contains("collapsed") ? "▶ " : "▼ ") + name;
			});
		});
		listEl.querySelectorAll(".route-btn").forEach(btn => {
			btn.addEventListener("click", e => {
				e.stopPropagation();
				const cemetery = btn.dataset.cemetery;
				generateOptimalRoute(groups[cemetery]);
			});
		});
	}

	// ===== Form =====
	const formOverlay = document.getElementById('formOverlay');
	const graveForm = document.getElementById('graveForm');

	function openForm(grave) {
		document.getElementById('formTitle').textContent = grave ? 'Eintrag bearbeiten' : 'Neuer Eintrag';
		document.getElementById('editId').value = grave ? grave.id : '';
		document.getElementById('f_anrede').value = grave ? (grave.anrede || "") : "";
		document.getElementById('f_vorname').value = grave ? (grave.vorname || "") : "";
		document.getElementById('f_nachname').value = grave ? (grave.nachname || "") : "";
		document.getElementById('f_spitzname').value = grave ? (grave.spitzname || "") : "";

		if (grave && isYearOnly(grave.geboren)) {
			document.getElementById('f_geboren_typ').value = 'year';
			document.getElementById('f_geboren_year').value = String(grave.geboren).trim();
			document.getElementById('f_geboren_date').value = '';
			document.getElementById('f_geboren_date').style.display = 'none';
			document.getElementById('f_geboren_year').style.display = 'block';
		} else {
			document.getElementById('f_geboren_typ').value = 'exact';
			document.getElementById('f_geboren_date').value = grave ? toInputDate(grave.geboren) : '';
			document.getElementById('f_geboren_year').value = '';
			document.getElementById('f_geboren_date').style.display = 'block';
			document.getElementById('f_geboren_year').style.display = 'none';
		}
		if (grave && isYearOnly(grave.gestorben)) {
			document.getElementById('f_sterben_typ').value = 'year';
			document.getElementById('f_sterben_year').value = String(grave.gestorben).trim();
			document.getElementById('f_sterben_date').value = '';
			document.getElementById('f_sterben_date').style.display = 'none';
			document.getElementById('f_sterben_year').style.display = 'block';
		} else {
			document.getElementById('f_sterben_typ').value = 'exact';
			document.getElementById('f_sterben_date').value = grave ? toInputDate(grave.gestorben) : '';
			document.getElementById('f_sterben_year').value = '';
			document.getElementById('f_sterben_date').style.display = 'block';
			document.getElementById('f_sterben_year').style.display = 'none';
		}
		if (grave && isYearOnly(grave.beitritt)) {
			document.getElementById('f_beitritt_typ').value = 'year';
			document.getElementById('f_beitritt_year').value = String(grave.beitritt).trim();
			document.getElementById('f_beitritt_date').value = '';
			document.getElementById('f_beitritt_date').style.display = 'none';
			document.getElementById('f_beitritt_year').style.display = 'block';
		} else {
			document.getElementById('f_beitritt_typ').value = 'exact';
			document.getElementById('f_beitritt_date').value = grave ? toInputDate(grave.beitritt) : '';
			document.getElementById('f_beitritt_year').value = '';
			document.getElementById('f_beitritt_date').style.display = 'block';
			document.getElementById('f_beitritt_year').style.display = 'none';
		}

		document.getElementById('f_friedhof').value = grave ? (grave.friedhof || '') : '';
		document.getElementById('f_aufgeloest').checked = grave ? isDissolved(grave) : false;
		document.getElementById('f_abteil').value = grave ? (grave.abteil || '') : '';
		document.getElementById('f_feld').value = grave ? (grave.feld || '') : '';
		document.getElementById('f_reihe').value = grave ? (grave.reihe || '') : '';
		document.getElementById('f_nummer').value = grave ? (grave.nummer || '') : '';
		document.getElementById('f_vita').value = grave ? (grave.vita || '') : '';
		document.getElementById('f_bild').value = "";
		document.getElementById("f_latitude").value = "";
		document.getElementById("f_longitude").value = "";
		document.getElementById("coordDisplay").textContent = "Kein Standort gesetzt";
		pickedLatitude = grave && grave.latitude != null ? grave.latitude : null;
		pickedLongitude = grave && grave.longitude != null ? grave.longitude : null;
		pickedAccuracy = null;

		if (pickedLatitude != null && pickedLongitude != null) {
			updateCoordinateFields(pickedLatitude, pickedLongitude);
		}
		updateCoordDisplay();
		formOverlay.classList.add('show');
		setTimeout(initPickMap, 30);
	}

	function closeFormFn() {
		formOverlay.classList.remove('show');
		graveForm.reset();
		if (pickMap) { pickMap.remove(); pickMap = null; pickMarker = null; }
	}

	document.getElementById("addBtn").addEventListener("click", () => {
		window.parent.postMessage({ type: "scrollTop" }, "*");
		openForm(null);
	});
	document.getElementById('closeForm').addEventListener('click', closeFormFn);
	document.getElementById('cancelForm').addEventListener('click', closeFormFn);
	formOverlay.addEventListener("click", e => {
		if (e.target === formOverlay) closeFormFn();
	});

	function extractYear(dateString) {
		if (!dateString) return "";
		const match = String(dateString).match(/^(\d{4})/);
		return match ? match[1] : "";
	}

	// Switching a date field to "year only" carries the year over
	document.getElementById('f_geboren_typ').addEventListener('change', function () {
		const isYear = this.value === 'year';
		if (isYear) {
			const dateVal = document.getElementById('f_geboren_date').value;
			const year = extractYear(dateVal);
			if (year) document.getElementById('f_geboren_year').value = year;
		}
		document.getElementById('f_geboren_date').style.display = isYear ? 'none' : 'block';
		document.getElementById('f_geboren_year').style.display = isYear ? 'block' : 'none';
	});

	document.getElementById('f_sterben_typ').addEventListener('change', function () {
		const isYear = this.value === 'year';
		if (isYear) {
			const dateVal = document.getElementById('f_sterben_date').value;
			const year = extractYear(dateVal);
			if (year) document.getElementById('f_sterben_year').value = year;
		}
		document.getElementById('f_sterben_date').style.display = isYear ? 'none' : 'block';
		document.getElementById('f_sterben_year').style.display = isYear ? 'block' : 'none';
	});

	document.getElementById('f_beitritt_typ').addEventListener('change', function () {
		const isYear = this.value === 'year';
		if (isYear) {
			const dateVal = document.getElementById('f_beitritt_date').value;
			const year = extractYear(dateVal);
			if (year) document.getElementById('f_beitritt_year').value = year;
		}
		document.getElementById('f_beitritt_date').style.display = isYear ? 'none' : 'block';
		document.getElementById('f_beitritt_year').style.display = isYear ? 'block' : 'none';
	});

	// Returns null if both fields are empty and undefined if the input is invalid
	function readCoordinateFields() {
		const latText = document.getElementById("f_latitude").value.trim();
		const lngText = document.getElementById("f_longitude").value.trim();
		if (!latText && !lngText) return null;
		// Fields show 6 decimals; keep the more precise original if they are unchanged
		if (pickedLatitude != null && latText === pickedLatitude.toFixed(6) && lngText === pickedLongitude.toFixed(6)) {
			return { latitude: pickedLatitude, longitude: pickedLongitude };
		}
		const latitude = parseCoordinate(latText), longitude = parseCoordinate(lngText);
		if (latitude === null || longitude === null || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return undefined;
		return { latitude, longitude };
	}

	function updateCoordDisplay() {
		const el = document.getElementById('coordDisplay');
		el.textContent = (pickedLatitude != null)
			? `Standort gesetzt: ${pickedLatitude.toFixed(5)}, ${pickedLongitude.toFixed(5)}${pickedAccuracy != null ? ` · GPS-Genauigkeit ca. ${Math.round(pickedAccuracy)} m` : ''}`
			: 'Kein Standort gesetzt – auf Karte klicken';
	}

	function initPickMap() {
		if (pickMap) { pickMap.invalidateSize(); return; }
		const center = pickedLatitude != null ? [pickedLatitude, pickedLongitude] : DEFAULT_CENTER;
		const zoom = pickedLatitude != null ? 15 : DEFAULT_ZOOM;
		pickMap = createMap('pickMap').setView(center, zoom);

		if (pickedLatitude != null) {
			pickMarker = L.marker([pickedLatitude, pickedLongitude]).addTo(pickMap);
		}
		pickMap.on('click', e => {
			pickedLatitude = e.latlng.lat;
			pickedLongitude = e.latlng.lng;
			pickedAccuracy = null;
			updateCoordinateFields(pickedLatitude, pickedLongitude);
			if (pickMarker) pickMap.removeLayer(pickMarker);
			pickMarker = L.marker([pickedLatitude, pickedLongitude]).addTo(pickMap);
			updateCoordDisplay();
		});

		document.getElementById("currentLocationBtn").onclick = () => {
			if (!("geolocation" in navigator)) {
				alert("Dein Browser unterstützt keine Standortermittlung.");
				return;
			}
			const button = document.getElementById("currentLocationBtn");
			button.disabled = true;
			button.textContent = "⏳ Standort wird ermittelt …";
			navigator.geolocation.getCurrentPosition(position => {
				const lat = position.coords.latitude;
				const lng = position.coords.longitude;
				pickedAccuracy = position.coords.accuracy;
				pickedLatitude = lat;
				pickedLongitude = lng;
				if (pickMarker) {
					pickMarker.setLatLng([lat, lng]);
				} else {
					pickMarker = L.marker([lat, lng]).addTo(pickMap);
				}
				pickMap.setView([lat, lng], 19);
				updateCoordinateFields(lat, lng);
				updateCoordDisplay();
				button.disabled = false;
				button.textContent = "🧭 Aktuellen Standort verwenden";
			}, error => {
				alert("Standortermittlung fehlgeschlagen.");
				button.disabled = false;
				button.textContent = "🧭 Aktuellen Standort verwenden";
			}, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
		};

		document.getElementById("setMarkerBtn").onclick = () => {
			const coords = readCoordinateFields();
			if (!coords) {
				alert("Bitte gültige Koordinaten eingeben.");
				return;
			}
			const lat = coords.latitude, lng = coords.longitude;
			pickedLatitude = lat;
			pickedLongitude = lng;
			pickedAccuracy = null;
			if (pickMarker) pickMarker.setLatLng([lat, lng]);
			else pickMarker = L.marker([lat, lng]).addTo(pickMap);
			pickMap.panTo([lat, lng]);
			updateCoordinateFields(lat, lng);
			updateCoordDisplay();
		};
	}

	graveForm.addEventListener('submit', async e => {
		e.preventDefault();
		const file = document.getElementById("f_bild").files[0];
		if (file && !file.type.startsWith("image/")) {
			alert("Bitte nur Bilddateien hochladen.");
			return;
		}

		let newBildData = null;
		if (file) {
			try {
				newBildData = await new Promise((resolve, reject) => {
					const reader = new FileReader();
					reader.onerror = reject;
					reader.onload = evt => {
						const img = new Image();
						img.onerror = reject;
						img.onload = () => {
							const MAX = 800;
							let { width, height } = img;
							if (width > height) {
								if (width > MAX) { height = Math.round(height * MAX / width); width = MAX; }
							} else {
								if (height > MAX) { width = Math.round(width * MAX / height); height = MAX; }
							}
							const canvas = document.createElement('canvas');
							canvas.width = width;
							canvas.height = height;
							canvas.getContext('2d').drawImage(img, 0, 0, width, height);
							resolve(canvas.toDataURL('image/jpeg', 0.8));
						};
						img.src = evt.target.result;
					};
					reader.readAsDataURL(file);
				});
			} catch (err) {
				alert('Das Bild konnte nicht verarbeitet werden.');
				return;
			}
		}

		const existingGrave = graves.find(x => String(x.id) === String(document.getElementById('editId').value));
		const geboren = document.getElementById('f_geboren_typ').value === 'year'
			? document.getElementById('f_geboren_year').value.trim()
			: document.getElementById('f_geboren_date').value;
		const gestorben = document.getElementById('f_sterben_typ').value === 'year'
			? document.getElementById('f_sterben_year').value.trim()
			: document.getElementById('f_sterben_date').value;
		const beitritt = document.getElementById('f_beitritt_typ').value === 'year'
			? document.getElementById('f_beitritt_year').value.trim()
			: document.getElementById('f_beitritt_date').value;

		if (!geboren || !gestorben) {
			alert("Bitte Geburts- und Sterbedatum angeben.");
			return;
		}
		const coords = readCoordinateFields();
		if (coords === undefined) {
			alert("Bitte gültige Koordinaten eingeben oder beide Felder leer lassen.");
			return;
		}
		const id = document.getElementById('editId').value || ('g' + Date.now());
		const data = {
			id,
			anrede: document.getElementById("f_anrede").value.trim(),
			vorname: document.getElementById("f_vorname").value.trim(),
			nachname: document.getElementById("f_nachname").value.trim(),
			spitzname: document.getElementById("f_spitzname").value.trim(),
			geboren,
			gestorben,
			beitritt,
			friedhof: document.getElementById('f_friedhof').value,
			aufgeloest: document.getElementById('f_aufgeloest').checked ? 'ja' : '',
			abteil: document.getElementById('f_abteil').value.trim(),
			feld: document.getElementById('f_feld').value,
			reihe: document.getElementById('f_reihe').value,
			nummer: document.getElementById('f_nummer').value,
			vita: document.getElementById('f_vita').value.trim(),
			latitude: coords ? coords.latitude : null,
			longitude: coords ? coords.longitude : null
		};
		formOverlay.classList.remove('show');
		const ok = await upsertGrave(data, newBildData);
		if (ok) {
			closeFormFn();
			await loadGraves();
			if (mainMap) renderMainMarkers();
		} else {
			formOverlay.classList.add('show'); // keep the input if saving failed
		}
	});

	// ===== Detail view =====
	const detailOverlay = document.getElementById('detailOverlay');
	function openDetail(id) {
		const g = graves.find(x => String(x.id) === String(id));
		if (!g) return;
		currentDetailId = id;
		document.getElementById('d_name').textContent = fullName(g);
		document.getElementById('d_dates').textContent = `${fmtDate(g.geboren)} – ${fmtDate(g.gestorben)}`;

		const imgWrap = document.getElementById("d_image_wrap");
		const img = document.getElementById("d_image");
		if (g.bildData) {
			img.decoding = "async";
			img.src = g.bildData;
			img.dataset.full = g.bildData.replace('&sz=w800', '&sz=s0');
			img.alt = fullName(g);
			imgWrap.style.display = "block";
		} else {
			imgWrap.style.display = "none";
			img.src = "";
		}

		document.getElementById('d_dissolved').style.display = isDissolved(g) ? 'inline-block' : 'none';
		document.getElementById('d_beitritt').textContent = g.beitritt ? fmtDate(g.beitritt) : '—';
		document.getElementById('d_loc').textContent = [g.friedhof, gravePosition(g)].filter(Boolean).join(" · ") || "—";
		document.getElementById('d_vita').textContent = g.vita || '—';

		const mapDiv = document.getElementById('detailMap');
		window.parent.postMessage({ type: "scrollTop" }, "*");
		if (g.latitude != null && g.longitude != null) {
			mapDiv.style.display = 'block';
			detailOverlay.classList.add('show');
			const coord = document.getElementById("detailCoords");
			coord.style.display = "block";
			coord.textContent = `Koordinaten: ${g.latitude.toFixed(6)}, ${g.longitude.toFixed(6)}`;
			setTimeout(() => {
				if (detailMap) { detailMap.remove(); detailMap = null; }
				detailMap = createMap('detailMap').setView([g.latitude, g.longitude], 16);
				L.marker([g.latitude, g.longitude]).addTo(detailMap);
				detailMap.invalidateSize();
			}, 60);
		} else {
			mapDiv.style.display = 'none';
			detailOverlay.classList.add('show');
			document.getElementById("detailCoords").style.display = "none";
		}

		const navBtn = document.getElementById("navigateBtn");
		if (g.latitude != null && g.longitude != null) {
			navBtn.style.display = "inline-block";
			navBtn.onclick = () => openNavigation(g.latitude, g.longitude);
		} else {
			navBtn.style.display = "none";
		}

		const updatedWrap = document.getElementById('d_updated_wrap');
		const updatedEl = document.getElementById('d_updated');
		if (g.updatedAt) {
			const d = new Date(g.updatedAt);
			if (!isNaN(d)) {
				const formatted = d.toLocaleDateString("de-DE", {
					day: "2-digit", month: "2-digit", year: "numeric",
					hour: "2-digit", minute: "2-digit"
				});
				updatedEl.textContent = `Zuletzt geändert am ${formatted} Uhr`;
				updatedWrap.style.display = 'block';
			} else {
				updatedWrap.style.display = 'none';
			}
		} else {
			updatedWrap.style.display = 'none';
		}
	}

	// ===== Lightbox =====
	const lightbox = document.getElementById('lightboxOverlay');
	const lightboxImg = document.getElementById('lightboxImg');

	function openLightbox(smallSrc, fullSrc, alt) {
		window.parent.postMessage({ type: "scrollTop" }, "*");
		lightboxImg.alt = alt || "";
		lightboxImg.src = smallSrc;
		lightbox.classList.add('show');
		if (fullSrc && fullSrc !== smallSrc) {
			const pre = new Image();
			pre.onload = () => {
				if (lightbox.classList.contains('show')) lightboxImg.src = fullSrc;
				setTimeout(resizeParent, 50);
			};
			pre.src = fullSrc;
		}
	}
	function closeLightbox() {
		lightbox.classList.remove('show');
	}
	document.getElementById('d_image').addEventListener('click', e => {
		const img = e.currentTarget;
		if (!img.src) return;
		openLightbox(img.src, img.dataset.full, img.alt);
	});
	lightbox.addEventListener('click', closeLightbox);
	document.addEventListener('keydown', e => {
		if (e.key === 'Escape' && lightbox.classList.contains('show')) closeLightbox();
	});


	document.getElementById('closeDetail').addEventListener('click', () => detailOverlay.classList.remove('show'));
	document.getElementById('editBtn').addEventListener('click', () => {
		const g = graves.find(x => String(x.id) === String(currentDetailId));
		detailOverlay.classList.remove('show');
		openForm(g);
	});
	document.getElementById('deleteBtn').addEventListener('click', async () => {
		const g = graves.find(x => String(x.id) === String(currentDetailId));
		if (!g) return;
		if (!confirm(`„${fullName(g)}" wirklich endgültig aus dem Verzeichnis löschen?`)) return;
		const ok = await deleteGraveRemote(currentDetailId);
		if (ok) {
			detailOverlay.classList.remove('show');
			await loadGraves();
			if (mainMap) renderMainMarkers();
		}
	});
	detailOverlay.addEventListener("click", e => {
		if (e.target === detailOverlay) detailOverlay.classList.remove("show");
	});

	// ===== Filter =====
	const filterOverlay = document.getElementById("filterOverlay");

	function openFilter() {
		syncFilterForm();
		filterOverlay.classList.add("show");
	}
	function closeFilter() { filterOverlay.classList.remove("show"); }

	function fillPositionSelect(selectId, field, cemetery, selected) {
		const values = [...new Set(
			graves.filter(g => !cemetery || g.friedhof === cemetery).map(g => posValue(g[field])).filter(Boolean)
		)].sort((a, b) => posCollator.compare(a, b));
		const sel = document.getElementById(selectId);
		sel.innerHTML = '<option value="">Alle</option>' +
			values.map(v => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join("") +
			'<option value="__missing__">Fehlt (leer)</option>';
		sel.value = (values.includes(selected) || selected === "__missing__") ? selected : "";
	}
	function fillPositionFilters(cemetery, sel = {}) {
		fillPositionSelect("filterAbteil", "abteil", cemetery, sel.abteil ?? document.getElementById("filterAbteil").value);
		fillPositionSelect("filterFeld", "feld", cemetery, sel.feld ?? document.getElementById("filterFeld").value);
		fillPositionSelect("filterReihe", "reihe", cemetery, sel.reihe ?? document.getElementById("filterReihe").value);
	}
	document.getElementById("filterCemetery").addEventListener("change", function () {
		fillPositionFilters(this.value);
	});

	function syncFilterForm() {
		document.getElementById("filterCemetery").value = filters.cemetery;
		fillPositionFilters(filters.cemetery, { abteil: filters.abteil, feld: filters.feld, reihe: filters.reihe });
		document.getElementById("filterBirthFrom").value = filters.birthFrom;
		document.getElementById("filterBirthTo").value = filters.birthTo;
		document.getElementById("filterDeathFrom").value = filters.deathFrom;
		document.getElementById("filterDeathTo").value = filters.deathTo;
		document.getElementById("filterJoinFrom").value = filters.joinFrom;
		document.getElementById("filterJoinTo").value = filters.joinTo;
		document.getElementById("filterPhoto").value = filters.photo;
		document.getElementById("filterVita").value = filters.vita;
		document.getElementById("filterGPS").value = filters.gps;
		document.getElementById("filterJoined").value = filters.joined;
		document.getElementById("filterPosition").value = filters.position;
		document.getElementById("filterDissolved").value = filters.dissolved;
	}

	document.getElementById("filterBtn").addEventListener("click", () => {
		window.parent.postMessage({ type: "scrollTop" }, "*");
		openFilter();
	});
	document.getElementById("closeFilter").addEventListener("click", closeFilter);
	filterOverlay.addEventListener("click", e => { if (e.target === filterOverlay) closeFilter(); });

	document.getElementById("applyFilter").addEventListener("click", () => {
		filters.cemetery = document.getElementById("filterCemetery").value;
		filters.birthFrom = document.getElementById("filterBirthFrom").value;
		filters.birthTo = document.getElementById("filterBirthTo").value;
		filters.deathFrom = document.getElementById("filterDeathFrom").value;
		filters.deathTo = document.getElementById("filterDeathTo").value;
		filters.abteil = document.getElementById("filterAbteil").value;
		filters.feld = document.getElementById("filterFeld").value;
		filters.reihe = document.getElementById("filterReihe").value;
		filters.joinFrom = document.getElementById("filterJoinFrom").value;
		filters.joinTo = document.getElementById("filterJoinTo").value;
		filters.photo = document.getElementById("filterPhoto").value;
		filters.vita = document.getElementById("filterVita").value;
		filters.gps = document.getElementById("filterGPS").value;
		filters.joined = document.getElementById("filterJoined").value;
		filters.position = document.getElementById("filterPosition").value;
		filters.dissolved = document.getElementById("filterDissolved").value;
		updateFilterBadge();
		closeFilter();
		renderList();
	});

	document.getElementById("resetFilter").addEventListener("click", () => {
		filters.cemetery = ""; filters.birthFrom = ""; filters.birthTo = "";
		filters.deathFrom = ""; filters.deathTo = ""; filters.abteil = "";
		filters.feld = ""; filters.reihe = ""; filters.joinFrom = "";
		filters.joinTo = ""; filters.photo = ""; filters.vita = "";
		filters.gps = ""; filters.joined = ""; filters.position = "";
		filters.dissolved = "";
		syncFilterForm();
		updateFilterBadge();
		renderList();
	});

	function getActiveFilterCount() {
		let count = 0;
		if (filters.cemetery) count++;
		if (filters.birthFrom) count++;
		if (filters.birthTo) count++;
		if (filters.deathFrom) count++;
		if (filters.deathTo) count++;
		if (filters.abteil) count++;
		if (filters.feld) count++;
		if (filters.reihe) count++;
		if (filters.joinFrom) count++;
		if (filters.joinTo) count++;
		if (filters.photo) count++;
		if (filters.vita) count++;
		if (filters.gps) count++;
		if (filters.joined) count++;
		if (filters.position) count++;
		if (filters.dissolved) count++;
		return count;
	}

	function updateFilterBadge() {
		const badge = document.getElementById("filterCount");
		const count = getActiveFilterCount();
		if (count > 0) {
			badge.textContent = count;
			badge.style.display = "inline-block";
		} else {
			badge.style.display = "none";
		}
	}

	// ===== Init =====
	["f_friedhof", "filterCemetery"].forEach(id => {
		const select = document.getElementById(id);
		CEMETERIES.forEach(name => select.add(new Option(name, name)));
	});
	if (IS_DEMO) {
		document.getElementById("footerNote").textContent =
			"Demo mit erfundenen Daten · Änderungen gehen beim Neuladen verloren";
	}
	loadGraves();
})();

// ===== Iframe resizing =====
function resizeParent() {
	if (window.parent === window) return;
	let height = document.body.scrollHeight;

	document.querySelectorAll(".overlay.show").forEach(ov => {
		const modal = ov.querySelector(".modal");
		if (!modal) return;
		const o = getComputedStyle(ov), m = getComputedStyle(modal);
		const need = (parseFloat(o.paddingTop) || 0) + (parseFloat(o.paddingBottom) || 0) + modal.offsetHeight + (parseFloat(m.marginBottom) || 0);
		height = Math.max(height, Math.ceil(need));
	});

	window.parent.postMessage({ type: "resize-iframe", height }, "*");
}
window.addEventListener("load", resizeParent);
window.addEventListener("resize", resizeParent);
new ResizeObserver(resizeParent).observe(document.body);

document.querySelectorAll(".overlay").forEach(ov => {
	new MutationObserver(() => setTimeout(resizeParent, 30)).observe(ov, { attributes: true, attributeFilter: ["class"] });
	const modal = ov.querySelector(".modal");
	if (modal) new ResizeObserver(resizeParent).observe(modal);
});
