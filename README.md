# Tailscale for Cockpit

A [Cockpit](https://cockpit-project.org/) page for [Tailscale](https://tailscale.com/) on a Linux server: see whether the server is connected, which devices are on your tailnet, and change how the server uses Tailscale, without the command line. It uses the same layout as Storage Console, Cloud Sync, System and Media Manager, and appears under **Tools** in Cockpit's menu.

## Pages

- **Overview** shows the connection (Connected, Disconnected, Needs login or Waiting for approval), this server's name, Tailscale addresses and MagicDNS name, how many devices are online, the exit node in use, and Tailscale's own health warnings. When the server is disconnected or not logged in, it offers **Connect** or **Log in**.
- **Devices** lists every device this server can see on your tailnet: addresses (with copy buttons), operating system, online or last seen, whether the connection is direct or relayed and how much data has passed. A device that offers itself as an exit node can be chosen with **Use as exit node**.
- **Settings**:
  - **Connection**: Connect, Disconnect, Log in (opens Tailscale's login page in a new tab and updates when you've approved the server) and Log out.
  - **Options**: use routes from other devices, use Tailscale DNS, Tailscale SSH, offer this server as an exit node, and block incoming connections (shields up).
  - **Exit node**: choose a device to send this server's internet traffic through, and whether to keep reaching the local network meanwhile.
  - **Name and shared networks**: the name other devices see, and the local networks (subnet routes) to share. Your tailnet's admin console may need to approve exit nodes and routes.

Reading status needs no administrative access; connecting, logging in or out and changing options do. If you reach Cockpit over a Tailscale address, disconnecting or logging out ends that session.

## How it works

The page runs the `tailscale` command, never through a shell: `tailscale status --json` and `tailscale debug prefs` to read, and `tailscale up`, `down`, `login`, `logout` and `set` to change things. Every value it passes on (exit node, routes, device name) is checked first. Tailscale itself isn't installed or updated by this page: install it with [Tailscale's instructions for Linux](https://tailscale.com/download/linux), and it's updated with the server's packages.

## Install

The easiest way is **Settings → Plugins → Install** if you use [Settings](https://github.com/rzv1dk/cockpit-settings), which also updates and removes it. From the command line, for the account you sign in to Cockpit with:

```sh
curl -fsSL https://github.com/rzv1dk/cockpit-tailscale/releases/latest/download/install.sh | sh
```

It uses the installer shared by all five plugins, asks for `sudo`, and installs the page into your account's Cockpit folder (`~/.local/share/cockpit/tailscale`). Add `-s -- --remove` after `sh` to remove it again.

## Tests

`node tests/tailscale.test.js` checks how Tailscale's output is read and that only checked values reach the `tailscale` command. `python3 tests/ui/ui.test.py` opens every page in headless Chrome against sample output and checks the commands each button runs (needs `pip install playwright` and Google Chrome). The release workflow runs both.

## Releases

Pushing a tag such as `v0.1.0` runs `.github/workflows/release.yml`: it checks syntax and that `VERSION`, `ts.js` and the tag agree, runs the tests, and publishes `cockpit-tailscale-vX.Y.Z.tar.gz`, `install.sh` and `SHA256SUMS`, signed with a GitHub artifact attestation (`gh attestation verify FILE --repo rzv1dk/cockpit-tailscale`).

## License

Apache License 2.0. Tailscale is a trademark of Tailscale Inc.; this project is not affiliated with Tailscale.
