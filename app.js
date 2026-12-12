(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const startInput = $("startStop");
  const endInput = $("endStop");
  const startSuggestions = $("startSuggestions");
  const endSuggestions = $("endSuggestions");
  const resultsSection = $("resultsSection");
  const resultsList = $("resultsList");
  const resultCount = $("resultCount");
  const journeySummary = $("journeySummary");
  const dataNotice = $("dataNotice");

  let stops = [];
  let stopById = new Map();
  let routes = [];
  let selectedStart = null;
  let selectedEnd = null;

  const clean = (value) => String(value ?? "").trim();
  const norm = (value) => clean(value).toLocaleLowerCase("en-IN").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
  }

  function addStop(id, name, lat, lon) {
    const stopId = clean(id);
    const stopName = clean(name);
    if (!stopId || !stopName) return;
    stopById.set(stopId, { id: stopId, name: stopName, lat: Number(lat), lon: Number(lon) });
  }

  function loadVrsFormat(data) {
    // VRS normalized format: { stops:[{id,name}], routes:[{id,number,stopIds}] }
    data.stops.forEach((s) => addStop(s.id ?? s.stop_id, s.name ?? s.stop_name, s.lat, s.lon));
    data.routes.forEach((r) => {
      const ids = (r.stopIds ?? r.stop_ids ?? r.stops ?? []).map((x) =>
        typeof x === "object" ? clean(x.id ?? x.stop_id) : clean(x)
      ).filter((id) => stopById.has(id));
      if (ids.length >= 2) routes.push({
        id: clean(r.id ?? r.route_id ?? r.number),
        label: clean(r.number ?? r.route_number ?? r.name ?? r.id ?? "BMTC"),
        name: clean(r.name ?? r.long_name ?? ""),
        stopIds: ids
      });
    });
  }

  function loadCompactBmtcFormat(data) {
    // Uploaded BMTC feed format:
    // stops: [stop_id, stop_name, latitude, longitude]
    // routes: [route_id, route_number, route_name, description, variants]
    data.stops.forEach((s) => {
      if (Array.isArray(s)) addStop(s[0], s[1], s[2], s[3]);
      else addStop(s.id ?? s.stop_id, s.name ?? s.stop_name, s.lat, s.lon);
    });

    data.routes.forEach((r) => {
      if (!Array.isArray(r)) return;
      const routeId = clean(r[0]);
      const routeNumber = clean(r[1]);
      const routeName = clean(r[2]);
      const variants = Array.isArray(r[4]) ? r[4] : [];
      variants.forEach((variant, index) => {
        const ids = Array.isArray(variant.s) ? variant.s.map(clean).filter((id) => stopById.has(id)) : [];
        if (ids.length < 2) return;
        routes.push({
          id: `${routeId}:${index}`,
          label: routeNumber || routeId,
          name: routeName,
          headsign: clean(variant.h),
          direction: clean(variant.d),
          times: Array.isArray(variant.a) ? variant.a : [],
          stopIds: ids
        });
      });
    });
  }

  function rebuildUniqueStops() {
    const grouped = new Map();
    for (const stop of stopById.values()) {
      const key = norm(stop.name);
      if (!key) continue;
      if (!grouped.has(key)) grouped.set(key, { name: stop.name, ids: [], lat: stop.lat, lon: stop.lon });
      grouped.get(key).ids.push(stop.id);
    }
    stops = [...grouped.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  async function loadDataset() {
    const candidates = ["bmtc-data.json.gz", "bmtc-data.json"];
    let lastError = null;
    for (const filename of candidates) {
      try {
        const response = await fetch(filename, { cache: "no-store" });
        if (!response.ok) throw new Error(`${filename}: HTTP ${response.status}`);
        let data;
        if (filename.endsWith(".gz")) {
          if (!("DecompressionStream" in window)) throw new Error("This browser cannot decompress gzip. Use a modern browser.");
          const stream = response.body.pipeThrough(new DecompressionStream("gzip"));
          data = JSON.parse(await new Response(stream).text());
        } else {
          data = await response.json();
        }
        if (!data || !Array.isArray(data.stops) || !Array.isArray(data.routes)) {
          throw new Error("Dataset must contain stops and routes arrays.");
        }

        stopById.clear();
        routes = [];
        if (Array.isArray(data.stops[0])) loadCompactBmtcFormat(data);
        else loadVrsFormat(data);
        rebuildUniqueStops();

        if (!stops.length || !routes.length) throw new Error("Dataset loaded, but no usable stops/routes were found.");
        dataNotice.hidden = true;
        console.info(`VRS dataset loaded: ${stopById.size} stop IDs, ${stops.length} unique stop names, ${routes.length} route variants.`);
        return;
      } catch (error) {
        lastError = error;
      }
    }
    dataNotice.hidden = false;
    dataNotice.querySelector("p").textContent =
      `${lastError?.message || "BMTC dataset could not be loaded."} Ensure bmtc-data.json.gz is in the repository root.`;
  }

  function showSuggestions(query, container, inputKind) {
    container.replaceChildren();
    const q = norm(query);
    if (!q || !stops.length) return;
    const matches = stops
      .filter((stop) => norm(stop.name).includes(q))
      .sort((a, b) => {
        const aStarts = norm(a.name).startsWith(q) ? 0 : 1;
        const bStarts = norm(b.name).startsWith(q) ? 0 : 1;
        return aStarts - bStarts || a.name.localeCompare(b.name);
      })
      .slice(0, 8);

    matches.forEach((stop) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "suggestion";
      button.setAttribute("role", "option");
      button.innerHTML = `<span>${escapeHtml(stop.name)}</span><small>Bengaluru BMTC stop</small>`;
      button.addEventListener("click", () => {
        if (inputKind === "start") {
          selectedStart = stop;
          startInput.value = stop.name;
        } else {
          selectedEnd = stop;
          endInput.value = stop.name;
        }
        container.replaceChildren();
        updateClearButtons();
      });
      container.appendChild(button);
    });
  }

  function updateClearButtons() {
    $("clearStart").hidden = !startInput.value;
    $("clearEnd").hidden = !endInput.value;
  }

  function findForwardIndex(stopIds, candidateIds, fromIndex = 0) {
    const candidateSet = new Set(candidateIds);
    for (let i = fromIndex; i < stopIds.length; i++) {
      if (candidateSet.has(stopIds[i])) return i;
    }
    return -1;
  }

  function findDirect(start, end) {
    const found = [];
    routes.forEach((route) => {
      const from = findForwardIndex(route.stopIds, start.ids, 0);
      if (from < 0) return;
      const to = findForwardIndex(route.stopIds, end.ids, from + 1);
      if (to > from) found.push({ type: "direct", label: route.label, legs: [{ route, from, to }] });
    });
    return found;
  }

  function findOneTransfer(start, end) {
    const found = [];
    const maxResults = 40;
    const routesFromStart = routes.filter((r) => findForwardIndex(r.stopIds, start.ids) >= 0);
    const routesToEnd = routes.filter((r) => findForwardIndex(r.stopIds, end.ids) >= 0);

    for (const a of routesFromStart) {
      const startIndex = findForwardIndex(a.stopIds, start.ids);
      for (const b of routesToEnd) {
        if (a.id === b.id) continue;
        const endIndex = findForwardIndex(b.stopIds, end.ids);
        if (endIndex < 1) continue;
        const bTransferIndexes = new Map();
        for (let j = 0; j < endIndex; j++) {
          if (!bTransferIndexes.has(b.stopIds[j])) bTransferIndexes.set(b.stopIds[j], j);
        }
        for (let i = startIndex + 1; i < a.stopIds.length; i++) {
          const transferId = a.stopIds[i];
          if (!bTransferIndexes.has(transferId)) continue;
          const secondIndex = bTransferIndexes.get(transferId);
          if (secondIndex >= endIndex) continue;
          found.push({
            type: "transfer",
            label: `${a.label} + ${b.label}`,
            legs: [
              { route: a, from: startIndex, to: i },
              { route: b, from: secondIndex, to: endIndex }
            ],
            transferId
          });
          break;
        }
        if (found.length >= maxResults) return found;
      }
    }
    return found;
  }

  function stopName(id) {
    return stopById.get(id)?.name || id;
  }

  function renderRoute(result) {
    const card = document.createElement("article");
    card.className = "route-card";
    const top = document.createElement("div");
    top.className = "route-top";
    const left = document.createElement("div");
    const number = document.createElement("div");
    number.className = "route-number";
    number.textContent = result.label;
    const meta = document.createElement("div");
    meta.className = "route-meta";
    meta.textContent = result.type === "direct" ? "No bus change" : "One bus change";
    left.append(number, meta);
    const type = document.createElement("span");
    type.className = "route-type";
    type.textContent = result.type === "direct" ? "DIRECT" : "1 TRANSFER";
    top.append(left, type);
    card.appendChild(top);

    result.legs.forEach((leg, index) => {
      const list = document.createElement("div");
      list.className = "route-stops";
      const first = document.createElement("div");
      first.className = "route-stop endpoint";
      first.textContent = stopName(leg.route.stopIds[leg.from]);
      const last = document.createElement("div");
      last.className = "route-stop endpoint";
      last.textContent = stopName(leg.route.stopIds[leg.to]);
      list.append(first, last);
      card.appendChild(list);
      if (index === 0 && result.type === "transfer") {
        const transfer = document.createElement("div");
        transfer.className = "transfer-note";
        transfer.textContent = `Change buses at ${stopName(result.transferId)}`;
        card.appendChild(transfer);
      }
    });
    return card;
  }

  function searchRoutes() {
    if (!selectedStart || !selectedEnd) {
      alert("Please choose both starting and destination stops from the suggestions.");
      return;
    }
    if (selectedStart.name === selectedEnd.name) {
      alert("Starting stop and destination cannot be the same.");
      return;
    }

    const direct = findDirect(selectedStart, selectedEnd);
    const transfers = findOneTransfer(selectedStart, selectedEnd);
    const all = [...direct, ...transfers];

    resultsSection.hidden = false;
    resultCount.textContent = `${all.length} option${all.length === 1 ? "" : "s"}`;
    journeySummary.innerHTML = `<strong>${escapeHtml(selectedStart.name)}</strong><span>→</span><strong>${escapeHtml(selectedEnd.name)}</strong>`;
    resultsList.replaceChildren();

    if (!all.length) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = "No matching direct or one-transfer route was found in this dataset. Check the stop names and dataset coverage; this result does not prove that BMTC has no service.";
      resultsList.appendChild(empty);
    } else {
      all.forEach((route) => resultsList.appendChild(renderRoute(route)));
    }
    resultsSection.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  startInput.addEventListener("input", () => {
    selectedStart = null;
    showSuggestions(startInput.value, startSuggestions, "start");
    updateClearButtons();
  });
  endInput.addEventListener("input", () => {
    selectedEnd = null;
    showSuggestions(endInput.value, endSuggestions, "end");
    updateClearButtons();
  });
  $("clearStart").addEventListener("click", () => {
    startInput.value = ""; selectedStart = null; startSuggestions.replaceChildren(); updateClearButtons(); startInput.focus();
  });
  $("clearEnd").addEventListener("click", () => {
    endInput.value = ""; selectedEnd = null; endSuggestions.replaceChildren(); updateClearButtons(); endInput.focus();
  });
  $("searchBtn").addEventListener("click", searchRoutes);
  document.addEventListener("click", (event) => {
    if (!startSuggestions.contains(event.target) && event.target !== startInput) startSuggestions.replaceChildren();
    if (!endSuggestions.contains(event.target) && event.target !== endInput) endSuggestions.replaceChildren();
  });

  loadDataset();
})();
