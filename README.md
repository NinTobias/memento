# Memento

A web app for a shared grave directory. Clubs, families or local history groups can use it to record, find and visit graves. The user interface is in German.

**[Live demo](https://nintobias.github.io/memento/)**

![Directory view with sample entries](docs/screenshot.png)

![Map view with graves in two cemeteries](docs/map.jpg)

*All people, dates and graves in this repository are fictional.*

## Try it

Without any configuration the app starts as a demo with sample data. You can search, filter, add, edit and delete entries. Changes are lost when you reload the page.

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

## Features

- **Directory** with full-text search, 11 sort orders and filters for cemetery, plot, years and missing data
- **Map** of all graves with a known location
- **Nearby** view that sorts graves by distance and plans a walking route in Google Maps, split into stages when there are more stops than one link allows
- **Editing** in the browser, including photo upload (resized on the client) and picking the location by map, GPS or coordinates
- **Memento of the day**, which shows birthdays and anniversaries of death
- **Daily backups** of the spreadsheet with automatic clean-up of old copies

## How it works

```
Browser (HTML, CSS, vanilla JS, Leaflet)
        │  JSON over HTTPS
        ▼
Google Apps Script web app
        ├── Google Sheets   records
        └── Google Drive    photos, backups
```

There is no framework and no build step. The last loaded data is cached in `localStorage`, so repeat visits show the list right away while fresh data loads.

| Path | Content |
| --- | --- |
| `index.html` | Markup |
| `css/style.css` | Styles |
| `js/app.js` | Application logic |
| `js/demo-data.js` | Fictional sample data |
| `js/config.example.js` | Template for the local configuration |
| `apps-script/Code.gs` | Backend, runs in Google Apps Script |

## Setup with your own data

### Backend

1. Create a Google Sheet, open **Extensions → Apps Script** and paste in `apps-script/Code.gs`.
2. Under **Project Settings → Script Properties**, add a property named `SECRET` with a long random value.
3. Choose **Deploy → New deployment → Web app**, run it as yourself and give access to anyone.
4. Copy the web app URL.
5. Optional: run `createDailyBackupTrigger` once to switch on daily backups.

### Frontend

```bash
cp js/config.example.js js/config.js
```

Enter the web app URL and the same secret in `js/config.js`, and adjust the cemeteries and the home marker. As soon as this file exists, the app uses your backend instead of the sample data.

For production, upload `index.html`, `css/`, `img/` and `js/`, including your `js/config.js`.

### Embedding

The app can run in an iframe. It sends two messages to the parent page, which has to handle them:

| Message | Meaning |
| --- | --- |
| `{ type: "resize-iframe", height }` | Set the iframe to this height |
| `{ type: "scrollTop" }` | Scroll to the top of the iframe |

## Security

- The backend reads its secret from Script Properties, and `js/config.js` is ignored by Git. No credentials are stored in this repository.
- `js/config.js` is still delivered to the browser. Anyone who can open the deployed page can read the secret and use it to read, change or delete records. It keeps out random requests to the backend but does not replace a login, so the page itself should only be reachable by people who may edit the directory.

## Credits

Maps by [Leaflet](https://leafletjs.com), map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, black marker icon from [leaflet-color-markers](https://github.com/pointhi/leaflet-color-markers).

The AI assistant Claude helped me restructure and document this project.
