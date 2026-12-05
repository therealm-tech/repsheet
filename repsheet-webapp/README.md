# repsheet-webapp

The RepSheet web client: a mobile-first React app to log gym workouts block by block (single exercises, supersets and circuits), replay coach templates and follow each exercise's progression. It talks to the RepSheet API under `/api/v1`, and installs on a phone's home screen as a Progressive Web App.

See the [root README](../README.md) for what RepSheet is and how to run the whole stack.

## Getting started

### Prerequisites

- Node.js at the version pinned in the root [mise.toml](../mise.toml), with npm
- The RepSheet API listening on `http://localhost:3100`, since the dev server proxies `/api` to it;
  [CONTRIBUTING.md](../CONTRIBUTING.md#development-setup) runs one from the sources

### Installation

```sh
npm ci
```

### Configuration

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `VITE_LOG_LEVEL` | no | `debug` in dev, `warn` in builds | Browser console verbosity: `debug`, `info`, `warn`, `error` or `silent` |

### Usage

```sh
npm run dev
```

Then open the URL Vite prints (`http://localhost:5173` by default).

```sh
npm run build
```

builds the static site into `dist/`, with the web app manifest, the service worker and the PNG icons, which are rendered from [public/logo.svg](public/logo.svg) on every build.

The dev server registers no service worker. To try the installable app, serve the build (`http://localhost:4173`, with the same `/api` proxy):

```sh
npm run preview
```
