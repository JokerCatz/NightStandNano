# Security (plain words)

**English** · [繁體中文](../zh-TW/security.md) · [简体中文](../zh-CN/security.md) · [back to README](../../README.md)

- **The Bluetooth control is open, by design**: anyone within Bluetooth range can connect, change the track, set the volume, switch Wi-Fi or Auracast. No pairing, no encryption.
- **Setting Wi-Fi from the control page sends the password in clear text over Bluetooth** (BLE is not encrypted). Where you do not trust the surroundings, use `wifi.txt`
  on the card instead. Once stored on the board the password cannot be read back and is never written to logs.
- **UART-only rule**: writing and deleting files, making folders, restarting, changing pins and crash tests work only over the serial cable; Bluetooth refuses them all.
  The one exception is the radio favourites: `radio add` / `radio del` only change the fixed `radio.txt`, accept only http(s) addresses, and are limited in length and count.
  Purpose of the rule: nobody in Bluetooth range can delete your files or break the board's pin setup.
- Formatting the card is offered only when "the card answers but its file system cannot be read", and takes three steps and two confirmation codes; a readable card is never formatted.
- The control page and the flasher are static pages: no accounts, no server; the file picked on the flasher never leaves the browser. The control page's station search
  asks radio-browser's public servers.
