# Network for Cockpit

A [Cockpit](https://cockpit-project.org/) page for a server's network: what it is connected to and how much it uses, the firewall, port forwarding, proxies that publish services by name or port, and [Tailscale](https://tailscale.com/). It uses the same layout as the other plugins in the collection (Updates, Scheduled Tasks, Webhooks, Storage Console, Cloud Sync and Media Manager), and appears under **System** in Cockpit's menu as **Network**. It replaces the retired Tailscale plugin (`cockpit-tailscale`), and took over the Firewall page and the standard web ports redirect from Updates (then called Settings).

## Shared with the other plugins

- **Version and one-click update in the title bar.** Next to the version number, the title bar shows whether it is the newest on GitHub (the latest release, or the main branch when that is newer). When it isn't, **Update to vX.Y.Z** installs it, with the progress in a dialog, then **Reload to finish update**. The check is kept for an hour. One-click updates need [Updates](https://github.com/rzv1dk/cockpit-updates), which installs the collection's installer.
- **Keep logs.** Every change is recorded, with who made it, in `/var/log/cockpit-network`. On the Logs page, choose how long records are kept (7 days to a year, or forever; 90 days unless changed): older ones are deleted automatically. **Clear logs** deletes them all now and keeps one record saying who cleared them.
- **Export and import:** the firewall's rules, on the Firewall page.

## Pages

### Overview

The host name, default gateway, name servers, IP forwarding and, after **Run checks**, the public address. **Interfaces** lists each network interface with its addresses, state, speed, live traffic in and out (measured every 2 seconds while Network is open), a graph with its peak over the last 1, 2, 5, 10 or 30 minutes (chosen in the column's dropdown and remembered; history builds up while Network is open on any page), and the totals since start. Loopback and link-local addresses are hidden unless asked for. **Connectivity checks** pings the gateway and 1.1.1.1, looks up a name, and makes an HTTPS request to one.one.one.one (Cloudflare), which also gives the server's public address; nothing is sent until you run them. Interfaces themselves are configured in Cockpit's own Networking page. **Version** (at the bottom) shows the installed version and the newest on GitHub (the latest release, or the main branch if it is newer; checked once an hour, or on **Check again**). When a newer one is there, **Update now** installs it with the Updates plugin's installer and shows its output; then **Reload Cockpit** loads it. Updating needs [Updates](https://github.com/rzv1dk/cockpit-updates) installed.

### Logs

Every change made in Network (firewall rules, forwarding, proxies, Tailscale), with who made it and a **Details** record; its services starting and failing (Caddy, the TCP/UDP proxies, port forwarding, tailscaled, vnStat); and connections the firewall blocked. Filter by type and time and search. Changes from every plugin, sign-ins and the whole journal are together in Updates > Logs.

### Settings

**Alerts** links to Updates' Notifications, which can tell you when the firewall is turned off. **About** shows the versions and where Network keeps its settings, state and change records.

### Usage

**Usage history** shows data received (in) and sent (out) per interface as side-by-side columns on one byte axis, for the last 6 hours (5-minute steps), 24 hours, 30 days or 12 months, from [vnStat](https://humdi.net/vnstat/) (offered for install from Ubuntu's packages if missing; it keeps counting across restarts). Above the chart: the totals in and out, the average per period and the busiest period. Hover or tab to a period for its exact figures; **Show table** lists every value. The period still being counted is drawn lighter. **Connections** lists the programs talking to other machines right now, with whom and on which ports.

### Firewall

**Firewall** manages ufw (Ubuntu's Uncomplicated Firewall) the way an Azure network security group works. It offers to install ufw if it's missing, and warns if firewalld is also running.

- **Matches**: each security rule shows how many new connections it has decided, from the kernel's own counters (packets of a connection that's already allowed pass before the rules, so they aren't counted again). Counting starts again when the server restarts, when the firewall changes (ufw reloads its rules), or with **Reset counts**. ufw's built-in default rules aren't counted.

- **Inbound and outbound security rules**, each with a priority (100 to 4096; lower is checked first, and the first matching rule decides), a name, source (Any, IP addresses or CIDR ranges, or a service tag: Tailscale, private networks, or the server's local network), source ports, destination, destination ports (such as 443, 80,443 or 8000-8100), protocol (Any, TCP or UDP), action (Allow or Deny), an optional interface and a description. **Service** fills in common ports (SSH, HTTPS, Cockpit, Plex, Emby and more). Actions are Allow, Deny, Reject (refuse at once) and Limit (allow, but block an address after 6 connections in 30 seconds), and a rule can log new connections or all packets. Rules can be edited, deleted, and **enabled or disabled**: a disabled rule is kept but not applied.
- **Default rules** are shown below them, as in Azure: loopback, replies to allowed connections, ICMP, and rule 65500, the default for everything else (DenyAllInBound and AllowAllOutBound unless changed under Settings).
- Each security rule becomes one or more ufw rules labelled `nsg:NAME`, applied in priority order. ufw rules made elsewhere are kept and checked after them, and **Import as security rules** turns them into security rules keeping their action, logging and order (application profiles become their ports); routed (forwarding) rules stay as ufw rules, where they can be **edited** as their ufw command (checked with `ufw --dry-run`, then the old rule is replaced in the same place, or put back if ufw refuses) or deleted; the routed rules Port forwarding adds (labelled `cockpit-network:NAME`) are managed there and not listed. A change only redoes the ufw rules from the first one that differs, so edits are quick even with many rules, and if ufw refuses a rule, the previous rules are put back. The rules are kept in `/etc/cockpit-network/firewall.json` (moved from Settings' `/etc/cockpit-settings/firewall.json` the first time).
- **Lockout protection**: turning the firewall on offers to add rules that keep Cockpit's port and SSH reachable, and any change that would leave no inbound rule allowing Cockpit's port asks for confirmation first.
- **Export** downloads the rules and default settings as JSON. **Import** reads such a file from any server, or Azure NSG rules (`az network nsg rule list -o json`, an NSG's JSON or an ARM template), shows a preview, and adds to or replaces the rules. Azure's `Internet` and `*` become Any, `VirtualNetwork` becomes the local network tag, and rules ufw can't express (ICMP, Azure-only service tags, application security groups) are listed and left out.
- **Open ports on this server** lists the programs accepting connections and whether the firewall lets them in, with **Add inbound rule** for each. **Recently blocked** shows the last blocked connections from the kernel log. **Settings** sets the default inbound, outbound and routed policies and the logging level. Docker publishes container ports around ufw, so its rules don't cover them.
- Every change is recorded in Settings' **Logs**. Removing Network leaves ufw and its rules as they are.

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

- **Tailscale → Connection** shows the connection (Connected, Disconnected, Needs login or Waiting for approval), this server's name, Tailscale addresses and MagicDNS name, how many devices are online, the exit node in use, and Tailscale's own health warnings. When the server is disconnected or not logged in, it offers **Connect** or **Log in**.
- **Tailscale → Devices** lists every device this server can see on your tailnet: addresses (with copy buttons), operating system, online or last seen, whether the connection is direct or relayed and how much data has passed. A device that offers itself as an exit node can be chosen with **Use as exit node**.
- **Tailscale → Options**:
  - **Connection**: Connect, Disconnect, Log in (opens Tailscale's login page in a new tab and updates when you've approved the server) and Log out.
  - **Options**: use routes from other devices, use Tailscale DNS, Tailscale SSH, offer this server as an exit node, and block incoming connections (shields up).
  - **Exit node**: choose a device to send this server's internet traffic through, and whether to keep reaching the local network meanwhile.
  - **Name and shared networks**: the name other devices see, and the local networks (subnet routes) to share. Your tailnet's admin console may need to approve exit nodes and routes.

- **Auth key** (on Tailscale → Options): log in, or log in again before the login expires or to move to another tailnet, with an auth key from the admin console (Settings → Keys), optionally with a device name. It shows when this server's login expires and warns two weeks before. The key is passed to `tailscale login` through a root-only temporary file that is deleted straight away; it never appears on a command line, in a log or in the change record. **About** shows the versions, this device, the tailnet and the login expiry.

Reading status needs no administrative access; connecting, logging in or out and changing options do. If you reach Cockpit over a Tailscale address, disconnecting or logging out ends that session.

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

`node tests/tailscale.test.js` checks how Tailscale's output is read and that only checked values reach the `tailscale` command, including Serve and Funnel. `python3 tests/runner.test.py` checks the helper's validation and the configuration it writes (nftables rules, the Caddyfile, socat services and ufw rules) without changing anything. `python3 tests/ui/ui.test.py` opens every page in headless Chrome against sample data and checks what each button sends (needs `pip install playwright` and Google Chrome; `UI_SHOTS=folder` saves screenshots). The release workflow runs all three.

## Releases

Pushing a tag such as `v1.0.0` runs `.github/workflows/release.yml`: it checks syntax and that `VERSION`, `ts.js`, the helper and the tag agree, runs the tests, and publishes `cockpit-network-vX.Y.Z.tar.gz`, `install.sh` and `SHA256SUMS`, signed with a GitHub artifact attestation (`gh attestation verify FILE --repo rzv1dk/cockpit-network`).

## License

Apache License 2.0. Tailscale is a trademark of Tailscale Inc.; this project is not affiliated with Tailscale. Caddy, vnStat and socat are their authors' projects, installed from Ubuntu's packages.
