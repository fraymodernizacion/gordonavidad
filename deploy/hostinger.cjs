const express = require("express");
const mysql = require("mysql2/promise");
const { timingSafeEqual } = require("node:crypto");
const path = require("node:path");

const { DATABASE_URL, GORDO_WEB_PASSWORD, PORT = "3000" } = process.env;
if (!DATABASE_URL || !GORDO_WEB_PASSWORD || GORDO_WEB_PASSWORD.length < 16) {
  throw new Error("Configurá DATABASE_URL y GORDO_WEB_PASSWORD (mínimo 16 caracteres).");
}
const pool = mysql.createPool(DATABASE_URL);
const app = express();
app.disable("x-powered-by");
app.get("/favicon.ico", (_req, res) => res.status(204).end());
const expected = Buffer.from("Basic " + Buffer.from("operativo:" + GORDO_WEB_PASSWORD).toString("base64"));
app.use((req, res, next) => {
  res.set({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY" });
  const actual = Buffer.from(req.get("authorization") || "");
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return res.status(401).set("WWW-Authenticate", 'Basic realm="Operativo"').send("Acceso restringido.");
  }
  next();
});
app.use(express.json({ limit: "15mb" }));
const assets = {
  "/": "operativo.html", "/gordo.html": "operativo.html",
  "/operativo.js": "operativo.js", "/operativo.css": "operativo.css", "/gordo-model.js": "gordo-model.js",
  "/cupon-arte.webp": "cupon-arte.webp",
};
for (const [url, file] of Object.entries(assets)) {
  app.get(url, (_req, res) => res.sendFile(path.resolve(__dirname, "../live-dist", file)));
}

app.use("/api", (req, res, next) => {
  const operador = req.body?.operador;
  if (typeof operador !== "string" || operador.length > 120 ||
      !/^\p{L}[\p{L}\p{M} .’'-]* \p{L}[\p{L}\p{M} .’'-]*$/u.test(operador.trim())) {
    return res.status(400).json({ error: "Ingresá tu nombre y apellido." });
  }
  next();
});
app.post("/api/estado", async (_req, res) => {
  const [[estado]] = await pool.execute("SELECT version, datos FROM gordo_operativo WHERE id=1");
  res.json({ version: estado.version, datos: JSON.parse(estado.datos) });
});
app.post("/api/guardar", async (req, res) => {
  const { version, datos } = req.body;
  if (!Number.isSafeInteger(version) || version < 0 || !datos) {
    return res.status(400).json({ error: "La solicitud no es válida." });
  }
  let payload;
  try {
    const { leerRespaldo } = await import("../live-dist/gordo-model.js");
    payload = JSON.stringify(datos);
    leerRespaldo(JSON.stringify({ version: 1, datos }));
  } catch {
    return res.status(400).json({ error: "Los datos no son válidos." });
  }
  const [result] = await pool.execute(
    "UPDATE gordo_operativo SET datos=?, version=version+1 WHERE id=1 AND version=?",
    [payload, version],
  );
  res.status(result.affectedRows ? 200 : 409).json({ ok: Boolean(result.affectedRows) });
});
app.use((error, _req, res, _next) => {
  const status = error.status === 400 || error.status === 413 ? error.status : 503;
  res.status(status).json({ error: "No se pudo procesar la solicitud." });
});

async function iniciar() {
  await pool.execute("CREATE TABLE IF NOT EXISTS gordo_operativo (id TINYINT PRIMARY KEY, version INT UNSIGNED NOT NULL, datos LONGTEXT NOT NULL) CHARACTER SET utf8mb4");
  await pool.execute("INSERT IGNORE INTO gordo_operativo VALUES (1, 0, ?)", [
    JSON.stringify({ dirigentes: [], bonos: {}, movimientos: [] }),
  ]);
  app.listen(Number(PORT), "0.0.0.0");
}
iniciar().catch((error) => {
  console.error("No se pudo iniciar el operativo:", error.code || error.name);
  process.exit(1);
});
