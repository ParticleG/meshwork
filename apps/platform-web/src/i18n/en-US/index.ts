export default {
  nav: {
    apps: "Apps",
    library: "Packages",
    records: "Records",
    import: "Import"
  },
  common: {
    play: "Play",
    details: "Details",
    remove: "Remove",
    cancel: "Cancel",
    retry: "Try again",
    refresh: "Refresh",
    none: "None",
    notFound: "Page not found"
  },
  catalog: {
    appsTitle: "Application library",
    appsDescription:
      "Play installed applications, including the bundled demos. The library and games are available offline.",
    packagesTitle: "Installed packages",
    packagesDescription:
      "Browse the exact versions installed in this browser, including dependencies.",
    loading: "Loading installed packages…",
    loadError: "Could not load installed packages.",
    search: "Filter by name, package ID, or version",
    empty: "No packages match.",
    notFound: "This package is not installed.",
    notInstalled: "not installed",
    id: "Package ID",
    version: "Version",
    packageKind: "Kind",
    entry: "Entry",
    digest: "Package digest",
    archiveDigest: "Archive digest",
    formatVersion: "Format version",
    dependencies: "Exact dependencies",
    permissions: "Requested permissions",
    removeTitle: "Remove this package?",
    removeHint:
      "Packages required by an installed dependent, save, or replay cannot be removed.",
    removeConfirm: "Remove package",
    removeError: "Could not remove this package.",
    kind: {
      application: "Application",
      lib: "Library",
      assets: "Assets",
      template: "Template"
    }
  },
  import: {
    title: "Import packages",
    description:
      "Install local .nmesh archives in this browser without a network connection.",
    fileLabel: "Choose .nmesh archives",
    hint: "Select an application and any of its dependencies that are not already installed. Installing grants no network or data access.",
    install: "Install packages",
    invalidFiles:
      "Some files were skipped. Select .nmesh archives that are not already selected.",
    error: "Could not install the selected archives.",
    done: "Installed one archive. | Installed {count} archives."
  },
  game: {
    title: "Application",
    loading: "Opening application…",
    missingPackage: "This exact application version is not installed.",
    invalidSeed: "Seed must be an unsigned 32-bit integer (0 to 4294967295).",
    seed: "Seed: {seed}",
    openError: "Could not open this session.",
    operationError: "The session operation failed.",
    wrongMode: "This record cannot be opened in the requested mode.",
    permissionHint:
      "Nothing is granted by default. Select only the permissions you want to allow for this session.",
    networkAccess: "Network: {origin}",
    userDataAccess: "Read and write this application’s local data",
    invalidScene: "The application returned an invalid board.",
    board: "Game board",
    actions: "Application actions",
    cell: "Column {column}, row {row}",
    labelledCell: "{label} — column {column}, row {row}",
    keyboardHint:
      "Press Enter to select a focused cell and use the arrow keys to move between cells. If the application uses those keys, hold Shift to control the board instead.",
    recordActions: "Record actions",
    save: "Save game",
    saveReplay: "Save replay",
    saved: "Game saved to Records.",
    replaySaved: "Replay saved to Records."
  },
  records: {
    title: "Saves and replays",
    description:
      "Resume a saved game or watch a read-only replay. Records are stored in this browser.",
    loading: "Loading local records…",
    loadError: "Could not load local records.",
    notFound: "This record is not available.",
    saves: "Saves",
    replays: "Replays",
    noSaves: "No saved games.",
    noReplays: "No saved replays.",
    resume: "Resume save",
    watch: "Watch replay",
    fileLabel: "Choose a .nmesh-record file",
    import: "Import record",
    importHint:
      "A bundle installs its included application and dependencies after verification. For a record-only file, install the exact packages first. Verification does not repeat recorded network or user-data operations.",
    invalidFile: "Choose a .nmesh-record file.",
    importError: "Could not import this record.",
    verifying: "Verifying recorded inputs…",
    imported: "Record imported.",
    export: "Export",
    exportHint:
      "The file may contain recorded network responses or local user-data values. Share it only with people you trust. Export with packages also includes executable application code and dependencies.",
    exportOnly: "Download record only",
    exportBundle: "Download with packages",
    exporting: "Preparing download…",
    exportError: "Could not export this record.",
    removeHint: "Permanently remove this record from this browser?",
    removeConfirm: "Remove record",
    removeError: "Could not remove this record."
  },
  replay: {
    title: "Replay",
    controls: "Replay controls",
    progressLabel: "Replay progress",
    description:
      "Read-only playback. Playback advances through the recorded inputs.",
    progress: "{position} of {length} recorded inputs",
    complete: "Replay complete",
    play: "Play replay",
    pause: "Pause replay",
    step: "Next input",
    restart: "Restart replay"
  }
};
