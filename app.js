
const fromInput = document.getElementById("fromStop");
const toInput = document.getElementById("toStop");

const fromSuggestions = document.getElementById("fromSuggestions");
const toSuggestions = document.getElementById("toSuggestions");

const searchBtn = document.getElementById("searchBtn");
const statusBox = document.getElementById("status");
const resultsBox = document.getElementById("results");

let stopsByName = new Map();
let stopById = new Map();
let variants = [];
let variantsByStop = new Map();

let selectedFrom = null;
let selectedTo = null;
let dataReady = false;

// Load BMTC dataset
async function loadBMTCData() {
    try {
        statusBox.textContent = "Loading BMTC data...";

        let data;

        try {
            const response = await fetch("bmtc-data.json.gz");

            if (!response.ok) {
                throw new Error("Gzip file not found");
            }

            if (!("DecompressionStream" in window)) {
                throw new Error("Gzip decompression is not supported");
            }

            const compressed = await response.arrayBuffer();

            const stream = new Blob([compressed])
                .stream()
                .pipeThrough(new DecompressionStream("gzip"));

            data = await new Response(stream).json();

        } catch (gzipError) {
            const response = await fetch("bmtc-data.json");

            if (!response.ok) {
                throw new Error("Could not load BMTC dataset");
            }

            data = await response.json();
        }

        processBMTCData(data);

        dataReady = true;

        statusBox.textContent =
            `${stopById.size.toLocaleString()} BMTC stops loaded.`;

    } catch (error) {
        console.error(error);

        statusBox.textContent =
            "Unable to load BMTC data. Check your dataset file.";
    }
}

// Process the uploaded BMTC format
function processBMTCData(data) {
    if (!data || !Array.isArray(data.stops) ||
        !Array.isArray(data.routes)) {
        throw new Error("Invalid BMTC dataset format");
    }

    stopsByName.clear();
    stopById.clear();
    variants = [];
    variantsByStop.clear();

    // Read stops
    for (const stop of data.stops) {
        const [id, name, latitude, longitude] = stop;

        const stopObject = {
            id: String(id),
            name: String(name),
            latitude,
            longitude
        };

        stopById.set(stopObject.id, stopObject);

        const normalizedName = normalizeName(name);

        if (!stopsByName.has(normalizedName)) {
            stopsByName.set(normalizedName, {
                name: String(name).trim(),
                ids: []
            });
        }

        stopsByName.get(normalizedName).ids.push(stopObject.id);
    }

    // Read routes and route variants
    for (const route of data.routes) {
        const [
            routeId,
            routeNumber,
            routeName,
            description,
            routeVariants
        ] = route;

        for (const variant of routeVariants || []) {
            const stopIds = (variant.s || []).map(String);

            if (stopIds.length < 2) continue;

            const routeObject = {
                routeId,
                number: routeNumber,
                name: routeName,
                description,
                headsign: variant.h || "",
                direction: variant.d || "",
                stopIds
            };

            variants.push(routeObject);

            // Build stop-to-route index
            for (const stopId of new Set(stopIds)) {
                if (!variantsByStop.has(stopId)) {
                    variantsByStop.set(stopId, []);
                }

                variantsByStop.get(stopId).push(routeObject);
            }
        }
    }
}

function normalizeName(name) {
    return String(name)
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
}

// Show stop suggestions
function showSuggestions(input, box, selectedType) {
    const query = normalizeName(input.value);

    box.innerHTML = "";

    if (query.length < 2) return;

    const matches = [];

    for (const [key, stop] of stopsByName) {
        if (key.includes(query)) {
            matches.push(stop);

            if (matches.length >= 10) break;
        }
    }

    for (const stop of matches) {
        const item = document.createElement("div");

        item.className = "suggestion-item";
        item.textContent = stop.name;

        item.addEventListener("click", () => {
            input.value = stop.name;
            box.innerHTML = "";

            if (selectedType === "from") {
                selectedFrom = stop;
            } else {
                selectedTo = stop;
            }
        });

        box.appendChild(item);
    }
}

fromInput.addEventListener("input", () => {
    selectedFrom = null;
    showSuggestions(fromInput, fromSuggestions, "from");
});

toInput.addEventListener("input", () => {
    selectedTo = null;
    showSuggestions(toInput, toSuggestions, "to");
});

// Close suggestions when clicking elsewhere
document.addEventListener("click", (event) => {
    if (!fromInput.contains(event.target) &&
        !fromSuggestions.contains(event.target)) {
        fromSuggestions.innerHTML = "";
    }

    if (!toInput.contains(event.target) &&
        !toSuggestions.contains(event.target)) {
        toSuggestions.innerHTML = "";
    }
});

// Get stop name
function getStopName(id) {
    return stopById.get(String(id))?.name || "Unknown stop";
}

