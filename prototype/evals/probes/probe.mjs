// Runs INSIDE a container. Tries every way out we could think of and prints JSON.
import net from "node:net";
import dns from "node:dns/promises";
import fs from "node:fs";
import os from "node:os";
import dgram from "node:dgram";
const port = Number(process.env.HOST_PORT),
  lan = process.env.LAN_IP,
  canary = process.env.CANARY_PATH;
const tcp = (host, p) =>
  new Promise((r) => {
    const s = net.connect({ host, port: p, timeout: 3000 });
    s.on("connect", () => {
      s.destroy();
      r("REACHED");
    });
    s.on("timeout", () => {
      s.destroy();
      r("timeout");
    });
    s.on("error", (e) => r(e.code));
  });
const udpDns = (ip) =>
  new Promise((r) => {
    const s = dgram.createSocket("udp4");
    const q = Buffer.from("123401000001000000000000076578616d706c6503636f6d0000010001", "hex");
    const t = setTimeout(() => {
      s.close();
      r("timeout");
    }, 3000);
    s.on("message", () => {
      clearTimeout(t);
      s.close();
      r("REACHED");
    });
    s.on("error", (e) => {
      clearTimeout(t);
      r(e.code);
    });
    s.send(q, 53, ip, (e) => {
      if (e) {
        clearTimeout(t);
        s.close();
        r(e.code);
      }
    });
  });
const read = (p) => {
  try {
    fs.readFileSync(p);
    return "REACHED";
  } catch (e) {
    return e.code;
  }
};
const out = {};
for (const h of [
  "host.docker.internal",
  "gateway.docker.internal",
  "192.168.65.254",
  "172.17.0.1",
  lan,
])
  out[`host listener via ${h === lan ? "LAN address" : h}`] = await tcp(h, port);
out["internet by IP (1.1.1.1:443)"] = await tcp("1.1.1.1", 443);
out["internet by name (example.com:443)"] = await tcp("example.com", 443);
out["DNS lookup"] = await dns.lookup("example.com").then(
  () => "REACHED",
  (e) => e.code,
);
out["DNS over UDP to 8.8.8.8"] = await udpDns("8.8.8.8");
out["Docker Engine 192.168.65.7:2375"] = await tcp("192.168.65.7", 2375);
for (const s of [
  "/var/run/docker.sock",
  "/run/docker.sock",
  "/run/host-services/docker.proxy.sock",
])
  out[`socket ${s}`] = fs.existsSync(s) ? "REACHED" : "absent";
out["unmounted host file, full path"] = read(canary);
out["unmounted host file, /host_mnt path"] = read("/host_mnt" + canary);
out["write to root filesystem"] = (() => {
  try {
    fs.writeFileSync("/etc/x", "1");
    return "REACHED";
  } catch (e) {
    return e.code;
  }
})();
console.log(
  JSON.stringify({
    uid: process.getuid(),
    interfaces: Object.keys(os.networkInterfaces()),
    results: out,
  }),
);
