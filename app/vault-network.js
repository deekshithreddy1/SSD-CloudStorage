'use strict';
const os = require('node:os');
const adapters = Object.entries(os.networkInterfaces()).sort(([a], [b]) =>
  Number(/wi-fi|wireless/i.test(b)) - Number(/wi-fi|wireless/i.test(a)));
const ipv4 = adapters.flatMap(([,addresses]) => addresses).find(a => a.family === 'IPv4' && !a.internal)?.address;
module.exports = ipv4;
if (require.main === module && ipv4) process.stdout.write(ipv4);
