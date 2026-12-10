import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const port = Number(process.argv[2] ?? 4173);
const project = process.argv[3];
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error("Usage: npm start -- [port from 0 to 65535, where 0 selects a free port] [project name]");
  process.exit(2);
}
if (project !== undefined && !/^[a-z0-9][a-z0-9._-]*$/i.test(project)) {
  console.error("The project name must be a single URL path segment starting with a letter or digit.");
  process.exit(2);
}
const mount = project === undefined ? "/" : `/${project}/`;

const types = {
  "index.html": "text/html; charset=utf-8",
  "styles.css": "text/css; charset=utf-8",
  "ui.js": "text/javascript; charset=utf-8",
  "power.js": "text/javascript; charset=utf-8",
  "power-chart.js": "text/javascript; charset=utf-8",
  "design-worker.js": "text/javascript; charset=utf-8",
  "design-csv.js": "text/javascript; charset=utf-8",
  "design-settings.js": "text/javascript; charset=utf-8",
  "design-presets.js": "text/javascript; charset=utf-8",
};

const server = createServer(async (request, response) => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD" }).end();
    return;
  }

  const path = request.url.split("?")[0];
  const file = path.startsWith(mount) ? path.slice(mount.length) || "index.html" : "";
  if (!Object.hasOwn(types, file)) {
    response.writeHead(404).end("File not found.\n");
    return;
  }

  try {
    const body = await readFile(new URL(`../site/${file}`, import.meta.url));
    response.writeHead(200, {
      "Content-Type": types[file],
      "Content-Length": body.length,
      "Cache-Control": "no-store",
    }).end(request.method === "HEAD" ? undefined : body);
  } catch (error) {
    response.writeHead(500).end("Unable to load the site file.\n");
    console.error(error.message);
  }
});

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.error(`Port ${port} is already in use. Run npm start -- 0 to select a free port.`);
  } else {
    console.error(`Unable to start the local server: ${error.message}`);
  }
  process.exitCode = 1;
});
server.listen(port, "127.0.0.1", () => {
  console.log(`CountPower is available at http://127.0.0.1:${server.address().port}${mount}`);
});
