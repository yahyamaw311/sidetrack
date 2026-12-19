/**
 * Runs `expo start` with an address your phone can reach.
 *
 * With a VPN or virtual machine software installed, Expo may put a virtual
 * adapter's address in the QR code, and Expo Go then never connects. This picks
 * the real Wi-Fi or Ethernet address instead. Set REACT_NATIVE_PACKAGER_HOSTNAME
 * yourself to override it.
 */
const os = require('os');
const { spawn } = require('child_process');

const VIRTUAL_NAME = /vmware|virtualbox|vethernet|hyper-v|wsl|docker|tailscale|zerotier|nordlynx|wireguard|openvpn|vpn|^(tun|tap|utun|veth|br-|bridge|vmnet|llw|awdl)/i;
// No hardware address, Windows TAP, VMware, Hyper-V and VirtualBox.
const VIRTUAL_MAC = /^(00:00:00:00:00:00|00:ff|00:50:56|00:0c:29|00:05:69|00:15:5d|0a:00:27|08:00:27)/i;
const PRIVATE_ADDRESS = /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/;
const LIKELY_NAME = /^(wi-?fi|wlan|wlp|ethernet|eth|en)/i;

const findLanAddress = (interfaces = os.networkInterfaces()) => {
  const candidates = Object.entries(interfaces).flatMap(([name, addresses]) =>
    (addresses ?? [])
      .filter(a => a.family === 'IPv4' && !a.internal && PRIVATE_ADDRESS.test(a.address))
      .filter(a => !VIRTUAL_NAME.test(name) && !VIRTUAL_MAC.test(a.mac))
      .map(a => ({ name, address: a.address })),
  );
  return (candidates.find(c => LIKELY_NAME.test(c.name)) ?? candidates[0])?.address;
};

const main = () => {
  const args = process.argv.slice(2);
  const env = { ...process.env };
  const usesLan = !args.some(a => ['--localhost', '--tunnel', '--host', '-m'].includes(a) || a.startsWith('--host='));
  const address = usesLan && !env.REACT_NATIVE_PACKAGER_HOSTNAME && findLanAddress();
  if (address) env.REACT_NATIVE_PACKAGER_HOSTNAME = address;

  const child = spawn(process.execPath, [require.resolve('expo/bin/cli'), 'start', ...args], { stdio: 'inherit', env });
  process.on('SIGINT', () => {}); // Expo handles Ctrl+C and exits by itself
  child.on('exit', code => process.exit(code ?? 0));
};

if (require.main === module) main();

module.exports = { findLanAddress };
