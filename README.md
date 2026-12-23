# Network for Cockpit

A [Cockpit](https://cockpit-project.org/) page for a server's network: what it is connected to and how much it uses, a read-only view of the firewall, port forwarding, proxies that publish services by name or port, and [Tailscale](https://tailscale.com/). It uses the same layout as the other plugins in the collection (Updates, Security, Scheduled Tasks, Webhooks, Storage Console, Cloud Sync and Media Manager), and appears under **System** in Cockpit's menu as **Network**. It replaces the retired Tailscale plugin (`cockpit-tailscale`), and took over the standard web ports redirect from Updates (then called Settings). The firewall, which it managed from 1.0 to 1.7, is managed in [Security](https://github.com/rzv1dk/cockpit-security) from Network 1.8.0.

## Shared with the other plugins

- **Version and one-click update in the title bar.** Next to the version number, the title bar shows whether it is the newest on GitHub (the latest release, or the main branch when that is newer). When it isn't, **Update to vX.Y.Z** installs it, with the progress in a dialog, then **Reload to finish update**. The check is kept for an hour. One-click updates need [Updates](https://github.com/rzv1dk/cockpit-updates), which installs the collection's installer.
- **Keep logs.** Every change is recorded, with who made it, in `/var/log/cockpit-network`. On the Logs page, choose how long records are kept (7 days to a year, or forever; 90 days unless changed): older ones are deleted automatically. **Clear logs** deletes them all now and keeps one record saying who cleared them.

## Pages

### Overview

The host name, default gateway, name servers, IP forwarding and, after **Run checks**, the public address. **Interfaces** lists each network interface with its addresses, state, speed, live traffic in and out (measured every 2 seconds while Network is open), a graph with its peak over the last 1, 2, 5, 10 or 30 minutes (chosen in the column's dropdown and remembered; history builds up while Network is open on any page), and the totals since start. Loopback and link-local addresses are hidden unless asked for. **Connectivity checks** pings the gateway and 1.1.1.1, looks up a name, and makes an HTTPS request to one.one.one.one (Cloudflare), which also gives the server's public address; nothing is sent until you run them. Interfaces themselves are configured in Cockpit's own Networking page. **Version** (at the bottom) shows the installed version and the newest on GitHub (the latest release, or the main branch if it is newer; checked once an hour, or on **Check again**). When a newer one is there, **Update now** installs it with the Updates plugin's installer and shows its output; then **Reload Cockpit** loads it. Updating needs [Updates](https://github.com/rzv1dk/cockpit-updates) installed.

### Logs

Every change made in Network (firewall rules, forwarding, proxies, Tailscale), with who made it and a **Details** record; its services starting and failing (Caddy, the TCP/UDP proxies, port forwarding, tailscaled, vnStat); and connections the firewall blocked. Filter by type and time and search. Changes from every plugin, sign-ins and the whole journal are together in Updates > Logs.

### Settings

**Alerts** links to Updates' Notifications, with the other plugins' alerts. **About** shows the versions and where Network keeps its settings, state and change records.

### Usage

**Usage history** shows data received (in) and sent (out) per interface as side-by-side columns on one byte axis, for the last 6 hours (5-minute steps), 24 hours, 30 days or 12 months, from [vnStat](https://humdi.net/vnstat/) (offered for install from Ubuntu's packages if missing; it keeps counting across restarts). Above the chart: the totals in and out, the average per period and the busiest period. Hover or tab to a period for its exact figures; **Show table** lists every value. The period still being counted is drawn lighter. **Connections** lists the programs talking to other machines right now, with whom and on which ports.

### Firewall

**Firewall** shows ufw (Ubuntu's Uncomplicated Firewall) read only: whether it is on, the inbound and outbound security rules with their match counts, ufw's default rules, ufw rules made elsewhere, the programs accepting connections and whether the firewall lets them in, and recently blocked connections. Nothing on it changes the firewall: **Manage in Security** opens [Security](https://github.com/rzv1dk/cockpit-security) > Firewall, where rules are added, edited, deleted, imported and exported and the firewall is turned on or off (**Install Security** opens Updates > Plugins when it isn't installed).

- **Moved to Security.** Network 1.0 to 1.7 managed the firewall. Security 0.3.0 copies Network's rules and settings (`/etc/cockpit-network/firewall.json` and `firewall-options.json`) the first time it runs and renames Network's copies to `*.moved-to-security`; ufw's own rules are not touched, so nothing changes on the server. Network reads Security's copy, or its own until Security is installed.
- A firewall change made with Network 1.7 that is still waiting to be kept when Network is updated can be kept or undone here, and is undone after 60 seconds as before.
- Port forwarding still adds its own routed ufw rules (labelled `cockpit-network:NAME`); Security leaves those to Network.

### Port forwarding

Rules that send traffic arriving on a port somewhere else:

- **Redirect** to another port on this server, such as 80 and 443 to Cockpit's 9090, so Cockpit works without `:9090`. A redirect also covers connections the server makes to itself.
- **Forward** to another machine, such as port 2222 to a NAS's SSH. Forwarding turns on IP forwarding (`/etc/sysctl.d/60-cockpit-network-forwarding.conf`), masquerades the traffic so replies come back this way, and adds a routed ufw rule so the firewall lets it through, for the rule's interface and allowed sources only. Inbound security rules don't apply to forwarded traffic, so use the allowed sources to limit who can reach the other machine. A Redirect is checked by the inbound security rules for the port it redirects to.

Each rule has TCP, UDP or both, an optional interface, and optional allowed sources (addresses or ranges). Rules can be edited, enabled, disabled and deleted. The page warns when a program already listens on the incoming port, and refuses Cockpit's own port and two rules for the same port. The rules are one nftables table (`inet cockpit_network`) loaded at start-up by `cockpit-network-forwarding.service`; they are kept in `/etc/cockpit-network/forwarding.json`. Settings' standard web ports redirect becomes two Redirect rules, Web-HTTP-to-Cockpit and Web-HTTPS-to-Cockpit, the first time Network is installed or opened.

### Reverse proxy

- **Web reverse proxy (Caddy)**: put services behind a name and path, such as media.example.com or media.example.com/qb, with HTTPS from Let's Encrypt (automatic), Caddy's own certificate authority (internal) or none, and optionally accept a self-signed certificate from the service behind it. [Caddy](https://caddyserver.com/) is offered for install from Ubuntu's packages. The proxies are written to `/etc/caddy/cockpit-network.caddy`, imported from the Caddyfile; a configuration Caddy refuses is rolled back. The page warns when port forwarding takes the traffic Caddy needs.
- **Tailscale Serve and Funnel**: share a local service on your tailnet with HTTPS on the server's Tailscale name, or on the internet with Funnel (ports 443, 8443 and 10000), or share a TCP port on your tailnet.
- **TCP and UDP proxies**: relay a port to another address and port with socat, each its own service (`cockpit-network-proxy-NAME.service`, running as a temporary unprivileged user), optionally listening on one address only.

### Tailscale

- **Cloudflare Tunnel** publishes services through Cloudflare with no ports opened on your router. **Install cloudflared** adds Cloudflare's own package source (pkg.cloudflare.com) with its signing key for that source only, and installs the package. The **Tunnel token** box on the page takes the install command or token Cloudflare's dashboard shows for a tunnel, and is there before cloudflared is installed too (**Install cloudflared and set up** then does both): the token is kept in a file only root can read (`/etc/cockpit-network/cloudflared.env`), never in a command line, a unit file, a log or the change record, and the tunnel runs from Network's own service (`cockpit-network-cloudflared.service`) as an account with no rights. The page shows whether the tunnel is connected and with how many connections, the tunnel ID, and the public hostnames Cloudflare last sent it (they are added in Cloudflare's dashboard), with **Turn off**, **Turn on**, **Update cloudflared**, **Replace token** and **Remove**. **Update cloudflared** reads Cloudflare's package source again, installs a newer cloudflared if there is one and restarts a running tunnel onto it; when the server already knows of a newer version the button and the tile name it. A tunnel already set up with cloudflared's own installer is shown and turned on and off as it is.
- **Tailscale → Connection** shows the connection (Connected, Disconnected, Needs login or Waiting for approval), this server's name, Tailscale addresses and MagicDNS name, how many devices are online, the exit node in use, and Tailscale's own health warnings. When the server is disconnected or not logged in, it offers **Connect** or **Log in**.
- **Tailscale → Devices** opens as a map of the devices that are online: this server on the left, and each device under the path it is reached by (**Direct**, or the relay it comes through), with tiles above for how many are online, direct, relayed and unreachable. A dot on each device shows whether this server can reach it, and choosing a device shows its addresses, connection, traffic and access under the map. Only this server's own links are drawn, since Tailscale doesn't tell a device how the others connect. **Table** shows the same devices as a table, and the choice is remembered. **All devices** and **Offline** are in the list beside the search. **Can reach this server** shows what each device may reach here (everything, the ports listed, ping only or nothing), read from the access rules your tailnet gave this server. **This server can reach** is found by **Test** or **Test access**, which uses Tailscale's own pings: the other devices hold those rules, so only a test can tell, and a device that doesn't answer pings shows No. It lists every device this server can see on your tailnet: addresses (with copy buttons), operating system, online or last seen, whether the connection is direct or relayed and how much data has passed. A device that offers itself as an exit node can be chosen with **Use as exit node**.
- **Tailscale → Options**:
  - **Connection**: Connect, Disconnect, Log in (opens Tailscale's login page in a new tab and updates when you've approved the server) and Log out.
  - **Options**: use routes from other devices, use Tailscale DNS, Tailscale SSH, offer this server as an exit node, and block incoming connections (shields up).
  - **Exit node**: choose a device to send this server's internet traffic through, and whether to keep reaching the local network meanwhile.
  - **Name and shared networks**: the name other devices see, and the local networks (subnet routes) to share. Your tailnet's admin console may need to approve exit nodes and routes.

- **Auth key** (on Tailscale → Options): log in, or log in again before the login expires or to move to another tailnet, with an auth key from the admin console (Settings → Keys), optionally with a device name. It shows when this server's login expires and warns two weeks before. The key is passed to `tailscale login` through a root-only temporary file that is deleted straight away; it never appears on a command line, in a log or in the change record. **About** shows the versions, this device, the tailnet and the login expiry.

Reading status needs no administrative access; connecting, logging in or out and changing options do. If you reach Cockpit over a Tailscale address, disconnecting or logging out ends that session.

## How it works

Network opens only with Cockpit's administrative access: in limited access it shows a lock screen and reads nothing. It is installed into your own account, so other accounts don't see it. Changes run a small root helper, `/usr/local/sbin/cockpit-network-runner`, through Cockpit's administrative access: it takes requests as JSON, checks every value (names, ports, addresses, paths) before using it, never runs a shell, and records each change in `/var/log/cockpit-network`, which Settings shows in its **Logs**. Tailscale is driven with the `tailscale` command directly (`status --json`, `debug prefs`, `up`, `down`, `login`, `logout`, `set`, `serve` and `funnel`). Tailscale itself isn't installed or updated here: install it with [Tailscale's instructions for Linux](https://tailscale.com/download/linux).

## Install

The easiest way is **Updates → Plugins → Install** if you use [Settings](https://github.com/rzv1dk/cockpit-updates), which also updates and removes it. From the command line, for the account you sign in to Cockpit with:

```sh
curl -fsSL https://github.com/rzv1dk/cockpit-network/releases/latest/download/install.sh | sh
```

It uses the installer shared by all the plugins, asks for `sudo`, installs the page into your account's Cockpit folder (`~/.local/share/cockpit/cockpit-network`) and the helper into `/usr/local/sbin`, replaces the old Tailscale page, and moves Settings' firewall rules and web ports redirect over. Add `-s -- --remove` after `sh` to remove it again: the firewall, port forwarding, proxies and Tailscale keep running as they are.

## Tests

`node tests/tailscale.test.js` checks how Tailscale's output is read and that only checked values reach the `tailscale` command, including Serve and Funnel. `python3 tests/runner.test.py` checks the helper's validation and the configuration it writes (nftables rules, the Caddyfile, socat services and routed ufw rules), how the firewall is read (Security's rules first) and that changes to it are refused, without changing anything. `python3 tests/ui/ui.test.py` opens every page in headless Chrome against sample data and checks what each button sends, and that the Firewall page has no buttons that change the firewall (needs `pip install playwright` and Google Chrome; `UI_SHOTS=folder` saves screenshots). The release workflow runs all three.

## Releases

Merging a change to `main` that raises `VERSION` publishes that version: once the tests pass, the workflow creates the `vX.Y.Z` tag and the release by itself. A push to `main` whose version already has a tag publishes nothing. Pushing a `vX.Y.Z` tag by hand still works.

Pushing a tag such as `v1.0.0` runs `.github/workflows/release.yml`: it checks syntax and that `VERSION`, `ts.js`, the helper and the tag agree, runs the tests, and publishes `cockpit-network-vX.Y.Z.tar.gz`, `install.sh` and `SHA256SUMS`, signed with a GitHub artifact attestation (`gh attestation verify FILE --repo rzv1dk/cockpit-network`).

## License

Apache License 2.0. Tailscale is a trademark of Tailscale Inc.; this project is not affiliated with Tailscale. Caddy, vnStat and socat are their authors' projects, installed from Ubuntu's packages.
