export default {
  open: "Settings",
  navigation: "Settings navigation",
  back: "Apps",
  play: "Play",
  loading: "Loading settings…",
  loadError: "Could not load the settings of this application.",
  saveError: "Could not save the settings.",
  notInstalled: "This application is not installed.",
  chooseVersion: "Choose a version of {application}",
  retry: "Try again",
  title: "{title} settings",
  description:
    "Settings apply to every version of this application and to the packages it uses. Changes are saved in this browser as you make them.",
  saving: "Saving…",
  saved: "All changes are saved in this browser.",
  categories: "Setting categories",
  empty: "This application has no settings.",
  cancel: "Cancel",
  on: "On",
  off: "Off",
  live: "Can change during a game",
  locked: "Managed",
  lockedHint:
    "This value is managed by the platform and cannot be changed here.",
  reset: "Reset",
  resetSetting: "Reset {label} to its default",
  category: {
    gameplay: "Gameplay",
    controls: "Controls",
    display: "Display",
    audio: "Audio",
    accessibility: "Accessibility",
    other: "Other"
  },
  resetAll: {
    title: "Reset settings",
    help: "Return every setting of this application and its packages to its default. Input bindings are kept; reset them under Controls.",
    start: "Reset all settings",
    confirm: "Reset all settings now"
  },
  number: {
    number: "Enter a number.",
    integer: "Enter a whole number.",
    range: "Enter a value from {minimum} to {maximum}.",
    step: "Use steps of {step} starting at {minimum}."
  },
  string: {
    length: "Use at most {maximum} characters.",
    lines: "Line breaks are not allowed.",
    text: "The text contains invalid characters.",
    pattern: "The text does not have the required format.",
    format: "Format: {pattern}"
  },
  choice: {
    count: "Choose {minimum} to {maximum} options."
  },
  json: {
    hint: "JSON of at most {maximum} bytes in compact form.",
    syntax: "Invalid JSON: {message}",
    size: "The value takes {bytes} bytes in compact form; at most {maximum} are allowed."
  },
  blob: {
    clear: "Use no file",
    tooLarge: "The file is larger than {maximum}.",
    readError: "Could not read the file.",
    userFile: "Your file",
    packageFile: "Package default"
  },
  image: {
    choose: "Choose image…",
    none: "No image",
    preview: "Preview of the current image",
    size: "{width} × {height} pixels",
    limits: "PNG or WebP, up to {width} × {height} pixels and {maximum}."
  },
  binary: {
    choose: "Choose file…",
    none: "No file",
    anyType: "any type",
    limits: "Up to {maximum}; expected type: {type}."
  },
  file: {
    export: "Export settings",
    import: "Import settings…",
    tooLarge: "Settings files are at most 16 MiB.",
    importError: "Could not import the settings file.",
    reportTitle: "Import result",
    imported:
      "Imported one setting; the input bindings are now the defaults. | Imported {count} settings; the input bindings are now the defaults.",
    importedWithInput:
      "Imported one setting and the input bindings. | Imported {count} settings and the input bindings.",
    skipped: "Skipped values:",
    skip: {
      package: "the package is not part of this application version",
      setting: "the package declares no such setting",
      value: "the value does not fit the setting",
      locked: "the value is managed by the platform"
    }
  },
  session: {
    title: "Game settings",
    description:
      "Settings that can change during a game take effect when you apply them. The others apply to the next game.",
    nextGame: "Applies to the next game",
    apply: "Apply"
  },
  input: {
    title: "Input bindings",
    description:
      "Bind the actions of this application to keys, mouse buttons, gamepads, touch gestures, on-screen controls and motion. Bindings are shared by every version of the application.",
    invalidStored:
      "The stored input bindings could not be read, so the defaults are shown. Your next change replaces them.",
    missingLayer: "Layer {number}",
    switchTo: "Layer {layer} ({mode})",
    bindingText: "{chord} → {target} on {layer}",
    mode: {
      hold: "Hold",
      toggle: "Toggle",
      oneshot: "One-shot"
    },
    discovery: {
      prompt:
        "No actions are known yet. Start the application briefly, without network or data access, to find its actions and default bindings.",
      start: "Discover actions",
      found: "Found one new action. | Found {count} new actions.",
      none: "No new actions were found.",
      error: "Could not start the application to discover its actions."
    },
    capture: {
      help: "Press a key, mouse button or gamepad button, or perform a gesture in the area below. Hold several together for a chord: it is complete when you release one, or when a wheel turn, tap, swipe or shake happens. Every key is captured while the area has focus, so press one to finish and then use Tab to reach the buttons.",
      zone: "Capture area",
      prompt: "Press a control…",
      waiting: "Waiting for input.",
      paused: "Not listening. Choose Clear to capture again.",
      holding:
        "Chord so far: {chord}. Add controls, release a held control to finish, or save.",
      done: "Captured {chord}. Save it, clear it to capture again, or cancel.",
      overflow:
        "A chord holds at most 4 controls; the extra controls were left out.",
      touch: "On-screen controls",
      other: "Add a gesture or motion control",
      clear: "Clear",
      save: "Save",
      forAction: "Bind {action} on {layer}",
      forSwitch: "Add a layer switch on {layer}",
      forBinding: "Change {binding}"
    },
    motion: {
      allow: "Allow motion sensors",
      denied: "Motion sensor access was not allowed.",
      unsupported: "This browser reports no motion sensors."
    },
    layers: {
      title: "Layers",
      help: "Up to {maximum} layers including the base layer. Layer switches activate a layer while held, toggle it, or arm it for the next action. Controls a layer does not bind fall through to the layers below.",
      base: "Base layer",
      name: "Layer {number}",
      invalid: "Enter a name of 1 to 80 characters.",
      remove: "Remove layer {layer}",
      confirmRemove:
        "Remove layer {layer}? Its bindings and the switches to it ({count} in all) are removed too.",
      removeConfirm: "Remove layer",
      add: "Add layer"
    },
    bindings: {
      title: "Bindings",
      help: "Select a binding to capture a new chord for it. A chord is up to 4 controls pressed together.",
      full: "The profile holds the maximum of {maximum} bindings.",
      layerHelp:
        "These bindings apply while {layer} is active; controls they do not bind use the layers below.",
      actions: "Actions",
      noActions: "No actions are known yet.",
      change: "Change binding {binding}",
      remove: "Remove binding {binding}",
      add: "Add",
      addFor: "Add a binding for {action}",
      switches: "Layer switches",
      noLayers: "Add a layer to create layer switches.",
      switchHelp:
        "Hold keeps a layer active while its chord is held, toggle turns it on and off, and one-shot applies it to the next action only.",
      target: "Layer",
      mode: "Mode",
      addSwitch: "Add layer switch",
      unknown: "Other bindings",
      unknownHelp:
        "These bindings target actions this application has not shown. They have no effect until it does."
    },
    conflicts: {
      title: "Conflicts",
      none: "No conflicts.",
      summary: "Errors: {errors}. Warnings: {warnings}.",
      error: "Error:",
      warning: "Warning:",
      remove: "Remove",
      invalidChord:
        "{binding} is not a valid chord: use 1 to 4 different controls, with at most one impulse, placed last.",
      layerRange: "{binding} uses a layer that does not exist.",
      holdImpulse:
        "{binding} holds a layer with a chord that cannot be held. Choose toggle or one-shot.",
      unknownTouch:
        "{binding} uses an on-screen control that no longer exists.",
      toggleTrap:
        "{binding} uses the control that toggles {layer} on. It is ignored, because otherwise {layer} could not be switched off again. Bind another control, or add a toggle for {layer} on {layer} itself.",
      duplicateChord:
        "{chord} is bound {count} times on {layer}; only the first binding works.",
      subsetChord:
        "{chord} is part of {longer} on {layer}, so pressing {longer} also triggers it.",
      unknownAction:
        "{binding} targets an action this application has not shown."
    },
    devices: {
      title: "Devices",
      help: "Thresholds and timing for gamepads, motion and touch gestures.",
      axisThreshold: "Gamepad stick threshold",
      tiltThreshold: "Tilt angle",
      tiltDeadZone: "Tilt release margin",
      shakeThreshold: "Shake strength",
      swipeDistance: "Swipe distance",
      longPressMs: "Long press time",
      doubleTapMs: "Double tap interval",
      motionTitle: "Tilt calibration",
      neutral: "Neutral position: {beta}° forward, {gamma}° sideways.",
      calibrate: "Calibrate tilt",
      resetCalibration: "Reset calibration",
      calibrated: "Calibrated: {beta}° forward, {gamma}° sideways.",
      calibrationMissing:
        "No orientation was reported. Check that this device has motion sensors and that access is allowed.",
      calibrationDenied: "Motion sensor access was not allowed.",
      showTouchControls: "Always show on-screen controls",
      showTouchControlsHelp:
        "On-screen controls appear on touch screens; turn this on to show them with a mouse too."
    },
    touch: {
      title: "On-screen controls",
      help: "Drag a control to move it and its corner to resize it. With a control focused, the arrow keys move it and Shift with the arrow keys resizes it. Portrait and landscape layouts are edited separately, while the label is shared; positions and sizes are in percent of the play area.",
      orientation: "Layout",
      portrait: "Portrait",
      landscape: "Landscape",
      preview: "On-screen control layout",
      previewLoading: "Loading the board preview…",
      previewUnavailable:
        "The board preview is unavailable, so the controls are shown on an empty stage. You can still edit them.",
      control: "{label}: left {x}, top {y}, {width} by {height}",
      empty: "No on-screen controls yet.",
      selected: "Selected: {label}",
      label: "Label",
      x: "Left",
      y: "Top",
      width: "Width",
      height: "Height",
      add: "Add control",
      newLabel: "Button",
      remove: "Remove control",
      confirmRemove:
        "Remove {label}? Bindings that use it ({count}) are removed too.",
      removeConfirm: "Remove control"
    },
    reset: {
      title: "Reset input bindings",
      help: "Return to the application’s default bindings and on-screen controls, and discover its actions again.",
      start: "Reset input bindings",
      confirmText:
        "Replace every binding, layer, on-screen control and device setting with the defaults?",
      confirm: "Reset input bindings now"
    }
  }
};
