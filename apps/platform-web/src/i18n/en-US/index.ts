import settings from "./settings";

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
  update: {
    available: "Meshwork update ready.",
    saveFirst: "Save your game before reloading.",
    reload: "Update and reload"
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
      "While the board has focus, the keys, buttons and gestures bound to actions control the application. The arrow keys move between cells when no action uses them, and Enter selects the focused cell. Change bindings in All settings.",
    touchControls: "Touch controls",
    sessionNavigation: "Session navigation",
    sessionMenu: "Session menu",
    sessionMenuWithUpdate: "Session menu — update available",
    enterImmersive: "Enter immersive mode",
    exitImmersive: "Exit immersive mode",
    enterFullscreen: "Enter fullscreen",
    exitFullscreen: "Exit fullscreen",
    backAgain: "Press Back again to leave the game.",
    pause: "Pause",
    resume: "Resume",
    paused: "Game paused",
    recordActions: "Record actions",
    save: "Save game",
    saveReplay: "Save replay",
    saved: "Game saved to Records.",
    replaySaved: "Replay saved to Records.",
    settingsActions: "Settings and controls",
    settings: "Settings",
    allSettings: "All settings",
    settingsApplied: "Settings applied.",
    settingsBusy:
      "The settings were not applied because the board was busy. Apply them again.",
    settingsSaveError:
      "The settings apply to this game but could not be kept for later games.",
    settingsUnavailable: "Settings are not available for this game.",
    profileSaveError:
      "Controls for new actions work in this game but could not be saved.",
    enableMotion: "Enable motion controls",
    motionGranted: "Motion controls are on.",
    motionDenied:
      "Motion access was not granted, so tilt and shake controls stay off.",
    motionUnsupported:
      "This device does not report motion, so tilt and shake controls stay off."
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
      "The file includes game settings and may contain custom images, binary files, network responses and local user-data values. Share it only with people you trust. Export with packages also includes executable application code and dependencies.",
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
      "Read-only playback at the recorded pace. Pauses longer than 3 seconds are shortened.",
    progress: "{position} of {length} recorded inputs",
    complete: "Replay complete",
    play: "Play replay",
    pause: "Pause replay",
    step: "Next input",
    restart: "Restart replay",
    speed: "Speed",
    speedValue: "{speed}×"
  },
  settings
};