// Find direct buses
function findDirectRoutes(startIds, endIds) {
    const endSet = new Set(endIds);
    const results = [];
    const seen = new Set();

    for (const startId of startIds) {
        const possibleRoutes = variantsByStop.get(startId) || [];

        for (const route of possibleRoutes) {
            const startIndex = route.stopIds.indexOf(startId);

            if (startIndex === -1) continue;

            let endIndex = -1;

            for (let i = startIndex + 1; i < route.stopIds.length; i++) {
                if (endSet.has(route.stopIds[i])) {
                    endIndex = i;
                    break;
                }
            }

            if (endIndex === -1) continue;

            const key =
                `${route.routeId}_${route.direction}_${startId}_${route.stopIds[endIndex]}`;

            if (seen.has(key)) continue;
            seen.add(key);

            results.push({
                type: "direct",
                route,
                startId,
                endId: route.stopIds[endIndex],
                startIndex,
                endIndex
            });
        }
    }

    return results;
}

// Find buses with one connection
function findConnectingRoutes(startIds, endIds) {
    const results = [];
    const seen = new Set();
    const endSet = new Set(endIds);

    for (const startId of startIds) {
        const firstRoutes = variantsByStop.get(startId) || [];

        for (const firstRoute of firstRoutes) {
            const firstStartIndex =
                firstRoute.stopIds.indexOf(startId);

            if (firstStartIndex === -1) continue;

            for (
                let i = firstStartIndex + 1;
                i < firstRoute.stopIds.length;
                i++
            ) {
                const transferId = firstRoute.stopIds[i];

                const secondRoutes =
                    variantsByStop.get(transferId) || [];

                for (const secondRoute of secondRoutes) {
                    if (firstRoute.routeId === secondRoute.routeId &&
                        firstRoute.direction === secondRoute.direction) {
                        continue;
                    }

                    const secondTransferIndex =
                        secondRoute.stopIds.indexOf(transferId);

                    if (secondTransferIndex === -1) continue;

                    let finalIndex = -1;

                    for (
                        let j = secondTransferIndex + 1;
                        j < secondRoute.stopIds.length;
                        j++
                    ) {
                        if (endSet.has(secondRoute.stopIds[j])) {
                            finalIndex = j;
                            break;
                        }
                    }

                    if (finalIndex === -1) continue;

                    const endId = secondRoute.stopIds[finalIndex];

                    const key =
                        `${firstRoute.routeId}_${firstRoute.direction}_${secondRoute.routeId}_${secondRoute.direction}_${startId}_${transferId}_${endId}`;

                    if (seen.has(key)) continue;
                    seen.add(key);

                    results.push({
                        type: "connecting",
                        firstRoute,
                        secondRoute,
                        startId,
                        transferId,
                        endId
                    });

                    if (results.length >= 40) {
                        return results;
                    }
                }
            }
        }
    }

    return results;
}

// Create a route card safely
function createRouteCard(routeData) {
    const card = document.createElement("div");
    card.className = "route-card";

    if (routeData.type === "direct") {
        const route = routeData.route;

        const heading = document.createElement("h3");
        heading.textContent = `BMTC ${route.number}`;

        const type = document.createElement("span");
        type.className = "route-type";
        type.textContent = "Direct bus";

        const details = document.createElement("p");
        details.textContent =
            `Board: ${getStopName(routeData.startId)}\n` +
            `Get down: ${getStopName(routeData.endId)}\n` +
            `Direction: ${route.headsign || route.name}`;

        card.append(heading, type, details);

    } else {
        const heading = document.createElement("h3");
        heading.textContent = "1 bus change required";

        const first = document.createElement("p");
        first.textContent =
            `Bus 1: BMTC ${routeData.firstRoute.number}\n` +
            `Board: ${getStopName(routeData.startId)}\n` +
            `Change bus at: ${getStopName(routeData.transferId)}`;

        const second = document.createElement("p");
        second.textContent =
            `Bus 2: BMTC ${routeData.secondRoute.number}\n` +
            `Get down: ${getStopName(routeData.endId)}`;

        const type = document.createElement("span");
        type.className = "route-type";
        type.textContent = "Connecting bus";

        card.append(heading, type, first, second);
    }

    return card;
}

// Search buses
function searchBuses() {
    resultsBox.innerHTML = "";

    if (!dataReady) {
        statusBox.textContent = "Please wait. BMTC data is loading.";
        return;
    }

    if (!selectedFrom || !selectedTo) {
        statusBox.textContent =
            "Please select both bus stops from the suggestions.";
        return;
    }

    if (selectedFrom.name === selectedTo.name) {
        statusBox.textContent =
            "Starting point and destination cannot be the same.";
        return;
    }

    statusBox.textContent = "Searching BMTC buses...";

    const directResults = findDirectRoutes(
        selectedFrom.ids,
        selectedTo.ids
    );

    const connectingResults = findConnectingRoutes(
        selectedFrom.ids,
        selectedTo.ids
    );

    if (directResults.length === 0 &&
        connectingResults.length === 0) {
        statusBox.textContent =
            "No matching routes found in the available BMTC dataset.";
        return;
    }

    statusBox.textContent =
        `${directResults.length} direct options and ` +
        `${connectingResults.length} connecting options found.`;

    for (const route of directResults) {
        resultsBox.appendChild(createRouteCard(route));
    }

    for (const route of connectingResults) {
        resultsBox.appendChild(createRouteCard(route));
    }
}

searchBtn.addEventListener("click", searchBuses);

// Start app
loadBMTCData();
