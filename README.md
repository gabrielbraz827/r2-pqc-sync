# R2 Post-Quantum Sync

Bidirectional vault synchronization with **Cloudflare R2** using **post-quantum cryptography** (NIST FIPS 203 **ML-KEM-1024** + **HKDF-SHA256** + **AES-256-GCM**).

Built to follow Obsidian community plugin standards with full desktop and mobile compatibility (`isDesktopOnly: false`) and an internationalized UI (`en-US` default).

## Why Post-Quantum Protection Today?

Personal knowledge vaults often hold years — or decades — of sensitive information: private journals, medical records, financial notes, research, and personal ideas. Waiting until large-scale quantum computers exist is already too late for long-lived data.

- **Defending against "Harvest Now, Decrypt Later" (HNDL)**: Adversaries can capture encrypted cloud backups or network traffic today and store them until cryptographically relevant quantum computers can break classical RSA and Elliptic Curve (ECC) key exchange algorithms. Protecting your vault with post-quantum cryptography today ensures data synced now remains confidential for decades.
- **NIST FIPS 203 Standardized Post-Quantum Security**: This plugin uses **ML-KEM-1024** (NIST FIPS 203, Security Category 5 — 256-bit post-quantum security) combined with **AES-256-GCM** (which retains 128-bit security even against Grover's quantum search algorithm) and memory-hard **scrypt** passphrase wrapping.
- **True Zero-Knowledge Cloud Storage**: Even with a trusted storage provider, encrypting only file contents still leaks metadata (note titles, folder hierarchies, project names). By hashing paths with a keyed **HMAC-SHA256** and encrypting the remote file index (`_meta/manifest.enc`), Cloudflare R2 only ever sees opaque object hashes and authenticated ciphertexts.
- **Direct Ownership Without Middlemen**: Your vault talks directly to your own Cloudflare R2 bucket via signed HTTPS requests — no third-party sync servers, no vendor lock-in, and zero telemetry.

## How Communication & Protection Work

### 1. Multi-Device Post-Quantum Sync Architecture

```mermaid
flowchart TD
    subgraph DeviceA["Device A (Obsidian Desktop / Mobile)"]
        VA["Local Obsidian Vault"] --> REC["3-Way Reconciler (Local vs Remote vs Last Snapshot)"]
        REC --> PATH["Path Obfuscation: HMAC-SHA256(pathKey, vaultPath)"]
        REC --> KEM["Fresh ML-KEM-1024 Encapsulation (publicKey)"]
        KEM --> HKDF["HKDF-SHA256 + 32B Random Salt -> File Key (FEK)"]
        HKDF --> AES["AES-256-GCM + AAD (Header + Object Key)"]
        AES --> ENV["Binary R2PQ Envelope"]
        ENV --> SIGA["AWS Signature V4 Signer + Obsidian requestUrl (HTTPS)"]
    end

    subgraph R2["Cloudflare R2 Bucket (Zero-Knowledge Storage)"]
        KB["_meta/key-bundle.json (ML-KEM-1024 publicKey + scrypt/AES-GCM wrapped secretKey)"]
        MAN["_meta/manifest.enc (Encrypted vault index & revision)"]
        OBJ["objects/<hmac-sha256>.r2pq (Encrypted note & attachment envelopes)"]
    end

    subgraph DeviceB["Device B (Obsidian Desktop / Mobile)"]
        SIGB["AWS Signature V4 Signer + Obsidian requestUrl (HTTPS)"] --> UNLOCK["Unlock ML-KEM-1024 secretKey via Passphrase (scrypt + AES-256-GCM)"]
        UNLOCK --> DEC["ML-KEM-1024 Decapsulate -> HKDF-SHA256 -> Verify AAD & Decrypt AES-256-GCM"]
        DEC --> VB["Local Obsidian Vault"]
    end

    SIGA -->|"PUT encrypted objects & manifest"| OBJ
    SIGA -->|"PUT encrypted manifest"| MAN
    SIGA <-->|"GET / PUT key bundle"| KB
    KB -->|"GET key bundle"| SIGB
    MAN -->|"GET encrypted manifest"| SIGB
    OBJ -->|"GET encrypted objects"| SIGB
```

### 2. Per-Object Encryption & Tamper Protection Flow

```mermaid
flowchart LR
    P["Plaintext File / Manifest"] --> GCM["AES-256-GCM Encrypt"]
    PK["ML-KEM-1024 Public Key"] --> ENCAP["ML-KEM-1024 Encapsulate"]
    ENCAP -->|"Shared Secret (32B)"| HKDF["HKDF-SHA256 + Random Salt (32B)"]
    ENCAP -->|"KEM Ciphertext (1568B)"| HDR["Envelope Header (R2PQ + v1 + KeyID + KEM CT + Salt + Nonce)"]
    HKDF -->|"Unique 256-bit FEK"| GCM
    HDR -->|"Authenticated as AAD with Object Key"| GCM
    GCM -->|"Ciphertext + 128-bit Auth Tag"| OUT["Upload to Cloudflare R2"]
```

- **Unique key per upload**: Every file upload and manifest update performs a fresh **ML-KEM-1024** encapsulation with a random 32-byte salt and 12-byte nonce — no symmetric encryption key is ever reused.
- **Anti-tampering & anti-swap binding**: Both the full binary envelope header and the target object key are cryptographically bound as **Associated Authenticated Data (AAD)**, so any modified byte or swapped object in R2 fails authentication immediately on decryption.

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
<your-vault>/.obsidian/plugins/cloudflare-pqc-sync/
```

Reload Obsidian and enable **R2 Post-Quantum Sync** under **Settings → Community plugins**.

## Privacy & Network Usage

- **Cloudflare account required**: A Cloudflare account with an R2 Object Storage bucket and API token (or a compatible S3 endpoint) is required to synchronize your vault.
- **Direct user-configured storage only**: This plugin communicates exclusively with the Cloudflare R2 bucket (or custom S3-compatible endpoint) that you explicitly configure in settings.
- **No telemetry or third-party servers**: No analytics, crash reports, usage metrics, or proxy servers are used.
- **Client-side end-to-end encryption**: All note contents, attachments, and vault paths are encrypted locally on your device using ML-KEM-1024 and AES-256-GCM before any data is uploaded to Cloudflare R2.
- **Local credential storage**: Your R2 credentials and encryption passphrase are stored locally in `.obsidian/plugins/cloudflare-pqc-sync/data.json`, which is permanently excluded from synchronization.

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
