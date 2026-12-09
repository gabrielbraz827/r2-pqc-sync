# R2 Post-Quantum Sync

Bidirectional vault synchronization with **Cloudflare R2** using **post-quantum cryptography** (NIST FIPS 203 **ML-KEM-1024** + **HKDF-SHA256** + **AES-256-GCM**).

Built to follow Obsidian community plugin standards with full desktop and mobile compatibility (`isDesktopOnly: false`) and an internationalized UI (`en-US` default).

## Features

- **Direct Cloudflare R2 integration**: Pure TypeScript AWS Signature Version 4 (SigV4) client built on Obsidian's `requestUrl` API — no CORS issues, no proxy servers, and no Node-only dependencies.
- **Post-quantum end-to-end encryption**:
  - **ML-KEM-1024** (NIST FIPS 203, Category 5) key encapsulation per encrypted object.
  - **HKDF-SHA256** per-envelope key derivation with random 32-byte salt.
  - **AES-256-GCM** authenticated encryption binding the full envelope header and object context as AAD.
  - **scrypt** memory-hard passphrase key wrapping for multi-device key bundle sync (`_meta/key-bundle.json`).
  - **Zero-knowledge object paths**: Vault paths are mapped to HMAC-SHA256 object keys (`objects/<hmac>.r2pq`) and tracked inside an encrypted remote manifest (`_meta/manifest.enc`), so Cloudflare R2 never sees note titles, folder names, or plaintext contents.
- **True 3-way bidirectional sync**:
  - Tracks local, remote, and last-synced snapshot state to detect creates, edits, deletions, and conflicts accurately.
  - Configurable conflict resolution strategies: **Keep both** (default, zero data loss), **Newest modification wins**, **Local version wins**, or **Remote version wins**.
  - Optional background interval sync, debounced sync on edit, and startup sync.
  - Customizable ignore rules and optional `.obsidian` config sync (always excluding this plugin's own `data.json`).
- **Internationalized (`en-US`)**: Strongly typed translation keys with automatic locale detection and `en-US` fallback.

## Cloudflare R2 Setup

1. Log in to the [Cloudflare Dashboard](https://dash.cloudflare.com/) and open **R2 Object Storage**.
2. Create a new bucket (for example, `my-obsidian-vault`).
3. Create an **R2 API Token** with **Object Read & Write** permissions scoped to that bucket.
4. Copy your:
   - **Account ID**
   - **Bucket Name**
   - **Access Key ID**
   - **Secret Access Key**
5. In Obsidian, open **Settings → R2 Post-Quantum Sync**, enter your R2 credentials, and click **Test connection**.
6. Set a strong **Encryption passphrase** and click **Initialize / unlock key**.
7. On additional devices, enter the same R2 credentials and the exact same **Encryption passphrase** to unlock your vault key and sync bidirectionally.

> **Important**: Your encryption passphrase is never sent to Cloudflare R2 in plaintext and cannot be recovered if lost. Store it safely in a password manager.

## Installation (Manual / Development)

```bash
npm install
npm run build
```

Copy `main.js`, `manifest.json`, and `styles.css` into your vault at:

```text
<your-vault>/.obsidian/plugins/r2-pqc-sync/
```

Reload Obsidian and enable **R2 Post-Quantum Sync** under **Settings → Community plugins**.

## Privacy & Network Usage

- **Direct user-configured storage only**: This plugin communicates exclusively with the Cloudflare R2 bucket (or custom S3-compatible endpoint) that you explicitly configure in settings.
- **No telemetry or third-party servers**: No analytics, crash reports, usage metrics, or proxy servers are used.
- **Client-side end-to-end encryption**: All note contents, attachments, and vault paths are encrypted locally on your device using ML-KEM-1024 and AES-256-GCM before any data is uploaded to Cloudflare R2.
- **Local credential storage**: Your R2 credentials and encryption passphrase are stored locally in `.obsidian/plugins/r2-pqc-sync/data.json`, which is permanently excluded from synchronization.

## Development

```bash
# Install dependencies
npm install

# Run unit & E2E tests
npm test

# Type-check TypeScript
npm run typecheck

# Watch mode for development
npm run dev

# Production bundle
npm run build
```

## Cryptographic Envelope Format (`v1`)

Every file and remote manifest uploaded to Cloudflare R2 uses the following binary envelope:

| Field | Size | Description |
| --- | --- | --- |
| `MAGIC` | 4 bytes | ASCII `"R2PQ"` (`0x52 0x32 0x50 0x51`) |
| `VERSION` | 1 byte | `0x01` |
| `KEY_ID` | 8 bytes | First 8 bytes of `SHA-256(ML-KEM-1024 publicKey)` |
| `KEM_CT_LEN` | 2 bytes (BE) | Length of ML-KEM-1024 ciphertext (`1568` bytes) |
| `KEM_CT` | 1568 bytes | Fresh ML-KEM-1024 encapsulation ciphertext |
| `SALT` | 32 bytes | Random HKDF-SHA256 salt |
| `NONCE` | 12 bytes | Random AES-256-GCM nonce |
| `CIPHERTEXT` | Variable + 16 bytes | AES-256-GCM ciphertext + 128-bit auth tag |

Associated Authenticated Data (AAD) = `HEADER || UTF8(aadContext)`.

## License

MIT — Copyright (c) 2026 Gabriel Braz.
