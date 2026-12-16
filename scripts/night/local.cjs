// Loaded only by the disposable Next process. Deny outbound TCP, including SSR fetch.
const net = require("node:net");
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const opts = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = typeof opts === "object" ? opts.host : args[1];
  if (host && !["localhost", "127.0.0.1", "::1"].includes(host))
    throw Error("Non-local connection denied");
  return connect.apply(this, args);
};
