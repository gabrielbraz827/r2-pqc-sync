/**
 * Default English (United States) locale dictionary.
 * Follows Obsidian UI writing guidelines (Sentence case).
 */
export const enUS = {
  // General & Commands
  "plugin.name": "R2 Post-Quantum Sync",
  "command.syncNow": "Sync vault now",
  "command.testConnection": "Test Cloudflare R2 connection",
  "command.openSyncLog": "View sync log",
  "command.checkStatus": "Show sync status",
  "ribbon.syncTooltip": "Sync vault with Cloudflare R2",

  // Status bar
  "status.idle": "R2 Sync: Idle",
  "status.syncing": "R2 Sync: Syncing...",
  "status.synced": "R2 Sync: Synced",
  "status.error": "R2 Sync: Error",
  "status.unconfigured": "R2 Sync: Not configured",
  "status.lastSynced": "Last synced: {{time}}",
  "status.neverSynced": "Not synced yet",

  // Notices
  "notice.syncStarted": "Starting post-quantum sync with Cloudflare R2...",
  "notice.syncAlreadyRunning": "A sync operation is already in progress.",
  "notice.syncCompleted":
    "Sync complete: {{uploaded}} uploaded, {{downloaded}} downloaded, {{deleted}} deleted.",
  "notice.syncCompletedWithConflicts":
    "Sync complete with {{conflicts}} conflict(s): {{uploaded}} uploaded, {{downloaded}} downloaded, {{deleted}} deleted.",
  "notice.syncUpToDate": "Vault is already up to date.",
  "notice.syncFailed": "Sync failed: {{error}}",
  "notice.missingConfig":
    "Configure your Cloudflare R2 credentials and encryption passphrase in settings first.",
  "notice.connectionSuccess": "Successfully connected to Cloudflare R2 bucket.",
  "notice.connectionFailed": "Cloudflare R2 connection failed: {{error}}",
  "notice.keyInitialized":
    "Post-quantum vault key (ML-KEM-1024) initialized and uploaded to R2.",
  "notice.keyUnlocked": "Post-quantum vault key unlocked successfully.",
  "notice.keyFailed": "Failed to initialize or unlock encryption key: {{error}}",
  "notice.passphraseRequired": "Enter an encryption passphrase first.",
  "notice.statusSummary":
    "Status: {{status}} | Last sync: {{lastSync}} | Tracked files: {{tracked}}",

  // Settings headings
  "settings.heading.r2": "Cloudflare R2 connection",
  "settings.heading.crypto": "Post-quantum encryption",
  "settings.heading.sync": "Synchronization",
  "settings.heading.general": "General",

  // R2 settings
  "settings.accountId.name": "Cloudflare account ID",
  "settings.accountId.desc":
    "Your Cloudflare account ID used to build the R2 S3-compatible endpoint.",
  "settings.accountId.placeholder": "e.g. 0123456789abcdef0123456789abcdef",

  "settings.bucketName.name": "Bucket name",
  "settings.bucketName.desc": "The Cloudflare R2 bucket where encrypted vault files are stored.",
  "settings.bucketName.placeholder": "my-obsidian-vault",

  "settings.accessKeyId.name": "Access key ID",
  "settings.accessKeyId.desc": "R2 API token access key ID with read and write permissions.",
  "settings.accessKeyId.placeholder": "Enter R2 access key ID",

  "settings.secretAccessKey.name": "Secret access key",
  "settings.secretAccessKey.desc": "R2 API token secret access key.",
  "settings.secretAccessKey.placeholder": "Enter R2 secret access key",

  "settings.customEndpoint.name": "Custom endpoint URL (optional)",
  "settings.customEndpoint.desc":
    "Override the default Cloudflare R2 endpoint URL. Leave blank to use https://<accountId>.r2.cloudflarestorage.com.",
  "settings.customEndpoint.placeholder": "https://<account-id>.r2.cloudflarestorage.com",

  "settings.remotePrefix.name": "Remote path prefix (optional)",
  "settings.remotePrefix.desc":
    "Optional folder prefix inside the bucket so multiple vaults can share one R2 bucket.",
  "settings.remotePrefix.placeholder": "vaults/personal",

  "settings.testConnection.name": "Test connection",
  "settings.testConnection.desc":
    "Verify credentials and connectivity to your Cloudflare R2 bucket.",
  "settings.testConnection.button": "Test connection",
  "settings.testConnection.testing": "Testing...",

  // Crypto settings
  "settings.passphrase.name": "Encryption passphrase",
  "settings.passphrase.desc":
    "Protects your ML-KEM-1024 private key using scrypt and AES-256-GCM. Use the exact same passphrase on every device. Keep a safe backup; it cannot be recovered.",
  "settings.passphrase.placeholder": "Enter a strong passphrase",

  "settings.keyStatus.name": "Post-quantum key status",
  "settings.keyStatus.desc":
    "NIST FIPS 203 ML-KEM-1024 key encapsulation paired with HKDF-SHA256 and AES-256-GCM.",
  "settings.keyStatus.unlocked": "Unlocked (Key ID: {{keyId}})",
  "settings.keyStatus.locked": "Locked or not initialized",
  "settings.keyStatus.button": "Initialize / unlock key",
  "settings.keyStatus.working": "Processing...",

  // Sync settings
  "settings.autoSync.name": "Automatic synchronization",
  "settings.autoSync.desc":
    "Automatically sync vault changes in the background on an interval and after edits.",

  "settings.syncOnStartup.name": "Sync on startup",
  "settings.syncOnStartup.desc": "Run a bidirectional sync shortly after Obsidian starts.",

  "settings.syncInterval.name": "Sync interval (minutes)",
  "settings.syncInterval.desc": "How often to run automatic background synchronization.",

  "settings.conflictStrategy.name": "Conflict resolution",
  "settings.conflictStrategy.desc":
    "Choose how to handle files modified on both local and remote devices since the last sync.",
  "settings.conflictStrategy.keepBoth": "Keep both (create conflict copy)",
  "settings.conflictStrategy.newestWins": "Newest modification wins",
  "settings.conflictStrategy.localWins": "Local version wins",
  "settings.conflictStrategy.remoteWins": "Remote version wins",

  "settings.syncObsidianDir.name": "Sync vault configuration folder",
  "settings.syncObsidianDir.desc":
    "Include files inside the vault configuration directory (excluding this plugin's own data.json).",

  "settings.ignoredPatterns.name": "Ignored paths",
  "settings.ignoredPatterns.desc":
    "One path prefix or glob-like pattern per line to exclude from synchronization.",
  "settings.ignoredPatterns.placeholder": ".git/\n.trash/\n*.tmp",

  // General settings
  "settings.language.name": "Language",
  "settings.language.desc": "Display language for the plugin interface.",
  "settings.language.auto": "Automatic (en-US fallback)",
  "settings.language.enUS": "English (US)",

  "settings.debugLogging.name": "Debug logging",
  "settings.debugLogging.desc": "Write detailed diagnostic logs to the developer console.",

  // Sync log modal
  "modal.log.title": "Sync activity log",
  "modal.log.empty": "No synchronization events recorded in this session.",
  "modal.log.syncNowButton": "Sync now",
  "modal.log.clearButton": "Clear log",
  "modal.log.closeButton": "Close",
  "modal.log.uploaded": "Uploaded",
  "modal.log.downloaded": "Downloaded",
  "modal.log.deletedLocal": "Deleted locally",
  "modal.log.deletedRemote": "Deleted remotely",
  "modal.log.conflict": "Conflict",
  "modal.log.error": "Error",
  "modal.log.info": "Info",
} as const;

export type TranslationKey = keyof typeof enUS;
export type TranslationDictionary = Record<TranslationKey, string>;
