// Throwaway local HTTP listener for the CSP probe. Logs EVERY request (one JSON line each). Usage:
// node cspListener.mjs <portFile> <logFile>   (binds 127.0.0.1 on a free port and writes the port to <portFile>)
import { createServer } from "node:http";
import { appendFileSync, writeFileSync } from "node:fs";
const [portFile, logFile] = process.argv.slice(2);
writeFileSync(logFile, "");
const server = createServer((req, res) => {
  appendFileSync(logFile, JSON.stringify({ t: Date.now(), method: req.method, url: req.url }) + "\n");
  res.writeHead(200, { "Access-Control-Allow-Origin": "*", "Content-Type": "image/gif" });
  res.end(Buffer.from("R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==", "base64"));
});
server.listen(0, "127.0.0.1", () => writeFileSync(portFile, String(server.address().port)));