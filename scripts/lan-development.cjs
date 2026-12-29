'use strict';

const { execFileSync } = require('node:child_process');
const { X509Certificate, createPrivateKey } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { networkInterfaces } = require('node:os');
const { join } = require('node:path');
const { BlockList, isIPv4 } = require('node:net');

const virtual = /virtual|hyper-v|vEthernet|docker|wsl|vmware|vbox|vpn|wireguard|tailscale|zerotier|tunnel|tap[- ]|wintun|loopback|bluetooth|wi-fi direct|host-only|pseudo|bridge|teredo|anyconnect|globalprotect|fortinet|zscaler|hamachi/i;

function privateIPv4(address) {
  return isIPv4(address) && /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(address);
}

function activeAdapters() {
  // Windows exposes the link state and adapter type independently of the IP lease.
  const command = `
    $ErrorActionPreference = 'Stop'
    [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
    $interfaces = [Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()
    $interfaces | Where-Object {
      $_.OperationalStatus -eq 'Up' -and $_.NetworkInterfaceType -in 'Wireless80211','Ethernet','GigabitEthernet','FastEthernetT'
    } | ForEach-Object {
      @{ name = $_.Name; description = $_.Description; wifi = $_.NetworkInterfaceType -eq 'Wireless80211'; up = $true }
    } | ConvertTo-Json -Compress`;
  const output = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command],
    { encoding: 'utf8', windowsHide: true, timeout: 10000, stdio: ['ignore', 'pipe', 'ignore'] });
  return output.trim() ? [JSON.parse(output)].flat() : [];
}

function selectLan(interfaces, adapters, preferred) {
  const candidates = [];
  for (const { name, description, wifi, up } of adapters) {
    if (!up || virtual.test(name + ' ' + description)) continue;
    for (const item of interfaces[name] || []) {
      if (item.family === 'IPv4' && !item.internal && privateIPv4(item.address)) {
        candidates.push({ name, address: item.address, wifi, cidr: item.cidr });
      }
    }
  }
  const selected = preferred ? candidates.filter(item => item.name === preferred)
    : candidates.some(item => item.wifi) ? candidates.filter(item => item.wifi) : candidates;
  if (!selected.length) throw new Error('No eligible private LAN address. Check Wi-Fi and FITPOD_LAN_INTERFACE.');
  if (selected.length > 1) {
    const names = [...new Set(selected.map(item => item.name))];
    if (names.length === 1) throw new Error('The selected adapter has multiple private IPv4 addresses. Use an adapter with one lease.');
    throw new Error(`Choose FITPOD_LAN_INTERFACE in both terminals from: ${names.join(', ')}`);
  }
  return selected[0];
}

function localSubnet(adapter) {
  const prefix = Number(adapter.cidr?.split('/')[1]);
  if (!privateIPv4(adapter.address) || !Number.isInteger(prefix) || prefix < 8 || prefix > 32) {
    throw new Error('The selected LAN adapter must have a private IPv4 subnet.');
  }
  const subnet = new BlockList();
  subnet.addSubnet(adapter.address, prefix);
  return address => privateIPv4(address) && subnet.check(address);
}

function lanEndpoints(adapter, simple) {
  if (!privateIPv4(adapter.address)) throw new Error('A private LAN address is required.');
  const scheme = simple ? 'http' : 'https';
  return {
    ...adapter, simple,
    metro: `${scheme}://${adapter.address}:8098`, api: `${scheme}://${adapter.address}:5105/api`,
  };
}

function discoverLan(env = process.env, simple = false) {
  if (process.platform !== 'win32') {
    throw new Error('The existing LAN adapter discovery requires Windows.');
  }
  if (env.NODE_ENV === 'production' || env.NODE_TLS_REJECT_UNAUTHORIZED === '0') {
    throw new Error('LAN requires development mode and verified TLS.');
  }
  const adapter = lanEndpoints(selectLan(networkInterfaces(), activeAdapters(), env.FITPOD_LAN_INTERFACE), simple);
  if (simple) return adapter;
  const directory = env.FITPOD_LAN_TLS_DIR || (env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'FitPod', 'lan-https'));
  if (!directory) throw new Error('Set FITPOD_LAN_TLS_DIR to the secure LAN certificate directory.');
  return {
    ...adapter, directory,
    ca: join(directory, 'ca.pem'), cert: join(directory, 'server.pem'), key: join(directory, 'server-key.pem'),
  };
}

function readLanTls(lan) {
  const ca = readFileSync(lan.ca);
  const cert = readFileSync(lan.cert);
  const key = readFileSync(lan.key);
  const root = new X509Certificate(ca);
  const leaf = new X509Certificate(cert);
  const valid = item => Date.parse(item.validFrom) <= Date.now() && Date.parse(item.validTo) > Date.now();
  if (!privateIPv4(lan.address) || !root.ca || !valid(root) || !valid(leaf) || leaf.ca ||
      !/^CN=FitPod LAN Development CA [a-f0-9]{32}$/.test(root.subject) ||
      !leaf.checkIP(lan.address) || !leaf.checkIssued(root) || !leaf.verify(root.publicKey) ||
      !leaf.checkPrivateKey(createPrivateKey(key))) {
    throw new Error('Invalid LAN TLS certificate. Check the approved CA and restart the backend.');
  }
  return { ca, cert, key, minVersion: 'TLSv1.2' };
}

module.exports = { privateIPv4, selectLan, discoverLan, lanEndpoints, localSubnet, readLanTls };
