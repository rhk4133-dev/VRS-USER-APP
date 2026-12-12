# VRS-ROUTE-GUIDER-V2

Passenger-only Bengaluru BMTC route finder.

## Included
- Minimal responsive passenger search UI.
- Stop autocomplete, with duplicate stop names grouped for selection.
- Direct bus route search.
- One-transfer route search.
- BMTC dataset supplied as `bmtc-data.json.gz`.

## Run on GitHub Pages
1. Upload every file in this folder to the root of the `VRS-ROUTE-GUIDER-V2` repository.
2. Commit the files to the `main` branch.
3. Open repository **Settings → Pages**.
4. Select **Deploy from a branch**, branch `main`, folder `/(root)`, then Save.
5. Open the published GitHub Pages URL.

## Dataset format
The app reads the uploaded compact BMTC dataset:
- `stops`: arrays `[stop_id, stop_name, latitude, longitude]`
- `routes`: arrays `[route_id, route_number, route_name, description, variants]`
- each route variant uses `s` (ordered stop IDs), `h` (headsign), `d` (direction), and `a` (scheduled times).

The app expands each route variant for route search and groups duplicate stop names while preserving their stop IDs.

## Important limitations
- Route search depends on the accuracy and coverage of the supplied dataset.
- The current search supports direct routes and one-transfer journeys.
- Scheduled times in this dataset are not live bus GPS positions.
- This version does not yet display actual vehicle positions or calculate real-time arrival estimates.
- Live tracking requires a reliable, authorized BMTC vehicle-position feed or approved GPS device integration.
- Do not put private API keys or credentials in this public repository.
