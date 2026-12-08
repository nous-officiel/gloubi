// Webhook de redéploiement de « latest ». Aucune dépendance : Node seul.
// POST /hooks/deploy, corps quelconque, en-tête X-Gloubi-Signature: sha256=<hmac hex du corps>.
// Répond 202 tout de suite ; les déploiements sont exécutés un par un, et des
// appels rapprochés n'en déclenchent qu'un de plus (pas de file qui s'allonge).
import { createHmac, timingSafeEqual } from "node:crypto";
import { spawn } from "node:child_process";
import { createServer } from "node:http";

const SECRET = process.env.DEPLOY_WEBHOOK_SECRET ?? "";
const PORT = Number(process.env.HOOK_PORT ?? 9000);
const COMMAND =
  process.env.DEPLOY_COMMAND ??
  "docker compose pull latest && docker compose up -d --no-deps latest && docker image prune -f";
const MAX_BODY = 64 * 1024;

if (SECRET.length < 16) {
  console.error("[hook] DEPLOY_WEBHOOK_SECRET manquant ou trop court (16 caractères minimum)");
  process.exit(1);
}

export function sign(body, secret = SECRET) {
  return "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
}

function valid(body, header) {
  if (typeof header !== "string") return false;
  const expected = Buffer.from(sign(body));
  const got = Buffer.from(header);
  return got.length === expected.length && timingSafeEqual(got, expected);
}

let running = false;
let pending = false;

function deploy(reason) {
  if (running) {
    pending = true;
    return;
  }
  running = true;
  const started = Date.now();
  console.log(`[hook] déploiement (${reason}) : ${COMMAND}`);
  const child = spawn("sh", ["-c", COMMAND], { stdio: "inherit" });
  child.on("exit", (code) => {
    console.log(`[hook] terminé, code ${code}, ${((Date.now() - started) / 1000).toFixed(1)} s`);
    running = false;
    if (pending) {
      pending = false;
      deploy("appel reçu pendant le déploiement précédent");
    }
  });
}

createServer((req, res) => {
  if (req.method === "GET" && req.url === "/hooks/health") {
    res.writeHead(200).end(running ? "deploying" : "idle");
    return;
  }
  if (req.method !== "POST" || req.url !== "/hooks/deploy") {
    res.writeHead(404).end();
    return;
  }
  const chunks = [];
  let size = 0;
  req.on("data", (c) => {
    size += c.length;
    if (size > MAX_BODY) req.destroy();
    else chunks.push(c);
  });
  req.on("end", () => {
    const body = Buffer.concat(chunks);
    if (!valid(body, req.headers["x-gloubi-signature"])) {
      console.warn("[hook] signature invalide, ignoré");
      res.writeHead(401).end("bad signature");
      return;
    }
    let info = "";
    try {
      info = String(JSON.parse(body.toString()).sha ?? "").slice(0, 12);
    } catch {}
    res.writeHead(202).end("ok");
    deploy(info || "sans sha");
  });
}).listen(PORT, () => console.log(`[hook] écoute sur :${PORT}`));
