'use strict';
const {isIPv4} = require('net');

// Accept only literal private LAN addresses, never a URL or DNS name.
module.exports = function validAddress(host) {
  if (typeof host !== 'string' || !isIPv4(host)) return false;
  const [a,b] = host.split('.').map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
};
