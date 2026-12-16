// Loaded only by disposable local servers and synthetic browser checks.
const net = require("node:net");
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const opts = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = typeof opts === "object" ? opts.host : args[1];
  if (host && !["localhost", "127.0.0.1", "::1"].includes(host))
    throw Error("Non-local connection denied");
  return connect.apply(this, args);
};
const fetchLocal = globalThis.fetch;
globalThis.fetch = async function (request, ...args) {
  const url = new URL(
    typeof request === "string" ? request : request.url || request.href,
  );
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    throw Error("Non-local fetch denied");
  return fetchLocal(request, ...args);
};
