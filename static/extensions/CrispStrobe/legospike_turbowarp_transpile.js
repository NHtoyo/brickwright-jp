// Name: LEGO SPIKE
// ID: spikeprime
// Description: Control SPIKE Essential, SPIKE Prime, or Robot Inventor hubs and transpile supported blocks to SPIKE Python.
// By: CrispStrobe <https://github.com/CrispStrobe>
// License: MPL-2.0
//
// This replaces five extensions that were one hub reached four ways:
// spikeprimeBTC, spikeprimeBridge (firmware 2.x REPL over Scratch Link BT and
// a local WebSocket relay) and spikeprimeble, legospikeprimeBLE (the SPIKE 3
// binary protocol on GATT FD02 over Web Bluetooth and Scratch Link BLE).
// Between them: 236 blocks, of which exactly one appeared in all five.
//
// The transport is detected rather than configured, and a route that finds
// nothing advances to the next; the firmware is then confirmed by the hub
// itself, from the SPIKE 3 InfoResponse or a 2.x hub.info() line. SPIKE Prime
// (45678) and Robot Inventor (51515) are the same hardware and are told apart
// by the variant the hub reports, never by the advertised Bluetooth name.
(function (Scratch) {
  "use strict";

  if (!Scratch.extensions.unsandboxed) {
    throw new Error("SPIKE Prime BTC extension must run unsandboxed");
  }

  // Keep the URL of the script that created this extension instance. This is
  // useful when the gallery has loaded an older implementation with the same
  // extension ID from a different source.
  const SPIKE_EXTENSION_SOURCE_URL =
    typeof document !== "undefined" && document.currentScript
      ? document.currentScript.src
      : "";

  console.log("🤖 [SPIKE] Extension loading with transpilation support...");

  const ArgumentType = Scratch.ArgumentType;
  const BlockType = Scratch.BlockType;
  const Cast = Scratch.Cast;
  const SPIKE_COLOR_IDS = Object.freeze({
    black: 0,
    magenta: 1,
    pink: 1,
    purple: 2,
    blue: 3,
    azure: 4,
    cyan: 4,
    turquoise: 5,
    green: 6,
    yellow: 7,
    orange: 8,
    red: 9,
    white: 10,
    none: -1,
    "no color": -1,
  });
  const normalizeSpikeColorId = (value) => {
    if (typeof value === "number" && Number.isInteger(value)) {
      return value === -1 || (value >= 0 && value <= 10) ? value : null;
    }
    const normalized = String(value ?? "").trim().toLowerCase();
    if (Object.prototype.hasOwnProperty.call(SPIKE_COLOR_IDS, normalized)) {
      return SPIKE_COLOR_IDS[normalized];
    }
    if (/^-?\d+$/.test(normalized)) {
      const number = Number(normalized);
      return number === -1 || (number >= 0 && number <= 10) ? number : null;
    }
    return null;
  };
  // The Essential Color Sensor's LWP3 COLOR mode uses the original LEGO
  // color indices (green is 5). The SPIKE block API uses its current color
  // enum (green is 6). Preserve the wire value separately and translate only
  // the documented LWP3 values into the block/UI enum.
  const LWP3_ESSENTIAL_COLOR_TO_SPIKE_ID = Object.freeze({
    "-1": -1,
    0: 0,
    1: 1,
    3: 3,
    4: 4,
    5: 6,
    7: 7,
    9: 9,
    10: 10,
  });
  const normalizeEssentialLwp3ColorId = (value) =>
    Number.isInteger(value) && Object.prototype.hasOwnProperty.call(
      LWP3_ESSENTIAL_COLOR_TO_SPIKE_ID,
      String(value)
    ) ? LWP3_ESSENTIAL_COLOR_TO_SPIKE_ID[String(value)] : null;

  // ============================================================================
  // YES/NO QUESTIONS
  // ----------------------------------------------------------------------------
  // The browser's confirm() blocks and answers true or false, but a host may
  // replace it. In BrickWright Lite's desktop and iOS app the dialog plugin
  // turns window.confirm into an async function, so confirm(...) returns a
  // Promise, which is always truthy: "if (confirm(...))" went ahead without
  // asking. A host that can ask and wait provides
  //     Scratch.BWConfirm(message) -> Promise<boolean>
  // (the same pattern as Scratch.BWValues); anywhere else the browser's own
  // confirm is used. Either way the answer is awaited, and only exactly true
  // is a yes: a Promise, a rejection or a missing dialog is a no.
  // ============================================================================
  const askYesNo = (message) => {
    const text = String(message);
    const host =
      typeof Scratch !== "undefined" &&
      Scratch &&
      typeof Scratch.BWConfirm === "function"
        ? Scratch.BWConfirm
        : null;
    let answer;
    try {
      if (host) answer = host(text);
      else if (typeof confirm === "function") answer = confirm(text);
      else answer = false;
    } catch (error) {
      answer = false;
    }
    return Promise.resolve(answer).then(
      (value) => value === true,
      () => false
    );
  };

  // This diagnostic-only block is deliberately absent from ordinary builds.
  // A developer must opt in by opening the editor with
  // ?spikePrimeDiagnostics=1 before loading the extension.
  const isStartupProbeDeveloperMode = () => {
    try {
      return /(?:^|[?&])spikePrimeDiagnostics=1(?:&|$)/.test(
        window.location.search
      );
    } catch (error) {
      return false;
    }
  };

  // ============================================================================
  // TRANSLATIONS
  // ============================================================================
  const translations = {
    en: {
      extensionName: "LEGO SPIKE",
      // Connection & modes — the blocks the four folded-in extensions had
      connectionLabel: "🔌 Connection",
      connectHub: "connect to hub",
      connectHubAt: "connect to bridge at [URL]",
      disconnectHub: "disconnect",
      isConnected: "connected?",
      getHubType: "hub type",
      getFirmwareVersion: "hub firmware version",
      getConnectionMode: "connection mode",
      getCommunicationDiagnostics: "communication diagnostics (JSON)",
      getCommunicationDiagnosticsSummary: "communication diagnostics (text)",
      openCommunicationDiagnosticsLog: "open communication diagnostics log",
      diagnosticsDialogTitle: "SPIKE Prime communication diagnostics",
      diagnosticsCopyJson: "Copy full JSON",
      diagnosticsSaveJson: "Save JSON file",
      diagnosticsJsonCopied: "Full JSON copied to the clipboard.",
      diagnosticsManualCopy:
        "Clipboard access is unavailable. The full log is selected; press Ctrl+C (or ⌘+C) to copy.",
      diagnosticsJsonSaved: "JSON file download started.",
      diagnosticsJsonSaveFailed: "Could not save the JSON file.",
      diagnosticsDialogUnavailable:
        "The diagnostics dialog is unavailable in this environment.",
      startupProbeBlock: "run SPIKE startup probe [PROBE] in slot [SLOT]",
      startupProbe00Label: "Probe 00 — runloop only",
      startupProbe01Label: "Probe 01 — public API imports",
      startupProbe02Label: "Probe 02 — module_tunnel callback",
      startupProbeConfirmOverwrite:
        "This will clear and replace hub slot {0} with {1} ({2}), file {3}. Brickwright cannot inspect or restore the program currently in that slot. Check in the SPIKE app that this slot is safe to overwrite. The probe sends no motor, LED, or sound commands. Brickwright waits up to 7 seconds for a start notification. Probe 00 normally ends after its 2-second wait; probes that are still running after observation receive a stop request. If start is not reported, the result is indeterminate and Brickwright attempts a stop request to this slot. Continue?",
      startupProbeInvalid: "Unknown startup probe or invalid slot.",
      startupProbeFinished:
        "Probe {0}: {1}. Open Communication diagnostics (JSON) for transfer responses, notifications, elapsed time, and console output.",
      "diag.startupProbeOutcome.success": "success",
      "diag.startupProbeOutcome.failure": "failure",
      "diag.startupProbeOutcome.indeterminate": "indeterminate",
      "diag.startupProbeOutcome.running": "running",
      startupProbeExecutionFailed: "Startup probe failed: {0}",
      installHubController:
        "install / start Brickwright controller in slot [SLOT]",
      checkHubController: "check Brickwright controller response",
      controllerConfirmOverwrite:
        "This will clear and replace the program in hub slot {0}. Back it up first. Continue?",
      controllerReady:
        "Brickwright SPIKE controller is running and acknowledged.",
      controllerFailed: "Could not start the Brickwright SPIKE controller: {0}",
      controllerInvalidSlot: "Program slot must be between 0 and 19.",
      controllerInvalidMotorPair: "Choose two different motor ports.",
      controllerInvalidMoveUnit: "Choose a supported movement unit.",
      controllerPortNotMotor:
        "Port {0} is a {1}, not a motor. Motors are connected to {2}.",
      controllerPortNotMotorNoMotors:
        "Port {0} is a {1}, not a motor. No motor port is currently identified.",
      controllerPortReadingPending:
        "Device information for port {0} has not arrived yet. Check the connection and wait for a fresh port reading.",
      controllerPortDisconnected: "No device is connected to port {0}.",
      controllerPortUnknownDevice:
        "Port {0} has an unrecognized device (device ID 0x{1}), not a known motor.",
      controllerMotorTypePending:
        "Port {0} is identified as a motor, but its motor type has not arrived yet.",
      controllerMotorTypeUnknown:
        "Port {0} has an unrecognized motor type (DeviceMotor 0x{1}).",
      "portType.force": "force sensor",
      "portType.distance": "distance sensor",
      "portType.color": "color sensor",
      "portType.matrix3": "3x3 color matrix",
      "portType.unknown": "unidentified device",
      controllerInvalidDisplayOrientation:
        "Choose a supported display orientation.",
      operationFailed: "SPIKE operation failed: {0}",
      controllerNotReady:
        "Install and start the Brickwright SPIKE controller first.",
      controllerSlotNotRegistered:
        "No Brickwright controller slot is registered for this hub. In Hub details, select the slot containing Brickwright and choose Register controller slot.",
      controllerBootEvidenceRequired:
        "The hub remains connected, but the controller has not been verified in this connection. In Hub details, choose Start saved controller; use Install only for first setup.",
      controllerBootEvidenceTimeout:
        "The hub remains connected, but the controller startup callback was not observed. In Hub details, choose Start saved controller; use Install only for first setup.",
      controllerTimeout:
        "The hub controller did not acknowledge the command in time.",
      controllerStartNotificationTimeout:
        "The hub accepted ProgramFlowRequest but did not report that the program started.",
      controllerStoppedBeforeReady:
        "The Brickwright controller stopped before it completed its startup handshake.",
      hubDisconnectedBeforeControllerStart:
        "The hub disconnected before the controller start was verified ({0}).",
      hubDisconnectedAfterProgramStart:
        "The hub disconnected after the start notification and before the controller replied ({0}).",
      hubDisconnectedDuringControllerCommand:
        "The hub disconnected during a controller command ({0}).",
      controllerCommandFailed: "The hub could not execute the command",
      controllerUnsupported:
        "This SPIKE operation is not supported by the controller",
      controllerUnsupportedStopAction:
        "This motor stop action has not been verified on SPIKE 3.x",
      pythonExecutionUnsupported:
        "Raw Python is not executed by TunnelMessage. Use a supported SPIKE block or upload a Python program explicitly.",
      "diag.controller": "Hub controller",
      "diag.controllerVersion": "Controller version",
      "diag.controllerStatus.not-installed": "not installed",
      "diag.controllerStatus.installing": "installing",
      "diag.controllerStatus.starting": "starting",
      "diag.controllerStatus.ready": "ready and responding",
      "diag.controllerStatus.timeout": "response timed out",
      "diag.controllerStatus.error": "error",
      "diag.controllerStatus.disconnected": "disconnected",
      "diag.controllerStatus.not-verified": "not verified",
      "diag.controllerStatus.checking": "checking",
      "diag.controllerStatus.startup-error": "program stopped during startup",
      "diag.controllerStatus.stopped": "program stopped",
      "diag.controllerStatus.stopping": "stopping controller and program",
      "diag.controllerStatus.stop-partial": "stop partially confirmed",
      "diag.controllerStatus.stop-unconfirmed": "stop not confirmed",
      "diag.controllerOutcome.in-progress": "in progress",
      "diag.controllerOutcome.interrupted": "interrupted",
      "diag.controllerOutcome.startup-error": "startup error",
      "diag.controllerOutcome.not-verified": "not verified",
      "diag.controllerOutcome.ready": "verified ready",
      "diag.controllerOutcome.failed": "failed",
      "diag.writeStatus.pending": "pending",
      "diag.writeStatus.write-completed": "write completed",
      "diag.writeStatus.failed": "failed",
      "diag.controllerStage.waiting-info-response":
        "waiting for hub information",
      "diag.controllerStage.info-response-received": "hub information received",
      "diag.controllerStage.slot-clear-response-received":
        "slot clear response received",
      "diag.controllerStage.file-upload-accepted": "file upload accepted",
      "diag.controllerStage.transfer-chunk-acknowledged":
        "program data chunk acknowledged",
      "diag.controllerStage.program-upload-complete":
        "program transfer complete",
      "diag.controllerStage.program-flow-request-sent": "start request sent",
      "diag.controllerStage.program-flow-response-accepted":
        "start request accepted",
      "diag.controllerStage.program-start-notified":
        "program start notification received",
      "diag.controllerStage.controller-hello-acknowledged":
        "controller version response received",
      "diag.controllerStage.start-notification-timeout":
        "start notification timed out",
      "diag.controllerStage.program-stopped-before-handshake":
        "program stopped before controller response",
      "diag.lastControllerStage": "Controller installation stage",
      "diag.lastSuccessfulControllerStage": "Last successful stage",
      "diag.lastStopAttempt": "Last emergency stop",
      "diag.stopOutcome.success": "fully confirmed",
      "diag.stopOutcome.partial-failure":
        "program stopped; motor or sound stop failed",
      "diag.stopOutcome.failure": "not confirmed",
      "diag.stopOutcome.in-progress": "in progress",
      "diag.lastDisconnectOrigin": "Last disconnect origin",
      "diag.lastWrite": "Last BLE write",
      "diag.lastConsoleOutput": "Recent hub console output",
      "diag.recentEvents": "Recent communication events",
      "diag.lastWriteError": "Last BLE write error and stack",
      "diag.disconnectOrigin.gattserverdisconnected": "GATT disconnect event",
      "diag.disconnectOrigin.ble-write-exception": "BLE write exception",
      "diag.disconnectOrigin.write-precondition-failure":
        "BLE write precondition",
      "diag.disconnectOrigin.user-requested": "user requested",
      "diag.disconnectOrigin.transport-reset": "transport reset",
      "diag.connection": "Bluetooth connection",
      "diag.connected": "connected",
      "diag.disconnected": "not connected",
      "diag.firmware": "Hub OS version",
      "diag.unavailable": "not received",
      "diag.notification": "Sensor notification request",
      "diag.notification.not-requested": "not requested",
      "diag.notification.pending": "waiting for response",
      "diag.notification.acknowledged": "acknowledged",
      "diag.notification.not-acknowledged": "rejected",
      "diag.notification.timeout": "timed out",
      "diag.notification.write-error": "write failed",
      "diag.notification.not-connected": "not connected",
      "diag.notification.disconnected": "disconnected",
      "diag.notification.unknown-response-status": "unknown response",
      "diag.notification.malformed-response": "malformed response",
      "diag.notification.superseded": "superseded",
      "diag.notApplicable": "not available for this protocol",
      "diag.imuCount": "IMU notifications",
      "diag.lastImu": "Last IMU notification",
      "diag.angles": "Angles",
      "diag.pitch": "Pitch",
      "diag.roll": "Roll",
      "diag.yaw": "Yaw",
      "diag.motorPorts": "Motor ports seen in notifications",
      "diag.motorPosition": "relative position",
      "diag.motorAbsolutePosition": "absolute position",
      "diag.motorSpeed": "speed value",
      "diag.noMotorPorts": "no motor record received",
      "diag.cobsErrors": "COBS decode errors",
      "diag.unsupportedRecords": "Unsupported records",
      "diag.lastError": "Communication error summary",
      "diag.technicalDetail": "Technical detail",
      "diag.error.notAcknowledged":
        "The hub rejected the sensor notification request. Check firmware support and the selected transport.",
      "diag.error.timeout":
        "The hub did not respond to the sensor notification request in time.",
      "diag.error.disconnected":
        "The connection to the hub was lost while waiting for a response.",
      "diag.error.notConnected": "The SPIKE hub is not connected.",
      "diag.error.unknownResponse":
        "The hub returned an unrecognized response status ({0}).",
      "diag.error.cobs": "A Bluetooth frame could not be decoded ({0}).",
      "diag.error.unsupportedRecord":
        "The hub sent a notification record this extension does not support ({0}).",
      "diag.error.infoResponse":
        "The firmware information response from the hub was incomplete.",
      "diag.error.notificationHeader":
        "The sensor notification header from the hub was incomplete.",
      "diag.error.imuRecord": "The IMU data from the hub was incomplete.",
      "diag.error.motorRecord": "The motor data from the hub was incomplete.",
      "diag.error.otherRecord":
        "The {0} sensor data from the hub was incomplete.",
      "diag.error.payloadSize":
        "The sensor notification length did not match its declared size (expected {0} bytes, received {1}).",
      "diag.error.emptyMessage": "The hub sent an empty Bluetooth message.",
      "diag.error.bluetoothUnavailable":
        "Web Bluetooth is unavailable in this browser.",
      "diag.error.other":
        "A communication error occurred. See the technical detail below.",
      "diag.none": "none",
      setConnectionMode: "set connection mode to [MODE]",
      enableStreamingMode: "enable streaming mode",
      disableStreamingMode: "disable streaming mode",
      "mode.auto": "auto-detect",
      "mode.scratchlinkBle": "Scratch Link (BLE)",
      "mode.scratchlinkBt": "Scratch Link (Bluetooth Classic)",
      "mode.webBle": "Web Bluetooth",
      "mode.bridge": "local bridge",
      // Blocks carried over from the BLE extensions
      startMotor: "start motor [PORT] at [SPEED]%",
      stopMotor: "stop motor [PORT] with [ACTION]",
      motorPairMove: "start steering [STEERING] speed [SPEED]%",
      displayShowImage: "show built-in image [IMAGE]",
      setLightMatrixPixel:
        "set 3x3 light [PORT] pixel x:[X] y:[Y] brightness [BRIGHTNESS]%",
      getFaceUp: "hub face up",
      getDistanceIn: "[PORT] distance in [UNIT]",
      // Transpilation Section
      transpilationLabel: "📝 Code Generation",
      transpileProject: "transpile project to SPIKE Python",
      showCode: "show generated code",
      downloadCode: "download as .py file",
      uploadToHub: "upload code to hub via Bluetooth",
      getTranspiledCode: "transpiled code",
      // File Management Section
      fileManagementLabel: "📁 Hub File Management",
      uploadScriptToHub: "upload script [NAME] to slot [SLOT]",
      runScriptOnHub: "run script [NAME] on hub",
      renameScriptOnHub: "rename Brickwright program [OLD] to [NEW]",
      deleteScriptOnHub: "delete script [NAME] from hub",
      listScriptsOnHub: "list Brickwright-managed programs",
      stopRunningScript: "stop currently running script",
      programNotUploaded:
        "Brickwright has no program named {0} in its local slot list.",
      programNameAlreadyExists:
        "A Brickwright program named {0} already exists.",
      noRunningProgramSlot:
        "Brickwright has no confirmed running program slot to stop.",
      invalidLogFilename:
        "Use a file name of 1–40 letters, numbers, dots, underscores, or dashes.",
      fileChunkTooLarge:
        "A text character exceeds the supported file-transfer chunk size.",
      // File Management - Default Values
      scriptName: "my_program.py",
      oldScriptName: "old.py",
      newScriptName: "new.py",
      // Movement
      setMovementMotors:
        "set movement motors [PORT_A] and [PORT_B], wheel circumference [WHEEL_CIRCUMFERENCE_CM] cm",
      moveForward: "move [DIRECTION] for [VALUE] [UNIT]",
      steer: "start steering [STEERING]",
      startTank: "start tank drive left [LEFT_SPEED] right [RIGHT_SPEED]",
      setMovementSpeed: "set movement speed to [SPEED]%",
      stopMovement: "stop movement",
      // Motors
      motorRunFor: "[PORT] run [DIRECTION] for [VALUE] [UNIT]",
      motorRunToPosition: "[PORT] run to position [POSITION] degrees via [PATH]",
      motorRunToRelativePosition: "[PORT] move to relative position [POSITION] at [SPEED]% speed",
      "motorPath.shortest": "shortest path",
      "motorPath.clockwise": "clockwise",
      "motorPath.counterclockwise": "counterclockwise",
      motorStart: "[PORT] start motor [DIRECTION]",
      motorStop: "[PORT] stop motor",
      motorSetSpeed: "[PORT] set speed to [SPEED] %",
      motorStartPower: "[PORT] start motor at [POWER] % power",
      motorSetStopAction: "[PORT] set stop action to [ACTION]",
      getMotorPower: "[PORT] measured motor power",
      getRawColor255: "[PORT] RAW [CHANNEL] (0–255)",
      setMotorAcceleration: "set [PORT] motor acceleration to [ACCELERATION]",
      setMovementStopAction: "set movement motors stop action to [ACTION]",
      setMovementAcceleration: "set movement acceleration to [ACCELERATION]",
      getPosition: "[PORT] position",
      getRelativePosition: "[PORT] relative position",
      getAbsolutePosition: "[PORT] absolute position",
      getSpeed: "[PORT] speed (deg/s)",
      resetMotorPosition: "reset [PORT] motor position to [POSITION]",
      // Display
      displayText: "write [TEXT]",
      displayTextUnsupported:
        "Text display is unavailable on SPIKE 3.x. No unverified Python command was sent.",
      controllerInvalidStopMode:
        "Choose coast, brake, or hold for the stop mode.",
      controllerWheelSizeRequired:
        "Enter the actual wheel circumference in centimeters before moving by cm or inches.",
      controllerHubSoundUnavailable:
        "Hub sound-file playback is not available through the supported SPIKE 3 API.",
      controllerInvalidImage: "Choose a built-in image number from 1 to 67.",
      controllerInvalidMatrixPixel:
        "Choose a valid A–F port and pixel coordinates from 1 to 3.",
      displayImage: "turn on [MATRIX]",
      displayPattern: "display pattern [PATTERN]",
      displayClear: "turn off pixels",
      setPixel: "set pixel [X] [Y] to [BRIGHTNESS] %",
      rotateDisplay: "rotate display [ANGLE] degrees",
      setCenterButtonColor: "set center button to [COLOR]",
      // IMU
      getAngle: "[AXIS] angle",
      getGyroRate: "gyro rate [AXIS] (deg/s)",
      getFilteredGyroRate: "filtered gyro rate [AXIS] (deg/s)",
      getAcceleration: "acceleration [AXIS] (milli-g)",
      getFilteredAcceleration: "filtered acceleration [AXIS] (milli-g)",
      resetYaw: "reset yaw angle",
      presetYaw: "preset yaw to [ANGLE] degrees",
      // 3x3 Matrix
      setMatrix3x3ColorGrid:
        "set [PORT] 3x3 colors: [P1][P2][P3] [P4][P5][P6] [P7][P8][P9]",
      setMatrix3x3Custom: "set [PORT] 3x3 custom pattern [PATTERN]",
      setMatrix3x3SolidColor:
        "set [PORT] 3x3 matrix all [COLOR] brightness [BRIGHTNESS]",
      clearMatrix3x3: "clear [PORT] 3x3 matrix",
      // Gestures
      whenGesture: "when hub [GESTURE]",
      isGesture: "hub [GESTURE]?",
      getOrientation: "orientation",
      isOrientation: "detect hub face [FACE] up",
      isHubOrientation: "orientation is [FACE]",
      getGesture: "gesture",
      setYawFace: "set sensor yaw reference face to [FACE]",
      // Sound
      playHubSound: "play hub sound [SOUND]",
      playBeep: "beep [FREQUENCY] Hz for [DURATION] ms",
      playNote: "play note [NOTE] for [SECS] seconds",
      playWaveBeep: "beep [WAVEFORM] [FREQUENCY] Hz for [DURATION] ms",
      setVolume: "set volume to [VOLUME]%",
      stopSound: "stop all sounds",
      // Status
      getBatteryLevel: "battery level %",
      getBatteryTemperature: "battery temperature",
      getHubTemperature: "hub temperature",
      getHubCurrent: "hub current (mA)",
      getHubVoltage: "hub voltage (mV)",
      // Timer
      getTimer: "timer",
      resetTimer: "reset timer",
      // Sensors
      getDistance: "[PORT] distance",
      setDistanceLights: "set [PORT] distance lights [TL] [TR] [BL] [BR]",
      getColor: "[PORT] color",
      getReflection: "[PORT] reflection",
      isReflectionCompared: "[PORT] reflection [OPERATOR] [THRESHOLD]%",
      getAmbientLight: "[PORT] ambient light",
      getColorRGB: "[PORT] raw [CHANNEL]",
      isDistanceCompared: "[PORT] distance [RELATION] than [DISTANCE] [UNIT]",
      getForce: "[PORT] force",
      isForceSensorPressed: "[PORT] force sensor pressed?",
      whenColor: "when [PORT] sees [COLOR]",
      isColor: "[PORT] sees [COLOR]?",
      whenForceSensor: "when [PORT] is [STATE]",
      // Buttons
      isButtonPressed: "[BUTTON] button pressed?",
      whenButtonPressed: "when [BUTTON] button pressed",
      // File System
      writeLogFile: "append [TEXT] to log file [FILENAME]",
      readLogFile: "read log file [FILENAME]",
      deleteLogFile: "delete file [FILENAME]",
      listFiles: "list files",
      // Python
      runReplCommand: "run Python REPL: [CODE]",
      getReplOutput: "REPL output",
      clearReplOutput: "clear REPL output",
      getReplHistory: "REPL command [INDEX]",
      runPythonCommand: "run Python: [CODE]",
      runHubCommand: "run hub command: [CODE]",
      exitScript: "exit Python script",
      // Messages
      codeGenerated:
        "Code generated! Use 'show code' or 'download code' to view.",
      noCodeGenerated: "No code generated yet!",
      generateFirst: "Generate code first!",
      notConnected: "Not connected to SPIKE Prime hub!",
      uploadFailed: "Upload failed",
      uploadSuccess: "Uploaded successfully!",
      uploadScriptSuccess:
        'Uploaded {0} to the hub!\n\nUse the "run script" block to execute it.',
      uploadScriptFailed: "Upload failed: {0}",
      runScriptFailed: "Failed to run script: {0}",
      renameScriptSuccess: "Renamed {0} to {1}.",
      renameScriptFailed: "Rename failed: {0}",
      deleteScriptSuccess: "Deleted {0}.",
      deleteScriptFailed: "Delete failed: {0}",
      checkReplOutput: "Check the REPL output block.",
      downloaded: "Downloaded",
      generatedCode: "Generated SPIKE Python Code",
      close: "Close",
      uploadInstructions:
        "To upload to SPIKE Prime:\n1. Save project as .llsp file\n2. Open in SPIKE Prime app\n3. Upload to hub\n\nOr use Bluetooth file transfer if available.",
      confirmDelete: "Delete {0} from hub?",
    },
    ja: {
      extensionName: "LEGO SPIKE",
      connectionLabel: "🔌 接続",
      connectHub: "ハブに接続",
      connectHubAt: "ブリッジに接続 [URL]",
      disconnectHub: "切断",
      isConnected: "接続中？",
      getHubType: "ハブの種類",
      getFirmwareVersion: "ハブのファームウェアバージョン",
      getConnectionMode: "接続モード",
      getCommunicationDiagnostics: "通信診断（JSON）",
      getCommunicationDiagnosticsSummary: "通信診断（表示用）",
      openCommunicationDiagnosticsLog: "通信診断ログを開く",
      diagnosticsDialogTitle: "SPIKE Prime 通信診断ログ",
      diagnosticsCopyJson: "JSON全文をコピー",
      diagnosticsSaveJson: "JSONファイルを保存",
      diagnosticsJsonCopied: "JSON全文をクリップボードにコピーしました。",
      diagnosticsManualCopy:
        "クリップボードを使えません。ログ全文を選択しました。Ctrl+C（Macでは⌘+C）でコピーしてください。",
      diagnosticsJsonSaved: "JSONファイルのダウンロードを開始しました。",
      diagnosticsJsonSaveFailed: "JSONファイルを保存できませんでした。",
      diagnosticsDialogUnavailable:
        "この環境では通信診断ダイアログを表示できません。",
      startupProbeBlock: "SPIKE起動プローブ[PROBE]をスロット[SLOT]で実行",
      startupProbe00Label: "プローブ00 — runloopのみ",
      startupProbe01Label: "プローブ01 — 公開APIのimport",
      startupProbe02Label: "プローブ02 — module_tunnelの登録",
      startupProbeConfirmOverwrite:
        "ハブのスロット{0}を消去し、{1}（{2}、ファイル名 {3}）で置き換えます。Brickwrightから現在のスロット内容を確認・復元することはできません。SPIKEアプリで上書きしてよいスロットか確認してください。このプローブはモーター・LED・音を操作しません。起動通知を最大7秒待ちます。プローブ00は通常2秒の待機後に終了します。観測後も動作中のプローブには停止要求を送ります。起動通知が届かない場合は判定不能と記録し、指定スロットへ停止要求を試みます。続けますか？",
      startupProbeInvalid: "プローブまたはスロット番号が正しくありません。",
      startupProbeFinished:
        "プローブ{0}の判定: {1}。転送応答・通知・経過時間・コンソール出力は「通信診断（JSON）」で確認できます。",
      "diag.startupProbeOutcome.success": "成功",
      "diag.startupProbeOutcome.failure": "失敗",
      "diag.startupProbeOutcome.indeterminate": "判定不能",
      "diag.startupProbeOutcome.running": "実行中",
      startupProbeExecutionFailed: "起動プローブに失敗しました: {0}",
      installHubController:
        "スロット [SLOT] にBrickwright制御プログラムを転送して起動",
      checkHubController: "Brickwright制御プログラムの応答を確認",
      controllerConfirmOverwrite:
        "ハブのスロット{0}にあるプログラムを消去して置き換えます。先にバックアップしてください。続けますか？",
      controllerReady:
        "Brickwright SPIKE制御プログラムが起動し、応答しました。",
      controllerFailed:
        "Brickwright SPIKE制御プログラムを起動できませんでした: {0}",
      controllerInvalidSlot: "プログラムスロットは0〜19で指定してください。",
      controllerInvalidMotorPair: "異なる2つのモーターポートを選んでください。",
      controllerInvalidMoveUnit: "対応している移動単位を選んでください。",
      controllerPortNotMotor: "{0}は{1}です。モーターは{2}に接続されています。",
      controllerPortNotMotorNoMotors:
        "{0}は{1}です。モーターの接続先は確認できていません。",
      controllerPortReadingPending:
        "ポート{0}の機器情報はまだ届いていません。接続を確認し、新しいポート情報が届いてから再実行してください。",
      controllerPortDisconnected: "ポート{0}に機器が接続されていません。",
      controllerPortUnknownDevice:
        "ポート{0}の機器ID（0x{1}）は未対応のため、モーターとして扱えません。",
      controllerMotorTypePending:
        "ポート{0}はモーターとして検出されていますが、機種情報をまだ受信していません。",
      controllerMotorTypeUnknown:
        "ポート{0}のモーター機種ID（DeviceMotor 0x{1}）には対応していません。",
      "portType.force": "フォースセンサー",
      "portType.distance": "距離センサー",
      "portType.color": "カラーセンサー",
      "portType.matrix3": "3×3カラーライトマトリクス",
      "portType.unknown": "種類を判別できない機器",
      controllerInvalidDisplayOrientation:
        "対応している表示の向きを選んでください。",
      operationFailed: "SPIKEの操作に失敗しました: {0}",
      controllerNotReady:
        "先にBrickwright SPIKE制御プログラムを転送して起動してください。",
      controllerSlotNotRegistered:
        "このハブにはBrickwright制御プログラムの保存先が登録されていません。ハブの詳細でBrickwrightが入っているスロットを選び、「制御スロットを登録」を実行してください。",
      controllerBootEvidenceRequired:
        "ハブの接続は維持されていますが、この接続中に制御プログラムの起動を確認できていません。ハブの詳細から「保存済み制御プログラムを起動」を選んでください。初回のみ「インストール」を使います。",
      controllerBootEvidenceTimeout:
        "ハブの接続は維持されていますが、制御プログラムの起動処理を確認できませんでした。ハブの詳細から「保存済み制御プログラムを起動」を選んでください。初回のみ「インストール」を使います。",
      controllerTimeout: "制御プログラムから時間内に応答がありませんでした。",
      controllerStartNotificationTimeout:
        "ProgramFlowRequestは受理されましたが、プログラム起動通知が届きませんでした。",
      controllerStoppedBeforeReady:
        "Brickwright制御プログラムは、起動確認を完了する前に停止しました。",
      hubDisconnectedBeforeControllerStart:
        "制御プログラムの起動確認前にハブとの接続が切れました（{0}）。",
      hubDisconnectedAfterProgramStart:
        "起動通知の後、制御プログラムの応答前にハブとの接続が切れました（{0}）。",
      hubDisconnectedDuringControllerCommand:
        "制御プログラムへの命令中にハブとの接続が切れました（{0}）。",
      controllerCommandFailed: "ハブが命令を実行できませんでした",
      controllerUnsupported: "このSPIKE命令は制御プログラムで未対応です",
      controllerUnsupportedStopAction:
        "SPIKE 3.xでは、このモーター停止方法は未検証です。",
      pythonExecutionUnsupported:
        "TunnelMessageはPythonを実行しません。対応するSPIKEブロックを使うか、Pythonプログラムを明示的に転送してください。",
      "diag.controller": "ハブ制御プログラム",
      "diag.controllerVersion": "制御プログラムのバージョン",
      "diag.controllerStatus.not-installed": "未転送",
      "diag.controllerStatus.installing": "転送中",
      "diag.controllerStatus.starting": "起動中",
      "diag.controllerStatus.ready": "応答あり・動作中",
      "diag.controllerStatus.timeout": "応答タイムアウト",
      "diag.controllerStatus.error": "エラー",
      "diag.controllerStatus.disconnected": "切断済み",
      "diag.controllerStatus.not-verified": "未確認",
      "diag.controllerStatus.checking": "応答確認中",
      "diag.controllerStatus.startup-error": "起動中にプログラムが停止",
      "diag.controllerStatus.stopped": "プログラム停止",
      "diag.controllerStatus.stopping": "制御プログラムとPythonを停止中",
      "diag.controllerStatus.stop-partial": "一部の停止だけを確認",
      "diag.controllerStatus.stop-unconfirmed": "停止を確認できません",
      "diag.controllerOutcome.in-progress": "処理中",
      "diag.controllerOutcome.interrupted": "中断",
      "diag.controllerOutcome.startup-error": "起動エラー",
      "diag.controllerOutcome.not-verified": "未確認",
      "diag.controllerOutcome.ready": "応答確認済み",
      "diag.controllerOutcome.failed": "失敗",
      "diag.writeStatus.pending": "送信中",
      "diag.writeStatus.write-completed": "書き込み完了",
      "diag.writeStatus.failed": "失敗",
      "diag.controllerStage.waiting-info-response": "ハブ情報の応答待ち",
      "diag.controllerStage.info-response-received": "ハブ情報を受信",
      "diag.controllerStage.slot-clear-response-received":
        "スロット消去の応答を受信",
      "diag.controllerStage.file-upload-accepted": "ファイル転送を受理",
      "diag.controllerStage.transfer-chunk-acknowledged":
        "プログラムデータのチャンクに応答",
      "diag.controllerStage.program-upload-complete": "プログラム転送完了",
      "diag.controllerStage.program-flow-request-sent": "起動要求を送信",
      "diag.controllerStage.program-flow-response-accepted": "起動要求を受理",
      "diag.controllerStage.program-start-notified": "プログラム起動通知を受信",
      "diag.controllerStage.controller-hello-acknowledged":
        "制御プログラムの応答を受信",
      "diag.controllerStage.start-notification-timeout":
        "起動通知がタイムアウト",
      "diag.controllerStage.program-stopped-before-handshake":
        "応答前にプログラムが停止",
      "diag.lastControllerStage": "制御プログラムの起動段階",
      "diag.lastSuccessfulControllerStage": "最後に成功した段階",
      "diag.lastStopAttempt": "最後の緊急停止",
      "diag.stopOutcome.success": "停止を確認済み",
      "diag.stopOutcome.partial-failure":
        "Python停止済み・モーターまたは音の停止に失敗",
      "diag.stopOutcome.failure": "停止を確認できません",
      "diag.stopOutcome.in-progress": "処理中",
      "diag.lastDisconnectOrigin": "最後の切断元",
      "diag.lastWrite": "最後のBLE書き込み",
      "diag.lastConsoleOutput": "ハブの直近のコンソール出力",
      "diag.recentEvents": "直近の通信イベント",
      "diag.lastWriteError": "最後のBLE書き込みエラーとスタック",
      "diag.disconnectOrigin.gattserverdisconnected": "GATT切断イベント",
      "diag.disconnectOrigin.ble-write-exception": "BLE書き込み例外",
      "diag.disconnectOrigin.write-precondition-failure":
        "BLE書き込み前提条件エラー",
      "diag.disconnectOrigin.user-requested": "ユーザー操作",
      "diag.disconnectOrigin.transport-reset": "通信経路のリセット",
      "diag.connection": "Bluetooth 接続",
      "diag.connected": "接続中",
      "diag.disconnected": "未接続",
      "diag.firmware": "Hub OS バージョン",
      "diag.unavailable": "未受信",
      "diag.notification": "センサー通知要求",
      "diag.notification.not-requested": "未要求",
      "diag.notification.pending": "応答待ち",
      "diag.notification.acknowledged": "応答あり",
      "diag.notification.not-acknowledged": "拒否",
      "diag.notification.timeout": "タイムアウト",
      "diag.notification.write-error": "送信失敗",
      "diag.notification.not-connected": "未接続",
      "diag.notification.disconnected": "切断済み",
      "diag.notification.unknown-response-status": "不明な応答",
      "diag.notification.malformed-response": "不正な応答",
      "diag.notification.superseded": "新しい要求に置換",
      "diag.notApplicable": "この通信方式では対象外",
      "diag.imuCount": "IMU通知件数",
      "diag.lastImu": "最終IMU通知",
      "diag.angles": "角度",
      "diag.pitch": "Pitch",
      "diag.roll": "Roll",
      "diag.yaw": "Yaw",
      "diag.motorPorts": "通知で検出したモーターポート",
      "diag.motorPosition": "相対位置",
      "diag.motorAbsolutePosition": "絶対位置",
      "diag.motorSpeed": "速度値",
      "diag.noMotorPorts": "モーター通知は未受信",
      "diag.cobsErrors": "COBS解析エラー",
      "diag.unsupportedRecords": "未対応レコード",
      "diag.lastError": "通信エラーの概要",
      "diag.technicalDetail": "技術詳細",
      "diag.error.notAcknowledged":
        "ハブがセンサー通知要求を受け付けませんでした。ファームウェアの対応状況と接続方式を確認してください。",
      "diag.error.timeout":
        "センサー通知要求に対するハブの応答が時間内にありませんでした。",
      "diag.error.disconnected":
        "応答を待っている間にハブとの接続が切れました。",
      "diag.error.notConnected": "SPIKEハブに接続されていません。",
      "diag.error.unknownResponse":
        "ハブから未対応の応答状態（{0}）が返されました。",
      "diag.error.cobs": "Bluetoothフレームを解析できませんでした（{0}）。",
      "diag.error.unsupportedRecord":
        "この拡張機能が未対応の通知レコード（{0}）をハブから受信しました。",
      "diag.error.infoResponse":
        "ハブから受信したファームウェア情報が途中で途切れています。",
      "diag.error.notificationHeader":
        "ハブから受信したセンサー通知のヘッダーが途中で途切れています。",
      "diag.error.imuRecord":
        "ハブから受信したIMUデータが途中で途切れています。",
      "diag.error.motorRecord":
        "ハブから受信したモーターデータが途中で途切れています。",
      "diag.error.otherRecord":
        "ハブから受信した{0}センサーのデータが途中で途切れています。",
      "diag.error.payloadSize":
        "センサー通知の長さが申告されたサイズと一致しません（申告値 {0} バイト、受信値 {1} バイト）。",
      "diag.error.emptyMessage":
        "ハブから空のBluetoothメッセージを受信しました。",
      "diag.error.bluetoothUnavailable":
        "このブラウザーではWeb Bluetoothを利用できません。",
      "diag.error.other":
        "通信エラーが発生しました。詳しい内容は下の技術詳細を確認してください。",
      "diag.none": "なし",
      setConnectionMode: "接続モードを [MODE] にする",
      enableStreamingMode: "センサー通知を有効にする",
      disableStreamingMode: "センサー通知を無効にする",
      "mode.auto": "自動検出",
      "mode.scratchlinkBle": "Scratch Link（BLE）",
      "mode.scratchlinkBt": "Scratch Link（Bluetooth Classic）",
      "mode.webBle": "Web Bluetooth",
      "mode.bridge": "ローカルブリッジ",
      displayText: "ハブに [TEXT] と表示する",
      displayTextUnsupported:
        "SPIKE 3.xでは文字表示を利用できません。未検証のPython命令は送信しませんでした。",
      startMotor: "モーター [PORT] を [SPEED]% の回転速度で動かす",
      stopMotor: "モーター [PORT] を [ACTION] で止める",
      motorPairMove: "ステアリング [STEERING]、速さ [SPEED]% で動かす",
      displayShowImage: "ハブのLEDライトマトリクスに画像 [IMAGE] を表示する",
      setLightMatrixPixel:
        "[PORT] のカラー・ライトマトリクスの x:[X] y:[Y] を明るさ [BRIGHTNESS]% にする",
      getFaceUp: "ハブの上向き面",
      getDistanceIn: "[PORT] 距離 [UNIT]",
      transpilationLabel: "📝 コード生成",
      transpileProject: "プロジェクトをSPIKE Pythonコードに変換する",
      showCode: "生成したコードを表示する",
      downloadCode: "Pythonファイル（.py）としてダウンロードする",
      uploadToHub: "Bluetoothでコードをハブに送信する",
      getTranspiledCode: "変換後のコード",
      fileManagementLabel: "📁 ハブ内のファイル",
      uploadScriptToHub: "スクリプト [NAME] をスロット [SLOT] に転送する",
      runScriptOnHub: "ハブ上のスクリプト [NAME] を実行する",
      renameScriptOnHub: "Brickwrightのプログラム名 [OLD] を [NEW] に変更する",
      deleteScriptOnHub: "Brickwrightのプログラム [NAME] をハブから削除する",
      listScriptsOnHub: "Brickwrightが管理するプログラムの一覧",
      stopRunningScript: "実行中のスクリプトを停止する",
      programNotUploaded:
        "Brickwrightの一覧に「{0}」がありません。先にプログラムを転送してください。",
      programNameAlreadyExists:
        "「{0}」という名前のプログラムはすでにあります。",
      noRunningProgramSlot:
        "停止対象として確認できた実行中スロットがありません。",
      invalidLogFilename:
        "ファイル名には英数字、ピリオド、アンダースコア、ハイフンを使ってください（1〜40文字）。",
      fileChunkTooLarge: "1文字がファイル転送の上限を超えています。",
      scriptName: "my_program.py",
      oldScriptName: "old.py",
      newScriptName: "new.py",
      setMovementMotors:
        "移動用モーターを [PORT_A] と [PORT_B]、車輪の周長を [WHEEL_CIRCUMFERENCE_CM] cm に設定する",
      controllerInvalidStopMode:
        "停止方法は「空転」「ブレーキ」「保持」から選んでください。",
      controllerWheelSizeRequired:
        "cmまたはインチで移動する前に、実際の車輪の周長をcmで入力してください。",
      controllerHubSoundUnavailable:
        "SPIKE 3でハブの音声ファイルを再生するAPIは確認できていません。",
      controllerInvalidImage: "画像番号は1〜67から選んでください。",
      controllerInvalidMatrixPixel:
        "ポートA〜Fと、1〜3のピクセル座標を指定してください。",
      moveForward: "[DIRECTION] に [VALUE] [UNIT] 進む",
      steer: "ステアリング [STEERING] で動かす",
      startTank: "[LEFT_SPEED] [RIGHT_SPEED] %のスピードで移動開始する",
      setMovementSpeed: "移動速度を [SPEED]% に設定する",
      stopMovement: "移動を停止する",
      motorRunFor: "[PORT] のモーターを [DIRECTION] に [VALUE] [UNIT] 動かす",
      motorRunToPosition: "[PORT] のモーターを [PATH] で位置 [POSITION] 度まで動かす",
      motorRunToRelativePosition: "[PORT] 速度 [SPEED] % で相対位置 [POSITION] に移動",
      "motorPath.shortest": "最短経路",
      "motorPath.clockwise": "時計回り",
      "motorPath.counterclockwise": "反時計回り",
      motorStart: "[PORT] のモーターを [DIRECTION] に回転させる",
      motorStop: "[PORT] のモーターを停止する",
      motorSetSpeed: "[PORT] のスピードを [SPEED] % にする",
      motorStartPower: "[PORT] モーターを [POWER] のパワーで動かす",
      motorSetStopAction: "[PORT] モーターを停止時 [ACTION] に設定",
      getMotorPower: "[PORT] のパワー",
      getRawColor255: "[PORT] RAW [CHANNEL] (0〜255)",
      setMotorAcceleration: "[PORT] 加速度を [ACCELERATION] に設定",
      setMovementStopAction: "移動モーターを停止時 [ACTION] に設定",
      setMovementAcceleration: "移動加速度を [ACCELERATION] に設定",
      getPosition: "[PORT] 位置",
      getRelativePosition: "[PORT] 相対位置",
      getAbsolutePosition: "[PORT] 絶対角度",
      getSpeed: "[PORT] モーターの回転速度（度/秒）",
      resetMotorPosition: "[PORT] モーターの角度を [POSITION] 度に設定する",
      displayImage: "ハブのLEDライトマトリクスに [MATRIX] を表示する",
      displayPattern:
        "ハブのLEDライトマトリクスにパターン [PATTERN] を表示する",
      displayClear: "ハブのLEDライトマトリクスを消灯する",
      setPixel:
        "ハブのLEDライトマトリクスの x:[X] y:[Y] を明るさ [BRIGHTNESS]% にする",
      rotateDisplay: "ハブのLEDライトマトリクスを [ANGLE] 度回転する",
      setCenterButtonColor: "ハブ中央のボタンを [COLOR] に光らせる",
      getAngle: "[AXIS] 角",
      getGyroRate: "[AXIS] のジャイロ角速度（度/秒）",
      getFilteredGyroRate: "[AXIS] のフィルター済みジャイロ角速度（度/秒）",
      getAcceleration: "[AXIS] の加速度（ミリg）",
      getFilteredAcceleration: "[AXIS] のフィルター済み加速度（ミリg）",
      resetYaw: "ヨー角を0に設定",
      presetYaw: "Yaw角を [ANGLE] 度に設定する",
      setMatrix3x3ColorGrid:
        "[PORT] のカラー・ライトマトリクスを色設定する：[P1][P2][P3] [P4][P5][P6] [P7][P8][P9]",
      setMatrix3x3Custom:
        "[PORT] のカラー・ライトマトリクスにパターン [PATTERN] を表示する",
      setMatrix3x3SolidColor:
        "[PORT] のカラー・ライトマトリクスを [COLOR]、明るさ [BRIGHTNESS] にする",
      clearMatrix3x3: "[PORT] のカラー・ライトマトリクスを消灯する",
      whenGesture: "ハブが [GESTURE] したとき",
      isGesture: "ハブは [GESTURE] していますか？",
      getOrientation: "向き",
      isOrientation: "ハブの [FACE] の向きを検知する",
      isHubOrientation: "向きが [FACE]",
      getGesture: "ジェスチャー",
      setYawFace: "センサーの向きを [FACE] に設定",
      playHubSound: "ハブのサウンド [SOUND] を再生する",
      playBeep: "[FREQUENCY] Hz の音を [DURATION] ms 鳴らす",
      playNote: "音符 [NOTE] を [SECS] 秒鳴らす",
      playWaveBeep:
        "[WAVEFORM] 波形の [FREQUENCY] Hz の音を [DURATION] ms 鳴らす",
      setVolume: "音量を [VOLUME] % にする",
      stopSound: "すべての音を止める",
      getBatteryLevel: "バッテリー残量（%）",
      getBatteryTemperature: "バッテリーの温度",
      getHubTemperature: "ハブの温度",
      getHubCurrent: "ハブの電流（mA）",
      getHubVoltage: "ハブの電圧（mV）",
      getTimer: "タイマー",
      resetTimer: "タイマーリセット",
      getDistance: "[PORT] の距離",
      setDistanceLights:
        "[PORT] の距離センサーのライトを [TL] [TR] [BL] [BR] に設定する",
      getColor: "[PORT] の色",
      getReflection: "[PORT] の反射光",
      isReflectionCompared: "[PORT] の反射光が [OPERATOR] [THRESHOLD] %",
      getAmbientLight: "[PORT] の周囲の明るさ",
      getColorRGB: "[PORT] RAW [CHANNEL]",
      isDistanceCompared: "[PORT] の距離が [DISTANCE] [UNIT] より [RELATION]",
      getForce: "[PORT] 圧力 [UNIT]",
      isForceSensorPressed: "[PORT] が [STATE]",
      whenColor: "[PORT] が [COLOR] を検出したとき",
      isColor: "[PORT] 色が [COLOR]",
      whenForceSensor: "[PORT] が [STATE] のとき",
      isButtonPressed: "[BUTTON] ボタンが [STATE]",
      whenButtonPressed: "[BUTTON] ボタンが押されたとき",
      writeLogFile: "[TEXT] をログファイル [FILENAME] に追加する",
      readLogFile: "ログファイル [FILENAME] を読み込む",
      deleteLogFile: "ファイル [FILENAME] を削除する",
      listFiles: "ファイル一覧を表示する",
      runReplCommand: "Python REPLで実行：[CODE]",
      getReplOutput: "REPLの出力",
      clearReplOutput: "REPLの出力を消去する",
      getReplHistory: "REPLの [INDEX] 番目のコマンド",
      runPythonCommand: "Pythonを実行：[CODE]",
      runHubCommand: "ハブのコマンドを実行：[CODE]",
      exitScript: "Pythonスクリプトを終了する",
      noCodeGenerated: "コードはまだ生成されていません。",
      generateFirst: "先にコードを生成してください。",
      notConnected: "SPIKE Primeハブに接続されていません。",
      uploadFailed: "送信に失敗しました。",
      uploadSuccess: "送信しました。",
      codeGenerated:
        "コードを生成しました。「生成したコードを表示する」または「Pythonファイルとしてダウンロードする」から確認できます。",
      uploadScriptSuccess:
        "{0} をハブに送信しました。\n\n実行するには「スクリプトを実行」ブロックを使ってください。",
      uploadScriptFailed: "送信に失敗しました：{0}",
      runScriptFailed: "スクリプトを実行できませんでした：{0}",
      renameScriptSuccess: "ファイル名を {0} から {1} に変更しました。",
      renameScriptFailed: "名前の変更に失敗しました：{0}",
      deleteScriptSuccess: "{0} を削除しました。",
      deleteScriptFailed: "削除に失敗しました：{0}",
      checkReplOutput: "REPLの出力ブロックを確認してください。",
      downloaded: "ダウンロードしました。",
      generatedCode: "生成したSPIKE Pythonコード",
      close: "閉じる",
      uploadInstructions:
        "SPIKE Primeにコードを転送する方法：\n1. プロジェクトを .llsp ファイルとして保存します。\n2. SPIKEアプリでファイルを開きます。\n3. ハブにプログラムを転送します。\n\n利用できる場合は、Bluetoothでファイルを転送する方法もあります。",
      confirmDelete: "ハブから {0} を削除しますか？",
    },
    de: {
      // Verbindung & Modi
      connectionLabel: "🔌 Verbindung",
      connectHub: "mit Hub verbinden",
      connectHubAt: "mit Bridge verbinden unter [URL]",
      disconnectHub: "Verbindung trennen",
      isConnected: "verbunden?",
      getHubType: "Hub-Typ",
      getFirmwareVersion: "Hub-Firmware-Version",
      getConnectionMode: "Verbindungsmodus",
      getCommunicationDiagnostics: "Kommunikationsdiagnose (JSON)",
      setConnectionMode: "Verbindungsmodus auf [MODE] setzen",
      enableStreamingMode: "Streaming-Modus einschalten",
      disableStreamingMode: "Streaming-Modus ausschalten",
      "mode.auto": "automatisch erkennen",
      "mode.scratchlinkBle": "Scratch Link (BLE)",
      "mode.scratchlinkBt": "Scratch Link (Bluetooth Classic)",
      "mode.webBle": "Web Bluetooth",
      "mode.bridge": "lokale Bridge",
      startMotor: "Motor [PORT] mit [SPEED]% starten",
      stopMotor: "Motor [PORT] mit [ACTION] stoppen",
      motorPairMove: "Lenkung [STEERING] mit Tempo [SPEED]% starten",
      displayShowImage: "eingebautes Bild [IMAGE] anzeigen",
      setLightMatrixPixel:
        "Setze 3x3-Matrix [PORT] Pixel x:[X] y:[Y] Helligkeit [BRIGHTNESS]%",
      getFaceUp: "Hub-Oberseite",
      getDistanceIn: "[PORT] Abstand in [UNIT]",
      extensionName: "LEGO SPIKE",
      // Transpilation Section
      transpilationLabel: "📝 Code-Generierung",
      transpileProject: "Projekt zu SPIKE Python transpilieren",
      showCode: "generierten Code anzeigen",
      downloadCode: "als .py Datei herunterladen",
      uploadToHub: "Code via Bluetooth zum Hub hochladen",
      getTranspiledCode: "transpilierter Code",

      // File Management Section
      fileManagementLabel: "📁 Hub-Dateiverwaltung",
      uploadScriptToHub: "Skript als [NAME] zum Hub hochladen",
      runScriptOnHub: "Skript [NAME] auf Hub ausführen",
      renameScriptOnHub: "Brickwright-Programm [OLD] in [NEW] umbenennen",
      deleteScriptOnHub: "Skript [NAME] vom Hub löschen",
      listScriptsOnHub: "Brickwright-Programme auflisten",
      stopRunningScript: "laufendes Skript stoppen",
      programNotUploaded:
        "In der lokalen Brickwright-Liste gibt es kein Programm namens {0}.",
      programNameAlreadyExists:
        "Ein Brickwright-Programm namens {0} ist bereits vorhanden.",
      noRunningProgramSlot:
        "Es wurde kein bestätigter Programmslot zum Stoppen gefunden.",
      invalidLogFilename:
        "Der Dateiname darf 1–40 Buchstaben, Zahlen, Punkte, Unterstriche und Bindestriche enthalten.",
      fileChunkTooLarge:
        "Ein Zeichen überschreitet die unterstützte Dateitransfergröße.",

      // Movement
      setMovementMotors: "setze Bewegungsmotoren [PORT_A] und [PORT_B]",
      moveForward: "bewege [DIRECTION] für [VALUE] [UNIT]",
      steer: "starte Lenkung [STEERING]",
      startTank: "starte Kettenantrieb links [LEFT_SPEED] rechts [RIGHT_SPEED]",
      setMovementSpeed: "setze Bewegungsgeschwindigkeit auf [SPEED]%",
      stopMovement: "stoppe Bewegung",
      // Motors
      motorRunFor: "[PORT] läuft [DIRECTION] für [VALUE] [UNIT]",
      motorRunToPosition: "[PORT] läuft auf [PATH] zu Position [POSITION] Grad",
      motorRunToRelativePosition: "[PORT] auf relative Position [POSITION] mit [SPEED]% Geschwindigkeit bewegen",
      "motorPath.shortest": "kürzestem Weg",
      "motorPath.clockwise": "Uhrzeigersinn",
      "motorPath.counterclockwise": "Gegenuhrzeigersinn",
      motorStart: "[PORT] starte Motor [DIRECTION]",
      motorStop: "[PORT] stoppe Motor",
      motorSetSpeed: "[PORT] setze Geschwindigkeit auf [SPEED] %",
      motorStartPower: "[PORT] starte Motor mit [POWER] % Leistung",
      motorSetStopAction: "[PORT] setze Stopp-Aktion auf [ACTION]",
      getMotorPower: "[PORT] gemessene Motorleistung",
      getRawColor255: "[PORT] RAW [CHANNEL] (0–255)",
      setMotorAcceleration: "Beschleunigung von Motor [PORT] auf [ACCELERATION] setzen",
      setMovementStopAction: "Stopp-Aktion der Bewegungsmotoren auf [ACTION] setzen",
      setMovementAcceleration: "Bewegungsbeschleunigung auf [ACCELERATION] setzen",
      getPosition: "[PORT] Position",
      getRelativePosition: "[PORT] relative Position",
      getAbsolutePosition: "[PORT] absolute Position",
      getSpeed: "[PORT] Geschwindigkeit (Grad/s)",
      resetMotorPosition: "setze [PORT] Motorposition auf [POSITION] zurück",
      // Display
      displayText: "schreibe [TEXT]",
      displayImage: "schalte [MATRIX] ein",
      displayPattern: "zeige Muster [PATTERN]",
      displayClear: "schalte Pixel aus",
      setPixel: "setze Pixel [X] [Y] auf [BRIGHTNESS] %",
      rotateDisplay: "drehe Display um [ANGLE] Grad",
      setCenterButtonColor: "setze mittlere Taste auf [COLOR]",
      // IMU
      getAngle: "[AXIS] Winkel",
      getGyroRate: "Gyro-Rate [AXIS] (Grad/s)",
      getFilteredGyroRate: "gefilterte Gyro-Rate [AXIS] (Grad/s)",
      getAcceleration: "Beschleunigung [AXIS] (Milli-g)",
      getFilteredAcceleration: "gefilterte Beschleunigung [AXIS] (Milli-g)",
      resetYaw: "setze Gier-Winkel zurück",
      presetYaw: "setze Gier-Winkel auf [ANGLE] Grad",
      // 3x3 Matrix
      setMatrix3x3ColorGrid:
        "setze [PORT] 3x3 Farben: [P1][P2][P3] [P4][P5][P6] [P7][P8][P9]",
      setMatrix3x3Custom: "setze [PORT] 3x3 eigenes Muster [PATTERN]",
      setMatrix3x3SolidColor:
        "setze [PORT] 3x3 Matrix alle [COLOR] Helligkeit [BRIGHTNESS]",
      clearMatrix3x3: "lösche [PORT] 3x3 Matrix",
      // Gestures
      whenGesture: "wenn Hub [GESTURE]",
      isGesture: "Hub [GESTURE]?",
      getOrientation: "Ausrichtung",
      isOrientation: "Hub-Seite [FACE] nach oben erkennen",
      isHubOrientation: "Ausrichtung ist [FACE]",
      getGesture: "Geste",
      setYawFace: "Sensor-Bezug für Gierwinkel auf [FACE] setzen",
      // Sound
      playHubSound: "spiele Hub-Sound [SOUND]",
      playBeep: "Piep [FREQUENCY] Hz für [DURATION] ms",
      playNote: "spiele Note [NOTE] für [SECS] Sekunden",
      playWaveBeep: "Piep [WAVEFORM] [FREQUENCY] Hz für [DURATION] ms",
      setVolume: "setze Lautstärke auf [VOLUME]%",
      stopSound: "stoppe alle Töne",
      // Status
      getBatteryLevel: "Batteriestand %",
      getBatteryTemperature: "Batterietemperatur",
      getHubTemperature: "Hub-Temperatur",
      getHubCurrent: "Hub-Strom (mA)",
      getHubVoltage: "Hub-Spannung (mV)",
      // Timer
      getTimer: "Timer",
      resetTimer: "setze Timer zurück",
      // Sensors
      getDistance: "[PORT] Abstand",
      setDistanceLights: "setze [PORT] Abstandslichter [TL] [TR] [BL] [BR]",
      getColor: "[PORT] Farbe",
      getReflection: "[PORT] Reflexion",
      isReflectionCompared: "[PORT] Reflexion [OPERATOR] [THRESHOLD]%",
      getAmbientLight: "[PORT] Umgebungslicht",
      getColorRGB: "[PORT] RAW [CHANNEL]",
      isDistanceCompared: "[PORT] Abstand [RELATION] als [DISTANCE] [UNIT]",
      getForce: "[PORT] Druck [UNIT]",
      isForceSensorPressed: "[PORT] [STATE]",
      whenColor: "wenn [PORT] sieht [COLOR]",
      isColor: "[PORT] sieht [COLOR]?",
      whenForceSensor: "wenn [PORT] ist [STATE]",
      // Buttons
      isButtonPressed: "[BUTTON] Taste gedrückt?",
      whenButtonPressed: "wenn [BUTTON] Taste gedrückt",
      // File System
      writeLogFile: "füge [TEXT] zu Log-Datei [FILENAME] hinzu",
      readLogFile: "lese Log-Datei [FILENAME]",
      deleteLogFile: "lösche Datei [FILENAME]",
      listFiles: "liste Dateien auf",
      // Python
      runReplCommand: "führe Python REPL aus: [CODE]",
      getReplOutput: "REPL-Ausgabe",
      clearReplOutput: "lösche REPL-Ausgabe",
      getReplHistory: "REPL-Befehl [INDEX]",
      runPythonCommand: "führe Python aus: [CODE]",
      runHubCommand: "führe Hub-Befehl aus: [CODE]",
      exitScript: "beende Python-Skript",
      // Messages
      noCodeGenerated: "Noch kein Code generiert!",
      generateFirst: "Generiere zuerst Code!",
      notConnected: "Nicht mit SPIKE Prime Hub verbunden!",
      uploadFailed: "Upload fehlgeschlagen",
      uploadSuccess: "Erfolgreich hochgeladen!",
      downloaded: "Heruntergeladen",
      generatedCode: "Generierter SPIKE Python Code",
      close: "Schließen",
      uploadInstructions:
        "Zum Hochladen auf SPIKE Prime:\n1. Projekt als .llsp Datei speichern\n2. In SPIKE Prime App öffnen\n3. Zum Hub hochladen\n\nOder Bluetooth-Dateiübertragung nutzen, falls verfügbar.",
      confirmDelete: "{0} vom Hub löschen?",
    },
    fr: {
      // Carried over from the two folded-in extensions that shipped French
      // (legospike_bridge and legospike_ble), re-keyed onto the unified block
      // names. Keys without a French original fall back to English in t().
      extensionName: "LEGO SPIKE",
      connectionLabel: "🔌 Connexion",
      connectHub: "se connecter au SPIKE Prime",
      connectHubAt: "🔌 se connecter à [URL]",
      disconnectHub: "déconnecter",
      isConnected: "connecté ?",
      getHubType: "type de hub",
      getFirmwareVersion: "version du micrologiciel du hub",
      getConnectionMode: "mode de connexion",
      getCommunicationDiagnostics: "diagnostics de communication (JSON)",
      setConnectionMode: "définir le mode de connexion sur [MODE]",
      enableStreamingMode: "activer le mode diffusion",
      disableStreamingMode: "désactiver le mode diffusion",
      "mode.auto": "détection automatique",
      "mode.scratchlinkBle": "Scratch Link (BLE)",
      "mode.scratchlinkBt": "Scratch Link (Bluetooth Classic)",
      "mode.webBle": "Web Bluetooth",
      "mode.bridge": "pont local",
      motorRunFor: "[PORT] tourne [DIRECTION] pendant [VALUE] [UNIT]",
      motorStart: "[PORT] démarrer moteur [DIRECTION]",
      motorStop: "[PORT] arrêter moteur",
      motorSetSpeed: "[PORT] définir vitesse sur [SPEED] %",
      motorStartPower: "[PORT] démarrer moteur à [POWER] % de puissance",
      getPosition: "[PORT] position",
      getRelativePosition: "position du moteur [PORT]",
      startMotor: "démarrer moteur [PORT] à [SPEED]%",
      stopMotor: "arrêter moteur [PORT] avec [ACTION]",
      displayText: "écrire [TEXT]",
      displayImage: "allumer [MATRIX]",
      displayPattern: "afficher motif [PATTERN]",
      displayClear: "éteindre les pixels",
      setPixel: "définir pixel [X] [Y] sur [BRIGHTNESS] %",
      setLightMatrixPixel:
        "définir matrice 3x3 [PORT] pixel x:[X] y:[Y] luminosité [BRIGHTNESS]%",
      getAngle: "angle [AXIS]",
      getAcceleration: "accélération [AXIS]",
      resetYaw: "réinitialiser l'angle de lacet",
      getDistance: "[PORT] distance",
      getDistanceIn: "[PORT] distance en [UNIT]",
      getColor: "[PORT] couleur",
      getForce: "[PORT] force",
      isForceSensorPressed: "capteur de force [PORT] pressé ?",
      getFaceUp: "hub face en haut",
      whenGesture: "quand le hub [GESTURE]",
      playBeep: "bip [FREQUENCY] Hz pendant [DURATION] ms",
      runPythonCommand: "exécuter Python : [CODE]",
      stopSound: "arrêter tous les sons",
      getBatteryLevel: "niveau de batterie %",
      getTimer: "minuteur",
      resetTimer: "réinitialiser minuteur",
      getReplOutput: "sortie REPL",
      clearReplOutput: "effacer la sortie REPL",
    },
  };

  // ============================================================================
  // LANGUAGE DETECTION
  // ============================================================================
  /**
   * Which translation table a BCP-47 locale tag should use.
   *
   * Two of the extensions folded into this one shipped French; the SPIKE
   * extension this file grew from only ever chose between German and English,
   * so a French user would have silently lost their translations in the merge.
   * Deciding it once, from the tables that actually exist, is also what stops
   * the next added language from needing seven edits.
   */
  const pickLang = (tag) => {
    const lower = String(tag || "").toLowerCase();
    const match = Object.keys(translations).find(
      (code) => code !== "en" && lower.startsWith(code)
    );
    return match || "en";
  };

  function detectLanguage() {
    const results = {};
    let finalLanguage = "en";

    console.log("🌍 [SPIKE] === LANGUAGE DETECTION DEBUG ===");

    try {
      results.navigatorLanguage = navigator.language;
      console.log("🌍 [SPIKE] 1. navigator.language:", navigator.language);
    } catch (e) {
      results.navigatorLanguage = "error: " + e.message;
    }

    try {
      results.navigatorLanguages = navigator.languages;
      console.log("🌍 [SPIKE] 2. navigator.languages:", navigator.languages);
    } catch (e) {
      results.navigatorLanguages = "error: " + e.message;
    }

    try {
      const twSettings = localStorage.getItem("tw:language");
      results.turboWarpLocalStorage = twSettings;
      console.log("🌍 [SPIKE] 3. TurboWarp localStorage:", twSettings);
    } catch (e) {
      results.turboWarpLocalStorage = "error: " + e.message;
    }

    try {
      if (typeof Scratch !== "undefined" && Scratch.vm && Scratch.vm.runtime) {
        const vmLocale = Scratch.vm.runtime.getLocale
          ? Scratch.vm.runtime.getLocale()
          : null;
        results.scratchVMLocale = vmLocale;
        console.log("🌍 [SPIKE] 4. Scratch VM locale:", vmLocale);
      } else {
        results.scratchVMLocale = null;
      }
    } catch (e) {
      results.scratchVMLocale = "error: " + e.message;
    }

    try {
      if (
        typeof window !== "undefined" &&
        window.ReduxStore &&
        window.ReduxStore.getState
      ) {
        const state = window.ReduxStore.getState();
        const reduxLocale = state.locales?.locale;
        results.reduxStore = reduxLocale;
        console.log("🌍 [SPIKE] 5. Redux store locale:", reduxLocale);
      } else {
        results.reduxStore = "not available";
      }
    } catch (e) {
      results.reduxStore = "error: " + e.message;
    }

    try {
      const htmlLang = document.documentElement.lang;
      results.documentLang = htmlLang;
      console.log(
        "🌍 [SPIKE] 6. document.documentElement.lang:",
        htmlLang || "(empty)"
      );
    } catch (e) {
      results.documentLang = "error: " + e.message;
    }

    console.log("\n🌍 [SPIKE] === ALL DETECTION RESULTS ===");
    console.log(JSON.stringify(results, null, 2));

    console.log("\n🌍 [SPIKE] === DECISION LOGIC ===");

    // Priority order for language detection
    if (
      results.reduxStore &&
      typeof results.reduxStore === "string" &&
      !results.reduxStore.includes("error") &&
      results.reduxStore !== "not available"
    ) {
      console.log("🌍 [SPIKE] ✓ Using Redux store locale:", results.reduxStore);
      finalLanguage = pickLang(results.reduxStore);
    } else if (
      results.turboWarpLocalStorage &&
      typeof results.turboWarpLocalStorage === "string" &&
      !results.turboWarpLocalStorage.includes("error")
    ) {
      console.log(
        "🌍 [SPIKE] ✓ Using TurboWarp localStorage:",
        results.turboWarpLocalStorage
      );
      finalLanguage = pickLang(results.turboWarpLocalStorage);
    } else if (
      results.scratchVMLocale &&
      typeof results.scratchVMLocale === "string" &&
      !results.scratchVMLocale.includes("error")
    ) {
      console.log(
        "🌍 [SPIKE] ✓ Using Scratch VM locale:",
        results.scratchVMLocale
      );
      finalLanguage = pickLang(results.scratchVMLocale);
    } else if (
      results.documentLang &&
      typeof results.documentLang === "string" &&
      results.documentLang !== "" &&
      !results.documentLang.includes("error")
    ) {
      console.log(
        "🌍 [SPIKE] ✓ Using document.documentElement.lang:",
        results.documentLang
      );
      finalLanguage = pickLang(results.documentLang);
    } else if (
      results.navigatorLanguage &&
      typeof results.navigatorLanguage === "string" &&
      !results.navigatorLanguage.includes("error")
    ) {
      console.log(
        "🌍 [SPIKE] ✓ Using navigator.language:",
        results.navigatorLanguage
      );
      finalLanguage = pickLang(results.navigatorLanguage);
    } else if (
      results.navigatorLanguages &&
      Array.isArray(results.navigatorLanguages) &&
      results.navigatorLanguages.length > 0
    ) {
      console.log(
        "🌍 [SPIKE] ✓ Using navigator.languages[0]:",
        results.navigatorLanguages[0]
      );
      finalLanguage = pickLang(results.navigatorLanguages[0]);
    } else {
      console.log("🌍 [SPIKE] ✗ No locale detected, using default: en");
    }

    console.log("\n🌍 [SPIKE] === FINAL DECISION ===");
    console.log("🌍 [SPIKE] Selected language:", finalLanguage);
    console.log("🌍 [SPIKE] ================================\n");

    return finalLanguage;
  }

  let currentLang = detectLanguage();

  function t(key, ...values) {
    let message =
      translations[currentLang]?.[key] || translations["en"][key] || key;
    values.forEach((value, index) => {
      message = message.replaceAll(`{${index}}`, String(value));
    });
    return message;
  }

  function summarizeCommunicationError(error) {
    const message = String(error || "");
    if (message === "hub did not acknowledge device notifications") {
      return t("diag.error.notAcknowledged");
    }
    if (message === "device notification response timed out") {
      return t("diag.error.timeout");
    }
    if (
      message === "disconnected while awaiting device notification response"
    ) {
      return t("diag.error.disconnected");
    }
    if (message === "not connected to SPIKE hub") {
      return t("diag.error.notConnected");
    }
    const unknownResponse = message.match(
      /^unknown device notification response status: (.+)$/i
    );
    if (unknownResponse) {
      return t("diag.error.unknownResponse", unknownResponse[1]);
    }
    const cobsFailure = message.match(/^COBS decode failed: (.+)$/i);
    if (cobsFailure) {
      return t("diag.error.cobs", cobsFailure[1]);
    }
    const unsupportedRecord = message.match(
      /^unsupported device record: (0x[\da-f]+)$/i
    );
    if (unsupportedRecord) {
      return t("diag.error.unsupportedRecord", unsupportedRecord[1]);
    }
    if (message === "truncated InfoResponse") {
      return t("diag.error.infoResponse");
    }
    if (message === "truncated DeviceNotification header") {
      return t("diag.error.notificationHeader");
    }
    const truncatedRecord = message.match(/^truncated (.+) record$/i);
    if (truncatedRecord) {
      const record = truncatedRecord[1].toLowerCase();
      const key =
        record === "imu"
          ? "diag.error.imuRecord"
          : record === "motor"
            ? "diag.error.motorRecord"
            : "diag.error.otherRecord";
      return key === "diag.error.otherRecord" ? t(key, record) : t(key);
    }
    const payloadMismatch = message.match(
      /^DeviceNotification payload size mismatch: expected (\d+), received (\d+)$/
    );
    if (payloadMismatch) {
      return t(
        "diag.error.payloadSize",
        payloadMismatch[1],
        payloadMismatch[2]
      );
    }
    if (message === "COBS frame decoded to an empty message") {
      return t("diag.error.emptyMessage");
    }
    if (message === "Web Bluetooth is not available in this browser") {
      return t("diag.error.bluetoothUnavailable");
    }
    return t("diag.error.other");
  }

  // Localize menu labels separately from their stored values. Scratch saves a
  // menu's value into the project, so the labels may change by locale while the
  // values must remain the English protocol identifiers already used by blocks.
  const menuLabels = {
    en: {
      "unit.rotations": "rotations",
      "unit.degrees": "degrees",
      "unit.seconds": "seconds",
      "unit.cm": "cm",
      "unit.mm": "mm",
      "unit.inches": "inches",
      "unit.percent": "%",
      "color.red": "Red",
      "color.green": "Green",
      "color.blue": "Blue",
      "color.yellow": "Yellow",
      "color.cyan": "Light blue",
      "color.magenta": "Pink",
      "color.pink": "Pink",
      "color.white": "White",
      "color.black": "Black",
      "color.none": "No color",
      "state.pressed": "pressed",
      "state.hardPressed": "hard pressed",
      "state.released": "released",
      "state.hard_pressed": "hard pressed",
      "action.coast": "coast",
      "action.brake": "brake",
      "action.hold": "hold",
      "button.center": "center",
      "button.connect": "connect",
      left: "left",
      right: "right",
      forward: "forward",
      backward: "backward",
      tapped: "tapped",
      doubletapped: "double tapped",
      shake: "shake",
      freefall: "free fall",
      "relation.near": "nearer",
      "relation.far": "farther",
      "acceleration.low": "low",
      "acceleration.medium": "medium",
      "acceleration.high": "high",
      "face.top": "top",
      "face.front": "front",
      "face.right": "right",
      "face.bottom": "bottom",
      "face.back": "back",
      "face.left": "left",
      "axis.pitch": "pitch",
      "axis.roll": "roll",
      "axis.yaw": "yaw",
      "matrix.off": "Off",
      "matrix.magenta": "Magenta",
      "matrix.violet": "Violet",
      "matrix.blue": "Blue",
      "matrix.turquoise": "Turquoise",
      "matrix.mint": "Mint",
      "matrix.green": "Green",
      "matrix.yellow": "Yellow",
      "matrix.orange": "Orange",
      "matrix.red": "Red",
      "matrix.white": "White",
      "center.off": "Off",
      "center.pink": "Pink",
      "center.purple": "Purple",
      "center.blue": "Blue",
      "center.teal": "Teal",
      "center.green": "Green",
      "center.lime": "Lime",
      "center.yellow": "Yellow",
      "center.orange": "Orange",
      "center.red": "Red",
      "center.white": "White",
      "center.grey": "Grey",
      "pattern.heart": "heart",
      "pattern.smile": "smile",
      "pattern.sad": "sad",
      "pattern.angry": "angry",
      "pattern.surprised": "surprised",
      "pattern.wink": "wink",
      "pattern.arrow_up": "arrow up",
      "pattern.arrow_down": "arrow down",
      "pattern.arrow_left": "arrow left",
      "pattern.arrow_right": "arrow right",
      "pattern.check": "check",
      "pattern.x": "cross",
      "pattern.square": "square",
      "pattern.triangle": "triangle",
      "pattern.diamond": "diamond",
      "pattern.plus": "plus",
      "pattern.minus": "minus",
      "pattern.dot": "dot",
      "pattern.frame": "frame",
      "pattern.spiral": "spiral",
    },
    ja: {
      "unit.rotations": "回転",
      "unit.degrees": "度",
      "unit.seconds": "秒",
      "unit.cm": "cm",
      "unit.mm": "mm",
      "unit.inches": "インチ",
      "unit.percent": "%",
      "color.red": "赤",
      "color.green": "緑",
      "color.blue": "青",
      "color.yellow": "黄",
      "color.cyan": "水色",
      "color.magenta": "ピンク",
      "color.pink": "ピンク",
      "color.white": "白",
      "color.black": "黒",
      "color.none": "色なし",
      "state.pressed": "押された",
      "state.hardPressed": "強く押された",
      "state.released": "離された",
      "state.hard_pressed": "強く押された",
      "relation.near": "近い",
      "relation.far": "遠い",
      "acceleration.low": "低",
      "acceleration.medium": "中",
      "acceleration.high": "高",
      "face.top": "上",
      "face.front": "前",
      "face.right": "右",
      "face.bottom": "下",
      "face.back": "後",
      "face.left": "左",
      "axis.pitch": "ピッチ",
      "axis.roll": "ロール",
      "axis.yaw": "ヨー",
      "action.coast": "惰性回転",
      "action.brake": "ブレーキ",
      "action.hold": "位置を維持",
      "button.center": "中央",
      "button.connect": "接続",
      left: "左",
      right: "右",
      forward: "前進",
      backward: "後退",
      tapped: "タップ",
      doubletapped: "ダブルタップ",
      shake: "シェイク",
      freefall: "自由落下",
      "matrix.off": "消灯",
      "matrix.magenta": "マゼンタ",
      "matrix.violet": "紫",
      "matrix.blue": "青",
      "matrix.turquoise": "ターコイズ",
      "matrix.mint": "ミント",
      "matrix.green": "緑",
      "matrix.yellow": "黄",
      "matrix.orange": "オレンジ",
      "matrix.red": "赤",
      "matrix.white": "白",
      "center.off": "消灯",
      "center.pink": "ピンク",
      "center.purple": "紫",
      "center.blue": "青",
      "center.teal": "青緑",
      "center.green": "緑",
      "center.lime": "黄緑",
      "center.yellow": "黄",
      "center.orange": "オレンジ",
      "center.red": "赤",
      "center.white": "白",
      "center.grey": "灰色",
      "pattern.heart": "ハート",
      "pattern.smile": "笑顔",
      "pattern.sad": "悲しい顔",
      "pattern.angry": "怒った顔",
      "pattern.surprised": "驚いた顔",
      "pattern.wink": "ウィンク",
      "pattern.arrow_up": "上矢印",
      "pattern.arrow_down": "下矢印",
      "pattern.arrow_left": "左矢印",
      "pattern.arrow_right": "右矢印",
      "pattern.check": "チェック",
      "pattern.x": "バツ印",
      "pattern.square": "四角形",
      "pattern.triangle": "三角形",
      "pattern.diamond": "ひし形",
      "pattern.plus": "プラス",
      "pattern.minus": "マイナス",
      "pattern.dot": "点",
      "pattern.frame": "枠",
      "pattern.spiral": "らせん",
    },
  };
  const mt = (key) =>
    menuLabels[currentLang]?.[key] || menuLabels.en[key] || key;
    const addLongLabelTooltips = blocks =>
        blocks.map(block => {
            if (
                !block ||
                typeof block !== 'object' ||
                !block.opcode ||
                typeof block.text !== 'string' ||
                block.text.length <= 22 ||
                block.hideFromPalette
            ) {
                return block;
            }
            return {...block, tooltip: block.text};
        });
  const menuItem = (key, value) => ({ text: mt(key), value });

  // Watch for language changes
  if (typeof window !== "undefined") {
    window.addEventListener("storage", (e) => {
      if (e.key === "tw:language") {
        console.log("🌍 [SPIKE] TurboWarp language changed, re-detecting...");
        const newLang = detectLanguage();
        if (newLang !== currentLang) {
          currentLang = newLang;
          console.log("🌍 [SPIKE] Language updated to:", currentLang);
        }
      }
    });

    let lastKnownLocale = null;
    setInterval(() => {
      try {
        if (window.ReduxStore && window.ReduxStore.getState) {
          const state = window.ReduxStore.getState();
          const currentLocale = state.locales?.locale;
          if (currentLocale && currentLocale !== lastKnownLocale) {
            lastKnownLocale = currentLocale;
            const newLang = pickLang(currentLocale);
            if (newLang !== currentLang) {
              currentLang = newLang;
              console.log(
                "🌍 [SPIKE] Extension language updated to:",
                currentLang
              );
            }
          }
        }
      } catch (e) {}
    }, 1000);
  }

  // ============================================================================
  // UTILITY FUNCTIONS
  // ============================================================================
  /**
   * A Python string literal for an arbitrary Scratch value.
   *
   * Every call site used to build one by concatenation -- `'"' + value + '"'`
   * -- which emits broken Python the moment a value contains a double quote,
   * a backslash, or a newline. A sprite named `say "hi"` produced
   * `"say "hi""`. Two call sites half-knew this and stripped quotes with
   * .replace(/"/g, ""), which mangles the user's text instead of escaping it.
   *
   * JSON.stringify is the right primitive: it emits a double-quoted literal
   * with ", \\ and control characters escaped, and Python accepts that same
   * escape vocabulary for str. The value is coerced first so null/undefined
   * become "" rather than the words "null"/"undefined".
   */
  const pyStringLiteral = (value) => JSON.stringify(String(value ?? ""));

  const MathUtil = {
    clamp: (val, min, max) => Math.max(min, Math.min(val, max)),
    wrapClamp: (val, min, max) => {
      const range = max - min;
      return ((((val - min) % range) + range) % range) + min;
    },
  };

  const Base64Util = {
    uint8ArrayToBase64: (array) => btoa(String.fromCharCode.apply(null, array)),
    base64ToUint8Array: (base64) => {
      const binary = atob(base64);
      const array = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        array[i] = binary.charCodeAt(i);
      }
      return array;
    },
  };

  class RateLimiter {
    constructor(maxRate) {
      this._maxRate = maxRate;
      this._lastSendTime = 0;
      this._sendInterval = 1000 / maxRate;
    }
    /**
     * Reserves the next send slot and returns how many milliseconds to wait
     * for it (0 = send now). Slots are handed out in call order, so commands
     * keep their order and none is lost.
     *
     * The limiter used to DROP a command that came too soon after the previous
     * one (okayToSend() returned false and the send was skipped), and said so
     * to nobody. Two blocks that run within 25 ms of each other --
     * which happens whenever a busy browser fires two VM steps back to back --
     * lost the second: "start moving" vanished after "set movement speed",
     * and the robot never moved. A command is a request the program made; it
     * is delayed, never discarded. The caller's promise resolves when it is
     * actually sent, so a block that sends in a loop waits for its slot
     * instead of queueing without bound.
     */
    reserve() {
      const now = Date.now();
      const slot = Math.max(now, this._lastSendTime + this._sendInterval);
      this._lastSendTime = slot;
      return slot - now;
    }
  }

  /** Runs send() in the limiter's next slot; see RateLimiter.reserve. */
  const whenSlot = (limiter, isConnected, send) => {
    const wait = limiter.reserve();
    if (wait <= 0) return send();
    return new Promise((resolve) => setTimeout(resolve, wait)).then(() =>
      isConnected() ? send() : undefined
    );
  };

  // ============================================================================
  // JSONRPC CLASS
  // ============================================================================
  class JSONRPC {
    constructor() {
      this._requestID = 0;
      this._openRequests = {};
    }

    sendRemoteRequest(method, params) {
      const requestID = this._requestID++;
      const promise = new Promise((resolve, reject) => {
        this._openRequests[requestID] = { resolve, reject };
      });
      this._sendRequest(method, params, requestID);
      return promise;
    }

    sendRemoteNotification(method, params) {
      this._sendRequest(method, params);
    }

    didReceiveCall(/* method, params */) {
      throw new Error("Must override didReceiveCall");
    }

    _sendMessage(/* jsonMessageObject */) {
      throw new Error("Must override _sendMessage");
    }

    _sendRequest(method, params, id) {
      const request = { jsonrpc: "2.0", method, params };
      if (id !== null && typeof id !== "undefined") {
        request.id = id;
      }
      this._sendMessage(request);
    }

    _handleMessage(json) {
      if (json.jsonrpc !== "2.0") {
        throw new Error(
          `Bad or missing JSON-RPC version in message: ${JSON.stringify(json)}`
        );
      }
      if (Object.prototype.hasOwnProperty.call(json, "method")) {
        this._handleRequest(json);
      } else {
        this._handleResponse(json);
      }
    }

    _sendResponse(id, result, error) {
      const response = { jsonrpc: "2.0", id };
      if (error) {
        response.error = error;
      } else {
        response.result = result || null;
      }
      this._sendMessage(response);
    }

    _handleResponse(json) {
      const { result, error, id } = json;
      const openRequest = this._openRequests[id];
      delete this._openRequests[id];
      if (openRequest) {
        if (error) {
          openRequest.reject(error);
        } else {
          openRequest.resolve(result);
        }
      }
    }

    _handleRequest(json) {
      const { method, params, id } = json;
      const rawResult = this.didReceiveCall(method, params);
      if (id !== null && typeof id !== "undefined") {
        Promise.resolve(rawResult).then(
          (result) => {
            this._sendResponse(id, result);
          },
          (error) => {
            this._sendResponse(id, null, error);
          }
        );
      }
    }
  }

  // ============================================================================
  // BT CLASS
  // ============================================================================
  class BT extends JSONRPC {
    constructor(
      runtime,
      extensionId,
      peripheralOptions,
      connectCallback,
      resetCallback = null,
      messageCallback
    ) {
      super();
      this._socket = runtime.getScratchLinkSocket("BT");
      this._socket.setOnOpen(this.requestPeripheral.bind(this));
      this._socket.setOnClose(this.handleDisconnectError.bind(this));
      this._socket.setOnError(this._handleRequestError.bind(this));
      this._socket.setHandleMessage(this._handleMessage.bind(this));
      this._sendMessage = this._socket.sendMessage.bind(this._socket);
      this._availablePeripherals = {};
      this._connectCallback = connectCallback;
      this._connected = false;
      this._resetCallback = resetCallback;
      this._discoverTimeoutID = null;
      this._extensionId = extensionId;
      this._peripheralOptions = peripheralOptions;
      this._messageCallback = messageCallback;
      this._runtime = runtime;
      this._socket.open();
    }

    requestPeripheral() {
      this._availablePeripherals = {};
      if (this._discoverTimeoutID) window.clearTimeout(this._discoverTimeoutID);
      this._discoverTimeoutID = window.setTimeout(
        this._handleDiscoverTimeout.bind(this),
        15000
      );
      this.sendRemoteRequest("discover", this._peripheralOptions).catch((e) =>
        this._handleRequestError(e)
      );
    }

    connectPeripheral(id, pin = null) {
      const params = { peripheralId: id };
      if (pin) params.pin = pin;
      this.sendRemoteRequest("connect", params)
        .then(() => {
          this._connected = true;
          this._runtime.emit(this._runtime.constructor.PERIPHERAL_CONNECTED);
          this._connectCallback();
        })
        .catch((e) => this._handleRequestError(e));
    }

    disconnect() {
      if (this._connected) this._connected = false;
      if (this._writeQueueTimer) clearTimeout(this._writeQueueTimer);
      this._writeQueueTimer = null;
      for (const entry of this._writeQueue.splice(0)) {
        entry.reject(Object.assign(new Error("BLE connection closed before queued write"), {
          code: "ERR_BLE_WRITE_CANCELLED"
        }));
      }
      if (this._socket.isOpen()) this._socket.close();
      if (this._discoverTimeoutID) window.clearTimeout(this._discoverTimeoutID);
      this._runtime.emit(this._runtime.constructor.PERIPHERAL_DISCONNECTED);
    }

    isConnected() {
      return this._connected;
    }

    sendMessage(options) {
      return this.sendRemoteRequest("send", options).catch((e) =>
        this.handleDisconnectError(e)
      );
    }

    didReceiveCall(method, params) {
      switch (method) {
        case "didDiscoverPeripheral":
          this._availablePeripherals[params.peripheralId] = params;
          this._runtime.emit(
            this._runtime.constructor.PERIPHERAL_LIST_UPDATE,
            this._availablePeripherals
          );
          if (this._discoverTimeoutID)
            window.clearTimeout(this._discoverTimeoutID);
          break;
        case "userDidPickPeripheral":
          this._availablePeripherals[params.peripheralId] = params;
          this._runtime.emit(
            this._runtime.constructor.USER_PICKED_PERIPHERAL,
            this._availablePeripherals
          );
          if (this._discoverTimeoutID)
            window.clearTimeout(this._discoverTimeoutID);
          break;
        case "userDidNotPickPeripheral":
          this._runtime.emit(this._runtime.constructor.PERIPHERAL_SCAN_TIMEOUT);
          if (this._discoverTimeoutID)
            window.clearTimeout(this._discoverTimeoutID);
          break;
        case "didReceiveMessage":
          if (this._messageCallback) this._messageCallback(params);
          break;
        case "ping":
          return 42;
      }
    }

    handleDisconnectError(/* e */) {
      if (!this._connected) return;
      this.disconnect();
      if (this._resetCallback) this._resetCallback();
      this._runtime.emit(
        this._runtime.constructor.PERIPHERAL_CONNECTION_LOST_ERROR,
        {
          message: `Scratch lost connection to`,
          extensionId: this._extensionId,
        }
      );
    }

    _handleRequestError(/* e */) {
      this._runtime.emit(this._runtime.constructor.PERIPHERAL_REQUEST_ERROR, {
        message: `Scratch lost connection to`,
        extensionId: this._extensionId,
      });
    }

    _handleDiscoverTimeout() {
      if (this._discoverTimeoutID) window.clearTimeout(this._discoverTimeoutID);
      this._runtime.emit(this._runtime.constructor.PERIPHERAL_SCAN_TIMEOUT);
    }
  }

  // ============================================================================
  // SPIKE 3 WIRE FORMAT
  //
  // Hub firmware 3.x does not speak the MicroPython REPL the 2.x hubs speak. It
  // exposes one GATT service (FD02) carrying length-delimited binary messages:
  // COBS-encoded, then XORed with 0x03 so no encoded byte can collide with the
  // 0x02 frame delimiter. `COBS_CODE_OFFSET` of 2 keeps the run-length codes
  // clear of both 0x00 and the delimiter.
  //
  // Lifted from the two BLE extensions this one replaces, with one correction:
  // legospike_ble.js read the motor record as 11 bytes while taking a 32-bit
  // position from offset 8, which needs a twelfth byte and so both over-read
  // the record and mis-strode to the next one. legospikeprime_ble.js had the
  // layout right — 12 bytes, speed at +7, position at +8 — and that is what is
  // used here.
  // ============================================================================
  const SPIKE3 = {
    SERVICE: "0000FD02-0000-1000-8000-00805F9B34FB",
    RX_CHAR: "0000FD02-0001-1000-8000-00805F9B34FB",
    TX_CHAR: "0000FD02-0002-1000-8000-00805F9B34FB",
    // Web Bluetooth normalises UUIDs to lower case and rejects upper case.
    SERVICE_LC: "0000fd02-0000-1000-8000-00805f9b34fb",
    RX_CHAR_LC: "0000fd02-0001-1000-8000-00805f9b34fb",
    TX_CHAR_LC: "0000fd02-0002-1000-8000-00805f9b34fb",

    DELIMITER: 0x02,
    XOR: 0x03,
    MAX_BLOCK_SIZE: 84,

    // Message types
    INFO_REQUEST: 0x00,
    INFO_RESPONSE: 0x01,
    CLEAR_SLOT_REQUEST: 0x46,
    START_FILE_UPLOAD_REQUEST: 0x0c,
    TRANSFER_CHUNK_REQUEST: 0x10,
    PROGRAM_FLOW_REQUEST: 0x1e,
    PROGRAM_FLOW_RESPONSE: 0x1f,
    PROGRAM_FLOW_NOTIFICATION: 0x20,
    CONSOLE_NOTIFICATION: 0x21,
    DEVICE_NOTIFICATION_REQUEST: 0x28,
    DEVICE_NOTIFICATION_RESPONSE: 0x29,
    TUNNEL: 0x32,
    DEVICE_NOTIFICATION: 0x3c,
    START_FILE_UPLOAD_RESPONSE: 0x0d,
    TRANSFER_CHUNK_RESPONSE: 0x11,
    CLEAR_SLOT_RESPONSE: 0x47,

    // Device record types inside a DEVICE_NOTIFICATION payload
    DEV_BATTERY: 0x00,
    DEV_IMU: 0x01,
    DEV_MATRIX_5X5: 0x02,
    DEV_MOTOR: 0x0a,
    DEV_FORCE: 0x0b,
    DEV_COLOR: 0x0c,
    DEV_DISTANCE: 0x0d,
    DEV_MATRIX_3X3: 0x0e,
    PORT_OBSERVATION_STALE_MS: 2000,
    COLOR_MODE_SAMPLE_TIMEOUT_MS: 500,
    NOTIFICATION_RESPONSE_TIMEOUT_MS: 2000,
    NOTIFICATION_RECOVERY_DELAY_MS: 500,
    NOTIFICATION_TELEMETRY_TIMEOUT_MS: 2000,
    CONTROLLER_START_NOTIFICATION_TIMEOUT_MS: 7000,
  };

  // Normal Scratch output commands that need the internal controller. Keep
  // this set in sync with _sendCommand's dispatch cases. Emergency stop uses
  // its separate priority path and never enters this list.
  const SPIKE3_CONTROLLER_STARTABLE_COMMANDS = new Set([
    "scratch.motor_start",
    "scratch.motor_set_speed",
    "scratch.motor_stop",
    "scratch.motor_power",
    "scratch.motor_run_for_degrees",
    "scratch.motor_run_timed",
    "scratch.motor_run_to_position",
    "scratch.motor_run_relative_position",
    "scratch.motion_set_yaw_face",
    "scratch.display_set_pixel",
    "scratch.display_clear",
    "scratch.display_pattern",
    "scratch.display_text",
    "scratch.display_image",
    "scratch.display_orientation",
    "scratch.center_button_lights",
    "scratch.matrix3_show",
    "scratch.matrix3_pixel",
    "scratch.matrix3_clear",
    "scratch.distance_lights",
    "scratch.motor_reset_position",
    "scratch.motor_set_stop_action",
    "scratch.motion_reset_yaw",
    "scratch.motor_pair_configure",
    "scratch.motor_pair_move",
    "scratch.motor_pair_move_degrees",
    "scratch.motor_pair_move_time",
    "scratch.motor_pair_move_tank",
    "scratch.motor_pair_move_tank_degrees",
    "scratch.motor_pair_move_tank_time",
    "scratch.motor_pair_stop",
    "scratch.sound_beep",
    "scratch.sound_wave",
    "scratch.sound_volume",
    "scratch.sound_stop",
    "scratch.file_write",
    "scratch.file_read",
    "scratch.file_delete",
    "scratch.file_list",
  ]);

  // The legacy Powered Up implementation uses the standard LWP3 UART
  // service and message layouts for hubs such as SPIKE Essential. Keep this
  // small transport adapter in the SPIKE extension so the gallery still loads
  // a single standalone file; its output/input messages intentionally follow
  // lego_poweredup.js (PoweredUpBLE, PoweredUpHub._setInputMode and
  // PoweredUpHub.generateOutputCommand).
  const LWP3 = {
    SERVICE: "00001623-1212-efde-1623-785feabcd123",
    CHARACTERISTIC: "00001624-1212-efde-1623-785feabcd123",
    HUB_PROPERTIES: 0x01,
    HUB_ATTACHED_IO: 0x04,
    PORT_INFORMATION_REQUEST: 0x21,
    PORT_MODE_INFORMATION_REQUEST: 0x22,
    PORT_INPUT_FORMAT_SETUP_SINGLE: 0x41,
    PORT_INPUT_FORMAT_SETUP_COMBINED: 0x42,
    PORT_INFORMATION: 0x43,
    PORT_MODE_INFORMATION: 0x44,
    PORT_VALUE: 0x45,
    PORT_VALUE_COMBINED: 0x46,
    PORT_INPUT_FORMAT: 0x47,
    PORT_INPUT_FORMAT_COMBINED: 0x48,
    MODE_VALUE_FORMAT: 0x80,
    OUTPUT: 0x81,
    PORT_OUTPUT_COMMAND_FEEDBACK: 0x82,
    SYSTEM_TYPE_ID: 0x0b,
    FW_VERSION: 0x03,
    BATTERY_VOLTAGE: 0x06,
    REQUEST_UPDATE: 0x05,
    UPDATE: 0x06,
    ATTACHED: 0x01,
    DETACHED: 0x00,
    DEVICE_SPIKE_MEDIUM_MOTOR: 0x30,
    DEVICE_SPIKE_LARGE_MOTOR: 0x31,
    DEVICE_SPIKE_COLOR_SENSOR: 0x3d,
    DEVICE_SPIKE_DISTANCE_SENSOR: 0x3e,
    DEVICE_SPIKE_FORCE_SENSOR: 0x3f,
    DEVICE_SPIKE_3X3_MATRIX: 0x40,
    DEVICE_SPIKE_SMALL_MOTOR: 0x41,
    // These are LWP3 DeviceType IDs. Keep classification, labels, and input
    // modes together so a known motor cannot be decoded differently by the
    // attach, read, and output paths.
    // LWP3 defines Delta=0 as reporting every available sample. Sensor values
    // are shared by Scratch and the UI; the host does not poll for samples.
    PORT_VALUE_DELTA: 0,
    APOS_DELTA: 0,
    DISTANCE_DELTA: 0,
    MODE_NAME: 0x00,
    MODE_RAW_RANGE: 0x01,
    MODE_PCT_RANGE: 0x02,
    MODE_SI_RANGE: 0x03,
    MODE_SYMBOL: 0x04,
    MODE_MAPPING: 0x05,
  };

  const LWP3_DIAGNOSTIC_MESSAGE_NAMES = new Map([
    [0x04, "HubAttachedIO"],
    [0x21, "PortInformationRequest"],
    [0x22, "PortModeInformationRequest"],
    [0x41, "PortInputFormatSetupSingle"],
    [0x42, "PortInputFormatSetupCombined"],
    [0x43, "PortInformation"],
    [0x44, "PortModeInformation"],
    [0x45, "PortValue"],
    [0x46, "PortValueCombined"],
    [0x47, "PortInputFormat"],
    [0x48, "PortInputFormatCombined"],
    [0x81, "PortOutputCommand"],
  ]);
  const LWP3_DIAGNOSTIC_FRAME_LIMIT = 64;
  const LWP3_COLOR_SENSOR_FRAME_LIMIT = 512;
  const SPIKE3_DEVICE_NOTIFICATION_FRESH_MS = 500;
  const SPIKE3_CONTROLLER_SENSOR_FRESH_MS = 1500;
  const SPIKE3_DEVICE_NOTIFICATION_INTERVAL_MS = 1;
  const LWP3_SENSOR_MODE_FRAME_LIMIT = 128;

  const LWP3_DEVICE_TYPES = Object.freeze({
    [LWP3.DEVICE_SPIKE_MEDIUM_MOTOR]: Object.freeze({
      id: LWP3.DEVICE_SPIKE_MEDIUM_MOTOR,
      type: "motor",
      name: "Medium Angular Motor",
      modelName: "SPIKE Prime Medium Angular Motor",
      inputMode: 3,
      hasPosition: true,
    }),
    [LWP3.DEVICE_SPIKE_LARGE_MOTOR]: Object.freeze({
      id: LWP3.DEVICE_SPIKE_LARGE_MOTOR,
      type: "motor",
      name: "Large Angular Motor",
      modelName: "SPIKE Prime Large Angular Motor",
      inputMode: 3,
      hasPosition: true,
    }),
    [LWP3.DEVICE_SPIKE_COLOR_SENSOR]: Object.freeze({
      id: LWP3.DEVICE_SPIKE_COLOR_SENSOR,
      type: "color",
      name: "Color Sensor",
      modelName: "SPIKE Color Sensor",
      inputMode: 0,
    }),
    [LWP3.DEVICE_SPIKE_DISTANCE_SENSOR]: Object.freeze({
      id: LWP3.DEVICE_SPIKE_DISTANCE_SENSOR,
      type: "distance",
      name: "Distance Sensor",
      modelName: "SPIKE Distance Sensor",
      inputMode: 0,
    }),
    [LWP3.DEVICE_SPIKE_FORCE_SENSOR]: Object.freeze({
      id: LWP3.DEVICE_SPIKE_FORCE_SENSOR,
      type: "force",
      name: "Force Sensor",
      modelName: "SPIKE Force Sensor",
      inputMode: 0,
    }),
    [LWP3.DEVICE_SPIKE_3X3_MATRIX]: Object.freeze({
      id: LWP3.DEVICE_SPIKE_3X3_MATRIX,
      type: "matrix3",
      name: "3×3 Color Light Matrix",
      modelName: "SPIKE 3×3 Color Light Matrix",
      inputMode: 0,
    }),
    [LWP3.DEVICE_SPIKE_SMALL_MOTOR]: Object.freeze({
      id: LWP3.DEVICE_SPIKE_SMALL_MOTOR,
      type: "motor",
      name: "Small Angular Motor",
      modelName: "SPIKE Essential Small Angular Motor",
      inputMode: 3,
      hasPosition: true,
    }),
  });

  const lwp3DeviceType = (deviceType) => LWP3_DEVICE_TYPES[deviceType] || null;

  const lwp3DataTypeByteWidth = (dataType) =>
    dataType === 0 ? 1 : dataType === 1 ? 2 : dataType === 2 || dataType === 3 ? 4 : 0;

  const lwp3FormatByteWidth = (format) => {
    const width = lwp3DataTypeByteWidth(format?.dataType);
    return format?.status === "verified" && Number.isInteger(format.dataSets) &&
      format.dataSets > 0 && width > 0
      ? width * format.dataSets
      : 0;
  };

  // Shared by both hub models. The motor's absolute angle is one revolution,
  // unlike its unbounded cumulative (relative) encoder position.
  const MOTOR_ANGLE_PATHS = new Set(["shortest", "clockwise", "counterclockwise"]);
  const PRIME_ACCELERATION = Object.freeze({low: 300, medium: 1000, high: 3000});
  const ESSENTIAL_PROFILE_MS = Object.freeze({low: 900, medium: 450, high: 150});
  const STOP_MODE_VALUES = Object.freeze({coast: 0, brake: 1, hold: 2});
  const compareNumber = (actual, operator, threshold) => {
    if (!Number.isFinite(actual) || !Number.isFinite(threshold)) return false;
    if (operator === "<") return actual < threshold;
    if (operator === "=") return actual === threshold;
    if (operator === ">") return actual > threshold;
    return false;
  };
  const rawColorTo255 = (raw) => Number.isFinite(raw)
    ? Math.round(Math.max(0, Math.min(1023, raw)) * 255 / 1023)
    : "";
  const motorAngleDelta = (measuredAngle, requestedAngle, path = "shortest") => {
    if (!MOTOR_ANGLE_PATHS.has(path))
      throw new Error(`Unsupported motor angle path: ${path}`);
    if (!Number.isFinite(measuredAngle) || !Number.isFinite(requestedAngle))
      throw new Error("A measured absolute motor angle and numeric target are required");
    const modulo = (value) => ((value % 360) + 360) % 360;
    const clockwise = (modulo(requestedAngle) - modulo(measuredAngle) + 360) % 360;
    // An already reached target is not a command for an extra revolution.
    if (clockwise < 0.5 || clockwise > 359.5) return 0;
    if (path === "clockwise") return clockwise;
    if (path === "counterclockwise") return clockwise - 360;
    return clockwise <= 180 ? clockwise : clockwise - 360;
  };

  const LWP3Output = {
    SET_ACCELERATION_TIME: 0x05,
    SET_DECELERATION_TIME: 0x06,
    START_SPEED: 0x07,
    START_SPEED_FOR_TIME: 0x09,
    START_SPEED_FOR_DEGREES: 0x0b,
    GO_TO_ABSOLUTE_POSITION: 0x0d,
    PRESET_ENCODER: 0x14,
    WRITE_DIRECT_MODE_DATA: 0x51,
  };

  const decodeLWP3Version = (data) => {
    const majorMinor = data[3];
    const bugfix = data[2].toString(16).padStart(2, "0");
    const build = (data[0] | (data[1] << 8)).toString(16).padStart(4, "0");
    return `${(majorMinor >> 4) & 0x07}.${majorMinor & 0x0f}.${bugfix}.${build}`;
  };

  // The wire protocol only carries TunnelMessage payloads; it does not define
  // their meaning. This allow-listed controller is uploaded as a hub program
  // and is the interpreter for Brickwright's private JSON command protocol.
  // Its module_tunnel API is based on an independent third-party implementation
  // and is checked at runtime by a versioned hello/acknowledgement. LEGO's
  // published protocol does not guarantee this Python API on every Hub OS.
  const SPIKE3_CONTROLLER_SOURCE = String.raw`print("BWCTRL:boot:entered")
try:
    import hub
    import motor
    import runloop
    import time
    try:
        import json
    except ImportError:
        import ujson as json
    from hub import port, light_matrix, sound
except Exception as error:
    print("BWCTRL:boot:import-error:" + type(error).__name__ + ":" + str(error))
    raise

print("BWCTRL:boot:imports-ok")

try:
    import motor_pair
except Exception:
    motor_pair = None
try:
    from hub import motion_sensor
except Exception:
    motion_sensor = None
try:
    from hub import button
except Exception:
    button = None
try:
    from hub import light
except Exception:
    light = None
try:
    import color
except Exception:
    color = None
try:
    import orientation
except Exception:
    orientation = None
try:
    import color_matrix
except Exception:
    color_matrix = None
try:
    import color_sensor
except Exception:
    color_sensor = None
try:
    import distance_sensor
except Exception:
    distance_sensor = None
try:
    import force_sensor
except Exception:
    force_sensor = None
try:
    import os
except ImportError:
    try:
        import uos as os
    except Exception:
        os = None

CONTROLLER_PROTOCOL = "brickwright-spike-controller"
CONTROLLER_VERSION = 5
MAX_QUEUE = 32
MAX_VELOCITY = 1110
HEARTBEAT_TIMEOUT_MS = 3000
try:
    PORTS = {"A": port.A, "B": port.B, "C": port.C, "D": port.D, "E": port.E, "F": port.F}
except Exception as error:
    print("BWCTRL:boot:hub-api-error:" + type(error).__name__ + ":" + str(error))
    raise
try:
    _tunnel = hub.config["module_tunnel"]
    _tunnel_error = None
except Exception as error:
    _tunnel = None
    _tunnel_error = error
_queue = []
_job_queue = []
_job_generation = 0
_active_motor_ports = set()
_pair_configured = False
_pair_active = False
_reflection_ports = set()
_reflection_sequence = 0
_reflection_last_values = {}
_reflection_last_errors = {}
_reflection_port_sequences = {}
_reflection_configuration_generation = 0
_reflection_boot_id = time.ticks_ms()
_reflection_api_call_count = 0
_reflection_valid_result_count = 0
_reflection_invalid_result_count = 0
_reflection_read_error_count = 0
_reflection_sample_send_attempt_count = 0
_reflection_sample_send_success_count = 0
_reflection_frame_send_attempt_count = 0
_reflection_frame_send_success_count = 0
_reflection_send_error_count = 0
_reflection_last_api_duration_ms = None
_reflection_last_cycle_duration_ms = None
_reflection_last_send_duration_ms = None
_reflection_last_heartbeat = None
_active = False
_emergency_stopped = False
_last_heartbeat = None
_text_job = None


def _ticks_diff(new, old):
    return time.ticks_diff(new, old)


def _send(value):
    _tunnel.send((json.dumps(value) + "\n").encode("utf-8"))


def _error(request_id, code, message):
    _send({"i": request_id, "ok": False, "error": code,
           "detail": str(message)[:200]})


def _success(request_id, result=None):
    _send({"i": request_id, "ok": True,
           "result": 1 if result is None else result})


def _integer(value, name, minimum, maximum):
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError(name + " must be an integer")
    if value < minimum or value > maximum:
        raise ValueError(name + " is outside its allowed range")
    return value


def _stop_all_motors():
    global _pair_active
    failures = []
    for port_name in tuple(_active_motor_ports):
        try:
            motor.stop(PORTS[port_name], stop=motor.BRAKE)
        except Exception as error:
            failures.append(port_name + ":" + type(error).__name__ + ":" + str(error))
        _active_motor_ports.discard(port_name)
    if _pair_active and _pair_configured:
        try:
            motor_pair.stop(motor_pair.PAIR_1, stop=motor.BRAKE)
        except Exception as error:
            failures.append("pair:" + type(error).__name__ + ":" + str(error))
        _pair_active = False
    return failures


def _mode(value):
    modes = {"coast": motor.COAST, "brake": motor.BRAKE, "hold": motor.HOLD}
    if value not in modes:
        raise ValueError("stop mode must be coast, brake, or hold")
    return modes[value]


def _ramp(value, name):
    return _integer(value, name, 1, 10000)


def _api_color(value):
    names = ("BLACK", "MAGENTA", "PURPLE", "BLUE", "AZURE", "TURQUOISE",
             "GREEN", "YELLOW", "ORANGE", "RED", "WHITE")
    if isinstance(value, bool) or not isinstance(value, int) or value < 0 or value >= len(names):
        raise ValueError("color must be an SPIKE color index from 0 to 10")
    return getattr(color, names[value])


def _queue_job(request_id, awaitable, kind, data):
    if len(_job_queue) >= MAX_QUEUE:
        raise ValueError("hardware job queue is full")
    _job_queue.append({"id": request_id, "awaitable": awaitable,
                       "kind": kind, "data": data,
                       "generation": _job_generation})


def _safe_log_path(name):
    if not isinstance(name, str) or not name or len(name) > 40:
        raise ValueError("log name must be 1 to 40 characters")
    if any(character not in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._-" for character in name):
        raise ValueError("log name may contain only letters, numbers, dot, underscore, and dash")
    if name in (".", ".."):
        raise ValueError("invalid log name")
    return "brickwright-log-" + name


def _receive(data):
    global _active, _emergency_stopped, _last_heartbeat, _text_job
    global _job_generation, _pair_active
    try:
        if not isinstance(data, str):
            data = bytes(data).decode("utf-8")
        command = json.loads(data.strip())
        if not isinstance(command, dict):
            raise ValueError("command must be an object")
        name = command.get("c")
        if name not in (
            "h", "p", "x",
                "r", "s", "u", "d",
            "t", "a", "j", "k", "P", "M", "G", "T", "K", "L", "Y", "Z",
            "l", "m", "c", "w",
            "b", "q", "I", "O", "H", "3", "4", "5", "6", "V", "W", "F", "R", "N", "J", "U",
        ):
            raise ValueError("unsupported command")
        if name == "x":
            # Emergency stop bypasses the normal dispatcher queue so it can
            # interrupt an awaited sound or any commands waiting behind it.
            for queued in _queue:
                _error(queued.get("i"), "cancelled", "command cancelled by emergency stop")
            _queue.clear()
            _job_generation += 1
            for queued_job in _job_queue:
                _error(queued_job["id"], "cancelled", "job cancelled by emergency stop")
                close = getattr(queued_job["awaitable"], "close", None)
                if close:
                    close()
            _job_queue.clear()
            if _text_job is not None:
                _error(_text_job[0], "cancelled", "text display cancelled by emergency stop")
                _text_job = None
            _emergency_stopped = True
            _active = False
            _last_heartbeat = None
            _text_job = None
            failures = _stop_all_motors()
            sound.stop()
            _pair_active = False
            if failures:
                _error(command.get("i"), "stop_incomplete", "; ".join(failures))
            else:
                _success(command.get("i"), {"state": "stopped"})
            return
        if _emergency_stopped:
            _error(command.get("i"), "controller_stopped", "controller is stopped")
            return
        if name in ("h", "p"):
            _active = True
            _last_heartbeat = time.ticks_ms()
        if len(_queue) >= MAX_QUEUE:
            _error(command.get("i"), "queue_full", "command queue is full")
            return
        _queue.append(command)
    except Exception as error:
        _error(None, "invalid_command", str(error))


async def _dispatch(command):
    global _active, _last_heartbeat, _text_job
    global _pair_configured, _pair_active, _active_motor_ports
    global _reflection_last_values, _reflection_last_errors
    global _reflection_port_sequences, _reflection_configuration_generation
    global _reflection_api_call_count, _reflection_valid_result_count
    global _reflection_invalid_result_count, _reflection_read_error_count
    global _reflection_sample_send_attempt_count, _reflection_sample_send_success_count
    global _reflection_frame_send_attempt_count, _reflection_frame_send_success_count
    global _reflection_send_error_count
    request_id = command.get("i")
    name = command.get("c")
    try:
        if name == "h":
            _active = True
            _last_heartbeat = time.ticks_ms()
            _success(request_id, "bw-spike-" + str(CONTROLLER_VERSION))
        elif name == "p":
            _last_heartbeat = time.ticks_ms()
            _active = True
            _send({"c": "o", "version": CONTROLLER_VERSION})
        elif name == "r":
            port_name = command.get("p")
            if port_name not in PORTS:
                raise ValueError("unknown motor port")
            velocity = _integer(command.get("v"), "velocity", -MAX_VELOCITY, MAX_VELOCITY)
            if velocity == 0:
                motor.stop(PORTS[port_name], stop=_mode(command.get("n", "brake")))
                _active_motor_ports.discard(port_name)
                _success(request_id, {"state": "stopped"})
            else:
                acceleration = _ramp(command.get("A", 1000), "acceleration")
                motor.run(PORTS[port_name], velocity, acceleration=acceleration)
                _active_motor_ports.add(port_name)
                _success(request_id, {"state": "started"})
        elif name == "s":
            port_name = command.get("p")
            if port_name not in PORTS:
                raise ValueError("unknown motor port")
            motor.stop(PORTS[port_name], stop=_mode(command.get("n", "brake")))
            _active_motor_ports.discard(port_name)
            _success(request_id, {"state": "stopped"})
        elif name == "u":
            port_name = command.get("p")
            if port_name not in PORTS:
                raise ValueError("unknown motor port")
            duty_cycle = _integer(command.get("u"), "duty_cycle", -10000, 10000)
            motor.set_duty_cycle(PORTS[port_name], duty_cycle)
            if duty_cycle:
                _active_motor_ports.add(port_name)
            else:
                _active_motor_ports.discard(port_name)
            _success(request_id, {"state": "started" if duty_cycle else "stopped"})
        elif name == "d":
            port_name = command.get("p")
            if port_name not in PORTS:
                raise ValueError("unknown motor port")
            degrees = _integer(command.get("d"), "degrees", -36000, 36000)
            velocity = _integer(command.get("v"), "velocity", -MAX_VELOCITY, MAX_VELOCITY)
            if velocity == 0:
                raise ValueError("velocity must not be zero")
            stop_mode = _mode(command.get("n", "brake"))
            acceleration = _ramp(command.get("A", 1000), "acceleration")
            deceleration = _ramp(command.get("B", acceleration), "deceleration")
            operation = motor.run_for_degrees(PORTS[port_name], degrees, velocity, stop=stop_mode, acceleration=acceleration, deceleration=deceleration)
            _active_motor_ports.add(port_name)
            _queue_job(request_id, operation, "motor", {"port": port_name})
        elif name == "t":
            port_name = command.get("p")
            if port_name not in PORTS:
                raise ValueError("unknown motor port")
            duration = _integer(command.get("t"), "duration_ms", 1, 60000)
            velocity = _integer(command.get("v"), "velocity", -MAX_VELOCITY, MAX_VELOCITY)
            if velocity == 0:
                raise ValueError("velocity must not be zero")
            stop_mode = _mode(command.get("n", "brake"))
            acceleration = _ramp(command.get("A", 1000), "acceleration")
            deceleration = _ramp(command.get("B", acceleration), "deceleration")
            operation = motor.run_for_time(PORTS[port_name], duration, velocity, stop=stop_mode, acceleration=acceleration, deceleration=deceleration)
            _active_motor_ports.add(port_name)
            _queue_job(request_id, operation, "motor", {"port": port_name})
        elif name == "a":
            port_name = command.get("p")
            if port_name not in PORTS:
                raise ValueError("unknown motor port")
            position = _integer(command.get("g"), "position", 0, 359)
            velocity = _integer(command.get("v"), "velocity", 1, MAX_VELOCITY)
            stop_mode = _mode(command.get("n", "brake"))
            acceleration = _ramp(command.get("A", 1000), "acceleration")
            deceleration = _ramp(command.get("B", acceleration), "deceleration")
            direction_map = {
                "shortest": motor.SHORTEST_PATH,
                "clockwise": motor.CLOCKWISE,
                "counterclockwise": motor.COUNTERCLOCKWISE,
            }
            path = command.get("h", "shortest")
            if path not in direction_map:
                raise ValueError("unknown motor path")
            operation = motor.run_to_absolute_position(
                PORTS[port_name],
                position % 360,
                velocity,
                direction=direction_map[path],
                stop=stop_mode,
                acceleration=acceleration,
                deceleration=deceleration,
            )
            _active_motor_ports.add(port_name)
            _queue_job(request_id, operation, "motor", {"port": port_name})
        elif name == "j":
            port_name = command.get("p")
            if port_name not in PORTS:
                raise ValueError("unknown motor port")
            position = _integer(command.get("g", 0), "position", -36000, 36000)
            motor.reset_relative_position(PORTS[port_name], position)
            _success(request_id, {"state": "updated"})
        elif name == "J":
            port_name = command.get("p")
            if port_name not in PORTS:
                raise ValueError("unknown motor port")
            position = _integer(command.get("g"), "relative position", -36000, 36000)
            velocity = _integer(command.get("v"), "velocity", -MAX_VELOCITY, MAX_VELOCITY)
            if velocity == 0:
                raise ValueError("velocity must not be zero")
            acceleration = _ramp(command.get("A", 1000), "acceleration")
            deceleration = _ramp(command.get("B", acceleration), "deceleration")
            operation = motor.run_to_relative_position(
                PORTS[port_name], position, velocity,
                stop=_mode(command.get("n", "brake")),
                acceleration=acceleration, deceleration=deceleration,
            )
            _active_motor_ports.add(port_name)
            _queue_job(request_id, operation, "motor", {"port": port_name})
        elif name == "k":
            port_name = command.get("p")
            if port_name not in PORTS:
                raise ValueError("unknown motor port")
            _mode(command.get("n"))
            _success(request_id, {"state": "configured"})
        elif name == "N":
            if motion_sensor is None:
                raise ValueError("motion_sensor API is unavailable")
            angle = _integer(command.get("a", 0), "angle", -3600, 3600)
            motion_sensor.reset_yaw(angle)
            _success(request_id, {"state": "updated", "yaw": angle})
        elif name == "U":
            if motion_sensor is None or not hasattr(motion_sensor, "set_yaw_face"):
                raise ValueError("motion_sensor.set_yaw_face API is unavailable")
            face = command.get("H")
            face_constants = {
                "top": "TOP", "front": "FRONT", "right": "RIGHT",
                "bottom": "BOTTOM", "back": "BACK", "left": "LEFT",
            }
            constant_name = face_constants.get(face)
            if constant_name is None or not hasattr(motion_sensor, constant_name):
                raise ValueError("requested yaw reference face is unavailable")
            motion_sensor.set_yaw_face(getattr(motion_sensor, constant_name))
            _success(request_id, {"state": "updated", "face": face})
        elif name == "P":
            left = command.get("q")
            right = command.get("r")
            if left not in PORTS or right not in PORTS or left == right:
                raise ValueError("motor pair requires two different valid ports")
            motor_pair.pair(motor_pair.PAIR_1, PORTS[left], PORTS[right])
            _pair_configured = True
            _success(request_id, {"state": "configured", "left": left, "right": right})
        elif name == "M":
            if not _pair_configured:
                raise ValueError("motor pair is not configured")
            steering = _integer(command.get("e"), "steering", -100, 100)
            velocity = _integer(command.get("v"), "velocity", -MAX_VELOCITY, MAX_VELOCITY)
            acceleration = _ramp(command.get("A", 1000), "acceleration")
            motor_pair.move(motor_pair.PAIR_1, steering, velocity=velocity, acceleration=acceleration)
            _pair_active = True
            _success(request_id, {"state": "started"})
        elif name == "G":
            if not _pair_configured:
                raise ValueError("motor pair is not configured")
            degrees = _integer(command.get("d"), "degrees", -36000, 36000)
            steering = _integer(command.get("e"), "steering", -100, 100)
            velocity = _integer(command.get("v"), "velocity", 1, MAX_VELOCITY)
            stop_mode = _mode(command.get("n", "brake"))
            acceleration = _ramp(command.get("A", 1000), "acceleration")
            deceleration = _ramp(command.get("B", acceleration), "deceleration")
            _pair_active = True
            _queue_job(request_id, motor_pair.move_for_degrees(
                motor_pair.PAIR_1, degrees, steering, velocity=velocity, stop=stop_mode, acceleration=acceleration, deceleration=deceleration),
                "pair", {})
        elif name == "T":
            if not _pair_configured:
                raise ValueError("motor pair is not configured")
            duration = _integer(command.get("t"), "duration_ms", 1, 60000)
            steering = _integer(command.get("e"), "steering", -100, 100)
            velocity = _integer(command.get("v"), "velocity", 1, MAX_VELOCITY)
            stop_mode = _mode(command.get("n", "brake"))
            acceleration = _ramp(command.get("A", 1000), "acceleration")
            deceleration = _ramp(command.get("B", acceleration), "deceleration")
            _pair_active = True
            _queue_job(request_id, motor_pair.move_for_time(
                motor_pair.PAIR_1, duration, steering, velocity=velocity, stop=stop_mode, acceleration=acceleration, deceleration=deceleration),
                "pair", {})
        elif name == "K":
            if not _pair_configured:
                raise ValueError("motor pair is not configured")
            left_velocity = _integer(command.get("j"), "left velocity", -MAX_VELOCITY, MAX_VELOCITY)
            right_velocity = _integer(command.get("k"), "right velocity", -MAX_VELOCITY, MAX_VELOCITY)
            acceleration = _ramp(command.get("A", 1000), "acceleration")
            motor_pair.move_tank(motor_pair.PAIR_1, left_velocity, right_velocity, acceleration=acceleration)
            _pair_active = True
            _success(request_id, {"state": "started"})
        elif name == "L":
            if not _pair_configured:
                raise ValueError("motor pair is not configured")
            degrees = _integer(command.get("d"), "degrees", -36000, 36000)
            left_velocity = _integer(command.get("j"), "left velocity", -MAX_VELOCITY, MAX_VELOCITY)
            right_velocity = _integer(command.get("k"), "right velocity", -MAX_VELOCITY, MAX_VELOCITY)
            acceleration = _ramp(command.get("A", 1000), "acceleration")
            deceleration = _ramp(command.get("B", acceleration), "deceleration")
            _pair_active = True
            _queue_job(request_id, motor_pair.move_tank_for_degrees(
                motor_pair.PAIR_1, degrees, left_velocity, right_velocity,
                stop=_mode(command.get("n", "brake")), acceleration=acceleration, deceleration=deceleration), "pair", {})
        elif name == "Y":
            if not _pair_configured:
                raise ValueError("motor pair is not configured")
            duration = _integer(command.get("t"), "duration_ms", 1, 60000)
            left_velocity = _integer(command.get("j"), "left velocity", -MAX_VELOCITY, MAX_VELOCITY)
            right_velocity = _integer(command.get("k"), "right velocity", -MAX_VELOCITY, MAX_VELOCITY)
            acceleration = _ramp(command.get("A", 1000), "acceleration")
            deceleration = _ramp(command.get("B", acceleration), "deceleration")
            _pair_active = True
            _queue_job(request_id, motor_pair.move_tank_for_time(
                motor_pair.PAIR_1, duration, left_velocity, right_velocity,
                stop=_mode(command.get("n", "brake")), acceleration=acceleration, deceleration=deceleration), "pair", {})
        elif name == "Z":
            if _pair_configured:
                motor_pair.stop(motor_pair.PAIR_1, stop=_mode(command.get("n", "brake")))
            _pair_active = False
            _success(request_id, {"state": "stopped"})
        elif name == "l":
            x = _integer(command.get("x"), "x", 0, 4)
            y = _integer(command.get("y"), "y", 0, 4)
            brightness = _integer(command.get("b"), "brightness", 0, 100)
            light_matrix.set_pixel(x, y, brightness)
            _success(request_id, {"state": "updated"})
        elif name == "c":
            light_matrix.clear()
            _success(request_id, {"state": "cleared"})
        elif name == "w":
            text = command.get("t")
            if not isinstance(text, str) or len(text.encode("utf-8")) > 32:
                raise ValueError("text must be a string of at most 32 UTF-8 bytes")
            if _text_job is not None:
                raise ValueError("text display is busy")
            _text_job = (request_id, text)
        elif name == "m":
            pixels = command.get("z")
            if not isinstance(pixels, list) or len(pixels) != 25:
                raise ValueError("pattern must contain 25 brightness values")
            for index, raw_brightness in enumerate(pixels):
                brightness = _integer(raw_brightness, "brightness", 0, 100)
                light_matrix.set_pixel(index % 5, index // 5, brightness)
            _success(request_id, {"state": "updated"})
        elif name == "I":
            image_id = _integer(command.get("g"), "image_id", 1, 67)
            light_matrix.show_image(image_id)
            _success(request_id, {"state": "displayed", "image_id": image_id})
        elif name == "O":
            directions = {"up": orientation.UP, "right": orientation.RIGHT,
                          "down": orientation.DOWN, "left": orientation.LEFT}
            direction = command.get("o")
            if direction not in directions:
                raise ValueError("orientation must be up, right, down, or left")
            light_matrix.set_orientation(directions[direction])
            _success(request_id, {"state": "updated"})
        elif name == "H":
            light.color(light.POWER, _api_color(command.get("n")))
            _success(request_id, {"state": "updated"})
        elif name == "3":
            port_name = command.get("p")
            pixels = command.get("z")
            if port_name not in PORTS or not isinstance(pixels, list) or len(pixels) != 9:
                raise ValueError("3x3 matrix requires a valid port and nine pixels")
            converted = []
            for pixel in pixels:
                if not isinstance(pixel, list) or len(pixel) != 2:
                    raise ValueError("each 3x3 pixel must be [color, intensity]")
                converted.append((_api_color(pixel[0]), _integer(pixel[1], "intensity", 0, 10)))
            color_matrix.show(PORTS[port_name], converted)
            _success(request_id, {"state": "updated"})
        elif name == "4":
            port_name = command.get("p")
            if port_name not in PORTS:
                raise ValueError("unknown matrix port")
            x = _integer(command.get("x"), "x", 0, 2)
            y = _integer(command.get("y"), "y", 0, 2)
            intensity = _integer(command.get("n"), "intensity", 0, 10)
            current = color_matrix.get_pixel(PORTS[port_name], x, y)
            color_matrix.set_pixel(PORTS[port_name], x, y, (current[0], intensity))
            _success(request_id, {"state": "updated"})
        elif name == "5":
            port_name = command.get("p")
            if port_name not in PORTS:
                raise ValueError("unknown matrix port")
            color_matrix.clear(PORTS[port_name])
            _success(request_id, {"state": "cleared"})
        elif name == "6":
            port_name = command.get("p")
            levels = command.get("z")
            if port_name not in PORTS or not isinstance(levels, list) or len(levels) != 4:
                raise ValueError("distance lights require a valid port and four levels")
            for level in levels:
                _integer(level, "light level", 0, 100)
            distance_sensor.show(PORTS[port_name], levels)
            _success(request_id, {"state": "updated"})
        elif name in ("b", "W"):
            frequency = _integer(command.get("f"), "frequency", 100, 2000)
            duration = _integer(command.get("t"), "duration_ms", 20, 10000)
            volume = _integer(command.get("n", 100), "volume", 0, 100)
            if name == "W":
                waveform_names = {"sine": "WAVEFORM_SINE", "square": "WAVEFORM_SQUARE",
                                  "sawtooth": "WAVEFORM_SAWTOOTH", "triangle": "WAVEFORM_TRIANGLE"}
                waveform_name = waveform_names.get(command.get("w"))
                if not waveform_name or not hasattr(sound, waveform_name):
                    raise ValueError("requested waveform is unavailable")
                waveform = getattr(sound, waveform_name)
                operation = sound.beep(frequency, duration, volume, waveform=waveform)
            else:
                operation = sound.beep(frequency, duration, volume)
            _queue_job(request_id, operation, "sound", {})
        elif name == "V":
            volume = _integer(command.get("n"), "volume", 0, 100)
            sound.volume(volume)
            _success(request_id, {"state": "updated", "volume": volume})
        elif name == "q":
            sound.stop()
            _success(request_id, {"state": "stopped"})
        elif name == "F":
            operation = command.get("k")
            if operation == "write":
                path = _safe_log_path(command.get("n"))
                text = command.get("z")
                if not isinstance(text, str) or len(text.encode("utf-8")) > 256:
                    raise ValueError("log write chunk must be at most 256 UTF-8 bytes")
                with open(path, "ab") as file:
                    file.write(text.encode("utf-8"))
                _success(request_id, {"state": "written", "bytes": len(text.encode("utf-8"))})
            elif operation == "read":
                path = _safe_log_path(command.get("n"))
                offset = _integer(command.get("g"), "offset", 0, 1048576)
                limit = _integer(command.get("u"), "limit", 1, 256)
                with open(path, "rb") as file:
                    file.seek(offset)
                    chunk = file.read(limit)
                    while chunk:
                        try:
                            text = chunk.decode("utf-8")
                            break
                        except UnicodeError:
                            chunk = chunk[:-1]
                    if not chunk:
                        text = ""
                    next_offset = offset + len(chunk)
                    file.seek(0, 2)
                    eof = next_offset >= file.tell()
                _success(request_id, {"state": "read", "text": text,
                                      "next_offset": next_offset, "eof": eof})
            elif operation == "delete":
                path = _safe_log_path(command.get("n"))
                os.remove(path)
                _success(request_id, {"state": "deleted"})
            elif operation == "list":
                files = [item for item in os.listdir() if isinstance(item, str) and item.startswith("brickwright-log-")]
                _success(request_id, {"state": "listed", "files": files})
            else:
                raise ValueError("unknown file operation")
        elif name == "R":
            ports = command.get("z")
            if not isinstance(ports, list) or len(ports) > 6:
                raise ValueError("reflection port list must contain at most six ports")
            if any(port_name not in PORTS for port_name in ports):
                raise ValueError("reflection port list contains an unknown port")
            configuration_generation = command.get("g")
            if isinstance(configuration_generation, bool) or not isinstance(configuration_generation, int) or configuration_generation < 0:
                raise ValueError("reflection configuration generation must be a nonnegative integer")
            _reflection_ports.clear()
            _reflection_ports.update(ports)
            _reflection_configuration_generation = configuration_generation
            _reflection_last_values = {}
            _reflection_last_errors = {}
            _reflection_port_sequences = {}
            _reflection_api_call_count = 0
            _reflection_valid_result_count = 0
            _reflection_invalid_result_count = 0
            _reflection_read_error_count = 0
            _reflection_sample_send_attempt_count = 0
            _reflection_sample_send_success_count = 0
            _reflection_frame_send_attempt_count = 0
            _reflection_frame_send_success_count = 0
            _reflection_send_error_count = 0
            _success(request_id, {"state": "configured"})
        else:
            raise ValueError("unsupported command")
    except Exception as error:
        _error(request_id, "execution_failed", str(error))


async def _process_next():
    if _queue:
        await _dispatch(_queue.pop(0))


async def _job_worker():
    while True:
        if not _job_queue:
            await runloop.sleep_ms(10)
            continue
        await _run_job(_job_queue.pop(0))


async def _run_job(job):
    global _pair_active
    if job["generation"] != _job_generation:
        close = getattr(job["awaitable"], "close", None)
        if close:
            close()
        _error(job["id"], "cancelled", "job cancelled before it started")
        return
    _success(job["id"], {"state": "started"})
    try:
        result = await job["awaitable"]
        if job["generation"] != _job_generation:
            _success(job["id"], {"state": "cancelled"})
        elif result is not None and result != getattr(motor, "READY", 0):
            if result == getattr(motor, "CANCELLED", getattr(motor, "CANCELED", 3)):
                _success(job["id"], {"state": "cancelled"})
            else:
                _error(job["id"], "hardware_job_failed", "hardware job ended with status " + str(result))
        else:
            _success(job["id"], {"state": "completed"})
    except Exception as error:
        _error(job["id"], "hardware_job_failed", str(error))
    finally:
        if job["kind"] == "motor":
            _active_motor_ports.discard(job["data"]["port"])
        elif job["kind"] == "pair":
            _pair_active = False


async def _process_text():
    global _text_job
    if _text_job is None:
        return
    request_id, text = _text_job
    try:
        _success(request_id, {"state": "started"})
        if text:
            await light_matrix.write(text)
        else:
            light_matrix.clear()
        _success(request_id, {"state": "displayed"})
    except Exception as error:
        _error(request_id, "execution_failed", str(error))
    finally:
        _text_job = None


async def _text_worker():
    while True:
        await _process_text()
        await runloop.sleep_ms(10)


def _read_sensor_snapshot():
    snapshot = {"gesture": None, "up_face": None}
    try:
        snapshot["angles"] = list(motion_sensor.tilt_angles())
    except Exception:
        snapshot["angles"] = None
    try:
        snapshot["gyro_filtered"] = list(motion_sensor.angular_velocity(False))
    except Exception:
        snapshot["gyro_filtered"] = None
    try:
        snapshot["acceleration_filtered"] = list(motion_sensor.acceleration(False))
    except Exception:
        snapshot["acceleration_filtered"] = None
    try:
        gesture = motion_sensor.gesture()
        for name in ("TAPPED", "DOUBLE_TAPPED", "SHAKEN", "FALLING"):
            if hasattr(motion_sensor, name) and gesture == getattr(motion_sensor, name):
                snapshot["gesture"] = {"TAPPED": "tapped", "DOUBLE_TAPPED": "doubletapped",
                                       "SHAKEN": "shake", "FALLING": "freefall"}[name]
                break
    except Exception:
        snapshot["gesture"] = None
    try:
        face = motion_sensor.up_face()
        for name in ("TOP", "FRONT", "RIGHT", "BOTTOM", "BACK", "LEFT"):
            if hasattr(motion_sensor, name) and face == getattr(motion_sensor, name):
                snapshot["up_face"] = name.lower()
                break
    except Exception:
        snapshot["up_face"] = None
    buttons = {}
    for name in ("LEFT", "RIGHT"):
        try:
            buttons[name.lower()] = bool(button.pressed(getattr(button, name)))
        except Exception:
            buttons[name.lower()] = None
    snapshot["buttons"] = buttons
    try:
        snapshot["hub_temperature"] = hub.temperature()
    except Exception:
        snapshot["hub_temperature"] = None
    return snapshot


async def _sensor_worker():
    previous = None
    last_sent = None
    while True:
        if _active and not _emergency_stopped:
            snapshot = _read_sensor_snapshot()
            encoded = json.dumps(snapshot)
            now = time.ticks_ms()
            heartbeat_due = (
                last_sent is None or _ticks_diff(now, last_sent) >= 1000
            )
            if encoded != previous or heartbeat_due:
                _send({"e": "sensor", "v": snapshot})
                previous = encoded
                last_sent = now
        else:
            previous = None
            last_sent = None
        await runloop.sleep_ms(250)


async def _reflection_worker():
    global _reflection_sequence, _reflection_last_heartbeat
    global _reflection_api_call_count, _reflection_valid_result_count
    global _reflection_invalid_result_count, _reflection_read_error_count
    global _reflection_sample_send_attempt_count, _reflection_sample_send_success_count
    global _reflection_frame_send_attempt_count, _reflection_frame_send_success_count
    global _reflection_send_error_count
    global _reflection_last_api_duration_ms, _reflection_last_cycle_duration_ms
    global _reflection_last_send_duration_ms
    port_order = ("A", "B", "C", "D", "E", "F")
    while True:
        ports = tuple(name for name in port_order if name in _reflection_ports)
        for port_name in tuple(_reflection_last_values):
            if port_name not in ports:
                _reflection_last_values.pop(port_name, None)
        for port_name in tuple(_reflection_last_errors):
            if port_name not in ports:
                _reflection_last_errors.pop(port_name, None)
        for port_name in tuple(_reflection_port_sequences):
            if port_name not in ports:
                _reflection_port_sequences.pop(port_name, None)
        if color_sensor is None or not ports:
            await runloop.sleep_ms(50)
            continue
        cycle_started = time.ticks_ms()
        samples = []
        errors = []
        for port_name in ports:
            port_index = port_order.index(port_name)
            try:
                call_started = time.ticks_ms()
                _reflection_api_call_count += 1
                value = color_sensor.reflection(PORTS[port_name])
                _reflection_last_api_duration_ms = _ticks_diff(time.ticks_ms(), call_started)
                if isinstance(value, int) and not isinstance(value, bool) and 0 <= value <= 100:
                    previous_error = _reflection_last_errors.pop(port_name, None)
                    _reflection_valid_result_count += 1
                    sample_sequence = (_reflection_port_sequences.get(port_name, 0) + 1) & 0x7fffffff
                    _reflection_port_sequences[port_name] = sample_sequence
                    samples.append([port_index, value, time.ticks_ms(), sample_sequence])
                    _reflection_last_values[port_name] = value
                else:
                    _reflection_invalid_result_count += 1
                    reason = "invalid-value"
                    had_value = port_name in _reflection_last_values
                    _reflection_last_values.pop(port_name, None)
                    if _reflection_last_errors.get(port_name) != reason or had_value:
                        errors.append([port_index, reason])
                    _reflection_last_errors[port_name] = reason
            except Exception as error:
                _reflection_read_error_count += 1
                _reflection_last_api_duration_ms = _ticks_diff(time.ticks_ms(), call_started) if "call_started" in locals() else None
                reason = type(error).__name__
                had_value = port_name in _reflection_last_values
                _reflection_last_values.pop(port_name, None)
                if _reflection_last_errors.get(port_name) != reason or had_value:
                    errors.append([port_index, reason])
                _reflection_last_errors[port_name] = reason
        now = time.ticks_ms()
        heartbeat_due = (
            _reflection_last_heartbeat is None or
            _ticks_diff(now, _reflection_last_heartbeat) >= 500
        )
        if samples or errors or heartbeat_due:
            _reflection_sequence = (_reflection_sequence + 1) & 0x7fffffff
            _reflection_sample_send_attempt_count += len(samples)
            _reflection_frame_send_attempt_count += 1
            send_started = time.ticks_ms()
            try:
                _send({"e": "reflection", "b": _reflection_boot_id,
                       "g": _reflection_configuration_generation,
                       "q": _reflection_sequence, "h": now,
                       "v": samples, "x": errors,
                       "m": {"apiCalls": _reflection_api_call_count,
                             "validResults": _reflection_valid_result_count,
                             "internalUpdates": None,
                             "invalidResults": _reflection_invalid_result_count,
                             "readErrors": _reflection_read_error_count,
                             "sampleSendAttempts": _reflection_sample_send_attempt_count,
                             # This snapshot is sent before this frame's send
                             # completes. Count only sends already completed;
                             # the next frame will report this one if accepted.
                             "sampleSendSuccesses": _reflection_sample_send_success_count,
                             "frameSendAttempts": _reflection_frame_send_attempt_count,
                             "frameSendSuccesses": _reflection_frame_send_success_count,
                             "sendErrors": _reflection_send_error_count,
                             "lastApiDurationMs": _reflection_last_api_duration_ms,
                             "cycleDurationMs": _reflection_last_cycle_duration_ms,
                             "sendDurationMs": _reflection_last_send_duration_ms}})
                _reflection_sample_send_success_count += len(samples)
                _reflection_frame_send_success_count += 1
                _reflection_last_heartbeat = now
            except Exception:
                _reflection_send_error_count += 1
            finally:
                _reflection_last_send_duration_ms = _ticks_diff(time.ticks_ms(), send_started)
        _reflection_last_cycle_duration_ms = _ticks_diff(time.ticks_ms(), cycle_started)
        elapsed = _reflection_last_cycle_duration_ms
        remaining = 10 - elapsed
        await runloop.sleep_ms(remaining if remaining > 0 else 1)


async def _check_watchdog(now=None):
    global _active, _last_heartbeat
    if not _active or _last_heartbeat is None:
        return False
    current = time.ticks_ms() if now is None else now
    if _ticks_diff(current, _last_heartbeat) <= HEARTBEAT_TIMEOUT_MS:
        return False
    _stop_all_motors()
    sound.stop()
    _active = False
    _last_heartbeat = None
    return True


def _initialize():
    if _tunnel is None:
        raise RuntimeError("hub.config['module_tunnel'] unavailable: " + str(_tunnel_error))
    _tunnel.callback(_receive)


async def _main():
    print("BWCTRL:boot:runloop-entered")
    try:
        _initialize()
    except Exception as error:
        print("BWCTRL:boot:init-error:" + type(error).__name__ + ":" + str(error))
        # Keep a failed startup observable through ConsoleNotification (0x21)
        # instead of exiting before the host can collect the initialization error.
        while True:
            await runloop.sleep_ms(1000)
    print("BWCTRL:boot:tunnel-callback-registered")
    while True:
        await _check_watchdog()
        await _process_next()
        await runloop.sleep_ms(10)


try:
    # A transferred Hub program is already the program entry point. Invoke the
    # run loop unconditionally so startup does not depend on the runtime's
    # __name__ binding (LEGO's own uploaded example follows this pattern).
    runloop.run(_main(), _text_worker(), _job_worker(), _sensor_worker(), _reflection_worker())
except Exception as error:
    print("BWCTRL:fatal:" + type(error).__name__ + ":" + str(error))
    raise
else:
    # _main is intended to stay alive. A normal return from runloop is a fault.
    print("BWCTRL:fatal:runloop-returned")
    raise RuntimeError("runloop.run returned before the controller stopped")
`;

  // LEGO's SPIKE 3 Python API documents different velocity limits by motor
  // device type. DeviceMotor's type byte is defined by LEGO's BLE protocol:
  // medium 0x30, large 0x31, and small 0x41.
  const SPIKE3_MOTOR_MAX_VELOCITY = Object.freeze({
    0x30: 1110,
    0x31: 1050,
    0x41: 660,
  });

  // These are intentionally the same three no-hardware probes kept in
  // development/fixtures. A transport test asserts byte-for-byte source
  // equivalence so the UI cannot silently drift from the reviewed fixtures.
  const SPIKE_STARTUP_PROBES = {
    "00": {
      labelKey: "startupProbe00Label",
      fileName: "program.py",
      pythonStages: [
        { id: "top-level", marker: "BWPROBE00:__RUN_ID__:TOP_LEVEL" },
        {
          id: "runloop-imported",
          marker: "BWPROBE00:__RUN_ID__:RUNLOOP_IMPORTED",
        },
        {
          id: "main-started",
          marker: "BWPROBE00:__RUN_ID__:MAIN_STARTED",
        },
        {
          id: "sleep-completed",
          marker: "BWPROBE00:__RUN_ID__:SLEEP_COMPLETED",
        },
        {
          id: "main-completed",
          marker: "BWPROBE00:__RUN_ID__:MAIN_COMPLETED",
        },
      ],
      source: String.raw`"""No-hardware SPIKE startup probe: runloop only.

This probe prints unique stage markers but does not import hub APIs, access
module_tunnel, or control hardware. The uploader embeds a per-run marker ID.
"""

print("BWPROBE00:__RUN_ID__:TOP_LEVEL")
import runloop
print("BWPROBE00:__RUN_ID__:RUNLOOP_IMPORTED")


async def main():
    print("BWPROBE00:__RUN_ID__:MAIN_STARTED")
    await runloop.sleep_ms(2000)
    print("BWPROBE00:__RUN_ID__:SLEEP_COMPLETED")
    print("BWPROBE00:__RUN_ID__:MAIN_COMPLETED")


runloop.run(main())
`,
    },
    "01": {
      labelKey: "startupProbe01Label",
      fileName: "program.py",
      source: String.raw`"""No-hardware SPIKE startup probe: public API imports plus runloop.

Do not transfer or start this program without the user's explicit approval.
It does not access module_tunnel, print, or control hardware.
"""

import hub
import motor
import runloop
import time

try:
    import json
except ImportError:
    import ujson as json

from hub import light_matrix, port, sound

PORTS = {"A": port.A, "B": port.B, "C": port.C, "D": port.D, "E": port.E, "F": port.F}


async def main():
    while True:
        await runloop.sleep_ms(1000)


runloop.run(main())
`,
    },
    "02": {
      labelKey: "startupProbe02Label",
      fileName: "program.py",
      source: String.raw`"""No-hardware SPIKE startup probe: module_tunnel lookup and callback.

Do not transfer or start this program without the user's explicit approval.
It registers, but never invokes, a receive callback and never sends tunnel data.
It does not print or control hardware.
"""

import hub
import runloop

tunnel = hub.config["module_tunnel"]


def receive(_data):
    pass


tunnel.callback(receive)


async def main():
    while True:
        await runloop.sleep_ms(1000)


runloop.run(main())
`,
    },
  };

  const COBS = {
    /**
     * COBS with the run codes offset by 3, so that no code can be 0x00, 0x01
     * or the 0x02 delimiter. 0xff marks a block that ends without a delimiter
     * byte of its own.
     *
     * This is byte-for-byte the algorithm in
     * overlay/scratch-gui/src/lib/virtual-hub/spike-prime-peripheral.js, which
     * is checked against test/fixtures/spike-cobs-v1.json. Sharing the
     * algorithm is what lets the same fixture judge both, so the extension and
     * the virtual hub cannot drift into agreeing only with themselves.
     */
    encode(input) {
      const output = [0xff];
      let codeIndex = 0;
      let block = 1;
      for (const byte of input) {
        if (byte <= 2) {
          output[codeIndex] = block + 2 + byte * SPIKE3.MAX_BLOCK_SIZE;
          codeIndex = output.length;
          output.push(0xff);
          block = 1;
        } else {
          output.push(byte);
          block++;
          if (block > SPIKE3.MAX_BLOCK_SIZE) {
            codeIndex = output.length;
            output.push(0xff);
            block = 1;
          }
        }
      }
      output[codeIndex] = block + 2;
      return Uint8Array.from(output);
    },

    decode(input) {
      if (!input.length) throw new Error("empty COBS payload");
      const output = [];
      for (let offset = 0; offset < input.length; ) {
        const code = input[offset++];
        if (code <= 2) throw new Error("reserved COBS code");
        const adjusted = code === 0xff ? null : code - 3;
        const delimiter =
          adjusted === null
            ? null
            : Math.floor(adjusted / SPIKE3.MAX_BLOCK_SIZE);
        const block =
          adjusted === null
            ? SPIKE3.MAX_BLOCK_SIZE
            : adjusted % SPIKE3.MAX_BLOCK_SIZE;
        if (delimiter !== null && delimiter > 2)
          throw new Error("invalid COBS delimiter");
        if (offset + block > input.length)
          throw new Error("truncated COBS block");
        for (let i = 0; i < block; i++) output.push(input[offset++]);
        if (delimiter !== null && offset < input.length) output.push(delimiter);
      }
      return Uint8Array.from(output);
    },

    /** Frame a message for the wire: COBS, XOR 0x03, then the 0x02 delimiter. */
    pack(data) {
      const encoded = COBS.encode(data);
      return Uint8Array.from(
        [...encoded].map((byte) => byte ^ SPIKE3.XOR).concat(SPIKE3.DELIMITER)
      );
    },

    /**
     * Undo `pack`. Throws on a frame that is not well formed rather than
     * returning something plausible — a mis-decoded frame becomes wrong sensor
     * values, which is worse than a dropped one.
     */
    unpack(frame) {
      const start = frame[0] === 1 ? 1 : 0;
      if (
        frame.length - start < 2 ||
        frame[frame.length - 1] !== SPIKE3.DELIMITER
      ) {
        throw new Error("unterminated frame");
      }
      const encoded = frame.slice(start, -1);
      for (let i = 0; i < encoded.length; i++) {
        if (encoded[i] >= 1 && encoded[i] <= 3)
          throw new Error("unescaped control byte");
        encoded[i] ^= SPIKE3.XOR;
      }
      return COBS.decode(encoded);
    },
  };

  // ============================================================================
  // TRANSPORTS
  //
  // Four ways to reach a hub, behind two interfaces.
  //
  //   STREAM  (connectPeripheral, disconnect, isConnected, sendMessage{message})
  //           carries the 2.x REPL byte stream. Scratch Link BT (RFCOMM) and
  //           the local WebSocket bridge both provide it.
  //
  //   GATT    (connectPeripheral, disconnect, isConnected, startNotifications,
  //           write) carries SPIKE 3 frames. Scratch Link BLE and the browser's
  //           own Web Bluetooth both provide it.
  //
  // Nothing above this layer knows which of the four is in use; it knows only
  // which of the two interfaces it holds. That is what lets one extension speak
  // to a hub over whichever route the machine actually has.
  // ============================================================================

  /** GATT over Scratch Link. */
  class BLELink extends JSONRPC {
    constructor(
      runtime,
      extensionId,
      peripheralOptions,
      connectCallback,
      resetCallback = null
    ) {
      super();
      this._runtime = runtime;
      this._extensionId = extensionId;
      this._peripheralOptions = peripheralOptions;
      this._connectCallback = connectCallback;
      this._resetCallback = resetCallback;
      this._socket = runtime.getScratchLinkSocket("BLE");
      this._socket.setOnOpen(this.requestPeripheral.bind(this));
      this._socket.setOnClose(this.handleDisconnectError.bind(this));
      this._socket.setOnError(this._handleRequestError.bind(this));
      this._socket.setHandleMessage(this._handleMessage.bind(this));
      this._sendMessage = this._socket.sendMessage.bind(this._socket);
      this._availablePeripherals = {};
      this._connected = false;
      this._characteristicDidChangeCallback = null;
      this._discoverTimeoutID = null;
      this._writeQueue = [];
      this._writeTaskSequence = 0;
      this._writeTaskActive = false;
      this._writeQueueTimer = null;
      this._socket.open();
    }

    get kind() {
      return "gatt";
    }

    requestPeripheral() {
      this._availablePeripherals = {};
      if (this._discoverTimeoutID) window.clearTimeout(this._discoverTimeoutID);
      this._discoverTimeoutID = window.setTimeout(
        this._handleDiscoverTimeout.bind(this),
        15000
      );
      this.sendRemoteRequest("discover", this._peripheralOptions).catch((e) =>
        this._handleRequestError(e)
      );
    }

    connectPeripheral(id) {
      this.sendRemoteRequest("connect", { peripheralId: id })
        .then(() => {
          this._connected = true;
          this._runtime.emit(this._runtime.constructor.PERIPHERAL_CONNECTED);
          this._connectCallback();
        })
        .catch((e) => this._handleRequestError(e));
    }

    disconnect() {
      if (this._connected) this._connected = false;
      if (this._socket.isOpen()) this._socket.close();
      if (this._discoverTimeoutID) window.clearTimeout(this._discoverTimeoutID);
      this._runtime.emit(this._runtime.constructor.PERIPHERAL_DISCONNECTED);
    }

    isConnected() {
      return this._connected;
    }

    startNotifications(
      serviceId,
      characteristicId,
      onCharacteristicChanged = null
    ) {
      this._characteristicDidChangeCallback = onCharacteristicChanged;
      return this.sendRemoteRequest("startNotifications", {
        serviceId,
        characteristicId,
      }).catch((e) => this.handleDisconnectError(e));
    }

    write(
      serviceId,
      characteristicId,
      message,
      encoding = null,
      withResponse = null,
      queueOptions = {}
    ) {
      const params = { serviceId, characteristicId, message };
      if (encoding) params.encoding = encoding;
      if (withResponse !== null) params.withResponse = withResponse;
      return this._enqueueWriteTask(
        () => this.sendRemoteRequest("write", params).catch((e) =>
          this.handleDisconnectError(e)
        ),
        queueOptions
      );
    }

    _enqueueWriteTask(run, options = {}) {
      const priority = Number.isFinite(options.priority) ? options.priority : 0;
      const coalesceKey = options.coalesceKey || null;
      let resolveTask;
      let rejectTask;
      const promise = new Promise((resolve, reject) => {
        resolveTask = resolve;
        rejectTask = reject;
      });
      if (coalesceKey) {
        const queuedIndex = this._writeQueue.findIndex(
          (entry) => entry.coalesceKey === coalesceKey
        );
        if (queuedIndex >= 0) {
          const [superseded] = this._writeQueue.splice(queuedIndex, 1);
          const error = new Error("Queued sensor read was superseded by a newer read");
          error.code = "ERR_BLE_WRITE_SUPERSEDED";
          superseded.reject(error);
        }
      }
      this._writeQueue.push({
        run,
        priority,
        coalesceKey,
        expiresAt: Number.isFinite(options.expiresAt) ? options.expiresAt : null,
        requestToken: options.requestToken || null,
        isValid: typeof options.isValid === "function" ? options.isValid : null,
        beforeRun: typeof options.beforeRun === "function" ? options.beforeRun : null,
        onWriteAttempt: typeof options.onWriteAttempt === "function" ? options.onWriteAttempt : null,
        sequence: this._writeTaskSequence++,
        resolve: resolveTask,
        reject: rejectTask,
      });
      this._writeQueue.sort(
        (a, b) => b.priority - a.priority || a.sequence - b.sequence
      );
      this._drainWriteQueue();
      return promise;
    }

    async _drainWriteQueue() {
      if (this._writeTaskActive) return;
      if (this._writeQueueTimer) {
        clearTimeout(this._writeQueueTimer);
        this._writeQueueTimer = null;
      }
      this._writeTaskActive = true;
      try {
        while (this._writeQueue.length) {
          const now = Date.now();
          let selectedIndex = -1;
          let nextWakeMs = Infinity;
          for (let index = 0; index < this._writeQueue.length;) {
            const entry = this._writeQueue[index];
            let invalid = false;
            try { invalid = Boolean(entry.isValid && !entry.isValid()); } catch (error) { invalid = true; }
            if (invalid) {
              this._writeQueue.splice(index, 1);
              const error = Object.assign(new Error("Queued BLE write was cancelled because its request is stale"), {
                code: "ERR_BLE_WRITE_CANCELLED"
              });
              entry.reject(error);
              continue;
            }
            if (entry.expiresAt !== null && now >= entry.expiresAt) {
              this._writeQueue.splice(index, 1);
              const error = Object.assign(new Error("Queued BLE sensor read expired before transmission"), {
                code: "ERR_BLE_WRITE_EXPIRED"
              });
              entry.reject(error);
              continue;
            }
            let delay = 0;
            try { delay = entry.beforeRun ? Math.max(0, Number(entry.beforeRun()) || 0) : 0; } catch (error) {
              this._writeQueue.splice(index, 1);
              entry.reject(error);
              continue;
            }
            if (delay > 0) {
              nextWakeMs = Math.min(nextWakeMs, delay);
              if (entry.expiresAt !== null) nextWakeMs = Math.min(nextWakeMs, Math.max(1, entry.expiresAt - now));
              index += 1;
              continue;
            }
            selectedIndex = index;
            break;
          }
          if (selectedIndex < 0) {
            if (this._writeQueue.length && Number.isFinite(nextWakeMs)) {
              this._writeQueueTimer = setTimeout(() => {
                this._writeQueueTimer = null;
                this._drainWriteQueue();
              }, Math.max(1, nextWakeMs));
            }
            break;
          }
          const [entry] = this._writeQueue.splice(selectedIndex, 1);
          try {
            if (entry.isValid && !entry.isValid()) {
              throw Object.assign(new Error("Queued BLE write was cancelled before transmission"), {
                code: "ERR_BLE_WRITE_CANCELLED"
              });
            }
            if (entry.onWriteAttempt) entry.onWriteAttempt();
            entry.resolve(await entry.run());
          } catch (error) {
            entry.reject(error);
          }
        }
      } finally {
        this._writeTaskActive = false;
        if (this._writeQueue.length && !this._writeQueueTimer) this._drainWriteQueue();
      }
    }

    cancelQueuedWrite(requestToken, reason = "cancelled") {
      if (!requestToken) return 0;
      let cancelled = 0;
      this._writeQueue = this._writeQueue.filter((entry) => {
        if (entry.requestToken !== requestToken) return true;
        cancelled += 1;
        entry.reject(Object.assign(new Error(`Queued BLE write ${reason}`), {code: "ERR_BLE_WRITE_CANCELLED"}));
        return false;
      });
      if (cancelled && !this._writeTaskActive) this._drainWriteQueue();
      return cancelled;
    }

    didReceiveCall(method, params) {
      switch (method) {
        case "didDiscoverPeripheral":
          this._availablePeripherals[params.peripheralId] = params;
          this._runtime.emit(
            this._runtime.constructor.PERIPHERAL_LIST_UPDATE,
            this._availablePeripherals
          );
          if (this._discoverTimeoutID)
            window.clearTimeout(this._discoverTimeoutID);
          break;
        case "userDidPickPeripheral":
          this._availablePeripherals[params.peripheralId] = params;
          this._runtime.emit(
            this._runtime.constructor.USER_PICKED_PERIPHERAL,
            this._availablePeripherals
          );
          if (this._discoverTimeoutID)
            window.clearTimeout(this._discoverTimeoutID);
          break;
        case "userDidNotPickPeripheral":
          this._runtime.emit(this._runtime.constructor.PERIPHERAL_SCAN_TIMEOUT);
          if (this._discoverTimeoutID)
            window.clearTimeout(this._discoverTimeoutID);
          break;
        case "characteristicDidChange":
          if (this._characteristicDidChangeCallback) {
            this._characteristicDidChangeCallback(params.message);
          }
          break;
        case "ping":
          return 42;
        default:
          break;
      }
      return null;
    }

    handleDisconnectError() {
      if (!this._connected) return;
      this.disconnect();
      if (this._resetCallback) this._resetCallback();
      this._runtime.emit(
        this._runtime.constructor.PERIPHERAL_CONNECTION_LOST_ERROR,
        {
          message: `Scratch lost connection to`,
          extensionId: this._extensionId,
        }
      );
    }

    _handleRequestError() {
      this._runtime.emit(this._runtime.constructor.PERIPHERAL_REQUEST_ERROR, {
        message: `Scratch lost connection to`,
        extensionId: this._extensionId,
      });
    }

    _handleDiscoverTimeout() {
      if (this._discoverTimeoutID) window.clearTimeout(this._discoverTimeoutID);
      this._runtime.emit(this._runtime.constructor.PERIPHERAL_SCAN_TIMEOUT);
    }
  }

  /**
   * GATT over the browser's own Web Bluetooth.
   *
   * Unlike the Scratch Link transports this one cannot enumerate peripherals
   * into Scratch's chooser: `navigator.bluetooth.requestDevice` opens the
   * browser's own chooser and must be called from a user gesture. So `scan()`
   * here goes straight to that chooser and reports the single device the user
   * picked as both the discovery result and the connection.
   */
  class WebBLELink {
    constructor(
      runtime,
      extensionId,
      connectCallback,
      resetCallback = null,
      errorCallback = null,
      selectedHubModel = "auto"
    ) {
      this._runtime = runtime;
      this._extensionId = extensionId;
      this._connectCallback = connectCallback;
      this._resetCallback = resetCallback;
      this._errorCallback = errorCallback;
      this._selectedHubModel = selectedHubModel;
      this._protocol = null;
      this._serviceUUID = null;
      this._characteristicUUID = null;
      this._device = null;
      this._server = null;
      this._rx = null;
      this._tx = null;
      this._connected = false;
      this._characteristicDidChangeCallback = null;
      this._deviceDisconnectListener = null;
      this._characteristicChangedListener = null;
      // Keep one serialized queue for each GATT connection. LWP3 motor
      // commands can overtake queued sensor reads, while each protocol frame
      // remains atomic and its BLE fragments cannot interleave.
      this._writeQueue = [];
      this._writeTaskSequence = 0;
      this._writeTaskActive = false;
      this._writeQueueTimer = null;
      this._writeChain = Promise.resolve();
      this._maxPacketSize = 20;
      this._activeWriteContext = null;
      this._lastWriteContext = null;
    }

    get kind() {
      return "gatt";
    }

    get protocol() {
      return this._protocol;
    }

    static available() {
      return typeof navigator !== "undefined" && Boolean(navigator.bluetooth);
    }

    async requestPeripheral() {
      if (!WebBLELink.available()) {
        throw new Error("Web Bluetooth is not available in this browser");
      }
      // Advertised names are editable and are not a model identity. Let the
      // chooser discover either protocol, then identify the selected device
      // from the service and a response from the hub itself.
      this._device = await navigator.bluetooth.requestDevice({
        filters: [
          { services: [SPIKE3.SERVICE_LC] },
          { services: [LWP3.SERVICE] },
        ],
        optionalServices: [SPIKE3.SERVICE_LC, LWP3.SERVICE],
      });
      this._deviceDisconnectListener = (event) => {
        this._connected = false;
        this._removeListeners();
        if (this._resetCallback) {
          this._resetCallback({
            origin: "gattserverdisconnected",
            requested: false,
            eventType: event?.type || "gattserverdisconnected",
            messageContext:
              this._activeWriteContext || this._lastWriteContext || null,
          });
        }
        this._runtime.emit(this._runtime.constructor.PERIPHERAL_DISCONNECTED);
      };
      this._device.addEventListener(
        "gattserverdisconnected",
        this._deviceDisconnectListener
      );
      return this._device;
    }

    async connectPeripheral() {
      if (!this._device) await this.requestPeripheral();
      this._server = await this._device.gatt.connect();
      const preferredServices =
        this._selectedHubModel === "essential"
          ? [LWP3.SERVICE, SPIKE3.SERVICE_LC]
          : [SPIKE3.SERVICE_LC, LWP3.SERVICE];
      let service = null;
      let serviceUUID = null;
      let lastServiceError = null;
      for (const candidate of preferredServices) {
        try {
          service = await this._server.getPrimaryService(candidate);
          serviceUUID = candidate;
          break;
        } catch (error) {
          lastServiceError = error;
        }
      }
      if (!service) {
        throw new Error(
          `Selected hub exposes neither SPIKE nor LWP3 service: ${lastServiceError?.message || "service unavailable"}`
        );
      }
      if (serviceUUID === LWP3.SERVICE) {
        this._protocol = "lwp3";
        this._serviceUUID = LWP3.SERVICE;
        this._characteristicUUID = LWP3.CHARACTERISTIC;
        this._rx = await service.getCharacteristic(LWP3.CHARACTERISTIC);
        this._tx = this._rx;
      } else {
        this._protocol = "spike3";
        this._serviceUUID = SPIKE3.SERVICE_LC;
        this._characteristicUUID = SPIKE3.TX_CHAR_LC;
        this._rx = await service.getCharacteristic(SPIKE3.RX_CHAR_LC);
        this._tx = await service.getCharacteristic(SPIKE3.TX_CHAR_LC);
      }
      await this._tx.startNotifications();
      this._characteristicChangedListener = (event) => {
        if (!this._characteristicDidChangeCallback) return;
        const view = event.target.value;
        const bytes = new Uint8Array(
          view.buffer,
          view.byteOffset,
          view.byteLength
        );
        this._characteristicDidChangeCallback(
          this._protocol === "lwp3"
            ? Uint8Array.from(bytes)
            : Base64Util.uint8ArrayToBase64(bytes)
        );
      };
      this._tx.addEventListener(
        "characteristicvaluechanged",
        this._characteristicChangedListener
      );
      this._connected = true;
      this._runtime.emit(this._runtime.constructor.PERIPHERAL_CONNECTED);
      if (this._connectCallback) await this._connectCallback(this);
    }

    disconnect({
      origin = "user-requested",
      error = null,
      messageContext = null,
    } = {}) {
      const wasConnected = this._connected;
      this._connected = false;
      if (this._writeQueueTimer) clearTimeout(this._writeQueueTimer);
      this._writeQueueTimer = null;
      for (const entry of this._writeQueue.splice(0)) {
        entry.reject(Object.assign(new Error("BLE connection closed before queued write"), {
          code: "ERR_BLE_WRITE_CANCELLED"
        }));
      }
      // Remove the listener before calling GATT.disconnect(). That call can
      // synchronously trigger gattserverdisconnected in test doubles and may
      // otherwise make our own write failure or user request look like a
      // remote disconnect.
      this._removeListeners();
      try {
        if (this._device && this._device.gatt && this._device.gatt.connected) {
          this._device.gatt.disconnect();
        }
      } catch (e) {
        // A disconnect that fails because the device already went away is the
        // outcome we wanted.
      }
      if (wasConnected && this._resetCallback) {
        this._resetCallback({
          origin,
          requested: origin === "user-requested",
          error,
          messageContext,
        });
      }
      this._runtime.emit(this._runtime.constructor.PERIPHERAL_DISCONNECTED);
    }

    _removeListeners() {
      if (
        this._device &&
        typeof this._device.removeEventListener === "function" &&
        this._deviceDisconnectListener
      ) {
        this._device.removeEventListener(
          "gattserverdisconnected",
          this._deviceDisconnectListener
        );
      }
      if (
        this._tx &&
        typeof this._tx.removeEventListener === "function" &&
        this._characteristicChangedListener
      ) {
        this._tx.removeEventListener(
          "characteristicvaluechanged",
          this._characteristicChangedListener
        );
      }
      this._deviceDisconnectListener = null;
      this._characteristicChangedListener = null;
      this._characteristicDidChangeCallback = null;
    }

    isConnected() {
      return this._connected;
    }

    startNotifications(
      serviceId,
      characteristicId,
      onCharacteristicChanged = null
    ) {
      this._characteristicDidChangeCallback = onCharacteristicChanged;
      return Promise.resolve();
    }

    /**
     * Writes are serialised and split to the negotiated packet size: a GATT
     * write longer than the MTU is rejected outright rather than fragmented.
     */
    write(
      serviceId,
      characteristicId,
      message,
      encoding = null,
      messageContext = null,
      queueOptions = {}
    ) {
      const bytes =
        encoding === "base64"
          ? Base64Util.base64ToUint8Array(message)
          : Uint8Array.from(message);
      if (this._protocol === "lwp3") {
        // LWP3 messages are sent directly, as one UART protocol message. In
        // contrast, SPIKE 3 uses COBS frames fragmented by its negotiated MTU.
        const write = this._enqueueWriteTask(
          () => {
            if (!this._rx || !this._connected) {
              throw new Error("LWP3 characteristic is unavailable");
            }
            return this._rx.writeValueWithoutResponse
              ? this._rx.writeValueWithoutResponse(bytes)
              : this._rx.writeValue(bytes);
          },
          queueOptions
        );
        this._writeChain = write.catch(() => {});
        return write;
      }
      const write = this._enqueueWriteTask(
        async () => {
          let writeAttempted = false;
          try {
          if (!this._rx || !this._connected) {
            const error = new Error(
              "SPIKE BLE RX characteristic is unavailable"
            );
            error.code = "ERR_HUB_NOT_CONNECTED";
            throw error;
          }
          // The official BLE transport permits one encoded frame to be sent
          // as sequential writes no larger than max_packet_size.
          const packetCount = Math.ceil(bytes.length / this._maxPacketSize);
          for (let i = 0; i < bytes.length; i += this._maxPacketSize) {
            const chunk = bytes.slice(i, i + this._maxPacketSize);
            const context = {
              ...messageContext,
              packetIndex: Math.floor(i / this._maxPacketSize),
              packetCount,
              packetLength: chunk.length,
            };
            this._activeWriteContext = context;
            this._lastWriteContext = context;
            writeAttempted = true;
            if (this._rx.writeValueWithoutResponse) {
              await this._rx.writeValueWithoutResponse(chunk);
            } else {
              await this._rx.writeValue(chunk);
            }
            this._lastWriteContext = {
              ...context,
              status: "write-completed",
              completedAt: Date.now(),
            };
            this._activeWriteContext = null;
          }
          } catch (error) {
          // A failed chunk can leave the hub with a partial COBS frame. Stop
          // using this connection so later commands cannot be appended to it.
          const context = this._activeWriteContext || {
            ...messageContext,
            packetIndex: null,
            packetCount: Math.ceil(bytes.length / this._maxPacketSize),
            packetLength: null,
          };
          const origin = writeAttempted
            ? "ble-write-exception"
            : "write-precondition-failure";
          this._activeWriteContext = null;
          if (this._errorCallback) this._errorCallback(error, context);
          this.disconnect({ origin, error, messageContext: context });
          throw error;
          }
        },
        queueOptions
      );
      this._writeChain = write.catch(() => {});
      return write;
    }

    _enqueueWriteTask(run, options = {}) {
      const priority = Number.isFinite(options.priority) ? options.priority : 0;
      const coalesceKey = options.coalesceKey || null;
      let resolveTask;
      let rejectTask;
      const promise = new Promise((resolve, reject) => {
        resolveTask = resolve;
        rejectTask = reject;
      });
      if (coalesceKey) {
        const queuedIndex = this._writeQueue.findIndex(
          (entry) => entry.coalesceKey === coalesceKey
        );
        if (queuedIndex >= 0) {
          const [superseded] = this._writeQueue.splice(queuedIndex, 1);
          const error = new Error("Queued sensor read was superseded by a newer read");
          error.code = "ERR_BLE_WRITE_SUPERSEDED";
          superseded.reject(error);
        }
      }
      this._writeQueue.push({
        run,
        priority,
        coalesceKey,
        expiresAt: Number.isFinite(options.expiresAt) ? options.expiresAt : null,
        requestToken: options.requestToken || null,
        isValid: typeof options.isValid === "function" ? options.isValid : null,
        beforeRun: typeof options.beforeRun === "function" ? options.beforeRun : null,
        onWriteAttempt: typeof options.onWriteAttempt === "function" ? options.onWriteAttempt : null,
        sequence: this._writeTaskSequence++,
        resolve: resolveTask,
        reject: rejectTask,
      });
      this._writeQueue.sort(
        (a, b) => b.priority - a.priority || a.sequence - b.sequence
      );
      this._drainWriteQueue();
      return promise;
    }

    async _drainWriteQueue() {
      if (this._writeTaskActive) return;
      if (this._writeQueueTimer) {
        clearTimeout(this._writeQueueTimer);
        this._writeQueueTimer = null;
      }
      this._writeTaskActive = true;
      try {
        while (this._writeQueue.length) {
          const now = Date.now();
          let selectedIndex = -1;
          let nextWakeMs = Infinity;
          for (let index = 0; index < this._writeQueue.length;) {
            const entry = this._writeQueue[index];
            let invalid = false;
            try { invalid = Boolean(entry.isValid && !entry.isValid()); } catch (error) { invalid = true; }
            if (invalid) {
              this._writeQueue.splice(index, 1);
              entry.reject(Object.assign(new Error("Queued BLE write was cancelled because its request is stale"), {
                code: "ERR_BLE_WRITE_CANCELLED"
              }));
              continue;
            }
            if (entry.expiresAt !== null && now >= entry.expiresAt) {
              this._writeQueue.splice(index, 1);
              entry.reject(Object.assign(new Error("Queued BLE sensor read expired before transmission"), {
                code: "ERR_BLE_WRITE_EXPIRED"
              }));
              continue;
            }
            let delay = 0;
            try { delay = entry.beforeRun ? Math.max(0, Number(entry.beforeRun()) || 0) : 0; } catch (error) {
              this._writeQueue.splice(index, 1);
              entry.reject(error);
              continue;
            }
            if (delay > 0) {
              nextWakeMs = Math.min(nextWakeMs, delay);
              if (entry.expiresAt !== null) nextWakeMs = Math.min(nextWakeMs, Math.max(1, entry.expiresAt - now));
              index += 1;
              continue;
            }
            selectedIndex = index;
            break;
          }
          if (selectedIndex < 0) {
            if (this._writeQueue.length && Number.isFinite(nextWakeMs)) {
              this._writeQueueTimer = setTimeout(() => {
                this._writeQueueTimer = null;
                this._drainWriteQueue();
              }, Math.max(1, nextWakeMs));
            }
            break;
          }
          const [entry] = this._writeQueue.splice(selectedIndex, 1);
          try {
            if (entry.isValid && !entry.isValid()) {
              throw Object.assign(new Error("Queued BLE write was cancelled before transmission"), {
                code: "ERR_BLE_WRITE_CANCELLED"
              });
            }
            if (entry.onWriteAttempt) entry.onWriteAttempt();
            entry.resolve(await entry.run());
          } catch (error) {
            entry.reject(error);
          }
        }
      } finally {
        this._writeTaskActive = false;
        if (this._writeQueue.length && !this._writeQueueTimer) this._drainWriteQueue();
      }
    }

    cancelQueuedWrite(requestToken, reason = "cancelled") {
      if (!requestToken) return 0;
      let cancelled = 0;
      this._writeQueue = this._writeQueue.filter((entry) => {
        if (entry.requestToken !== requestToken) return true;
        cancelled += 1;
        entry.reject(Object.assign(new Error(`Queued BLE write ${reason}`), {code: "ERR_BLE_WRITE_CANCELLED"}));
        return false;
      });
      if (cancelled && !this._writeTaskActive) this._drainWriteQueue();
      return cancelled;
    }

    setMaxPacketSize(size) {
      if (size > 0) this._maxPacketSize = size;
    }
  }

  /**
   * STREAM over a local WebSocket relay.
   *
   * The relay speaks to the hub's USB or Bluetooth serial port on the user's
   * machine and forwards bytes both ways, which is how a browser with neither
   * Scratch Link nor Web Bluetooth still reaches a 2.x hub.
   */
  class BridgeLink {
    constructor(
      runtime,
      extensionId,
      connectCallback,
      resetCallback = null,
      messageCallback = null
    ) {
      this._runtime = runtime;
      this._extensionId = extensionId;
      this._connectCallback = connectCallback;
      this._resetCallback = resetCallback;
      this._messageCallback = messageCallback;
      this._ws = null;
      this._connected = false;
      this._url = "localhost:8081";
    }

    get kind() {
      return "stream";
    }

    setURL(url) {
      this._url = String(url || "").trim() || "localhost:8081";
    }

    connectPeripheral() {
      const raw = this._url;
      const url = /^wss?:\/\//.test(raw) ? raw : `ws://${raw}`;
      return new Promise((resolve, reject) => {
        let ws;
        try {
          // eslint-disable-next-line extension/check-can-fetch -- the address is a local relay the user typed into the `connect to bridge at` block, so the choice of host IS the user's action; canFetch would prompt for permission the user just granted. Same reasoning as legospike_bridge.js, which this absorbed.
          ws = new WebSocket(url);
        } catch (e) {
          reject(e);
          return;
        }
        this._ws = ws;
        ws.onopen = () => {
          this._connected = true;
          this._runtime.emit(this._runtime.constructor.PERIPHERAL_CONNECTED);
          if (this._connectCallback) this._connectCallback();
          resolve();
        };
        ws.onclose = () => {
          const was = this._connected;
          this._connected = false;
          if (this._resetCallback) this._resetCallback();
          if (was)
            this._runtime.emit(
              this._runtime.constructor.PERIPHERAL_DISCONNECTED
            );
        };
        ws.onerror = () => {
          this._connected = false;
          reject(new Error(`could not reach the bridge at ${url}`));
        };
        ws.onmessage = (event) => {
          if (!this._messageCallback) return;
          const text = typeof event.data === "string" ? event.data : "";
          // The stream hub expects what Scratch Link hands it: base64.
          this._messageCallback({
            message: Base64Util.uint8ArrayToBase64(
              new TextEncoder().encode(text)
            ),
          });
        };
      });
    }

    disconnect() {
      this._connected = false;
      if (this._ws) {
        try {
          this._ws.close();
        } catch (e) {
          // Already closed.
        }
        this._ws = null;
      }
    }

    isConnected() {
      return this._connected && this._ws && this._ws.readyState === 1;
    }

    sendMessage(options) {
      if (!this.isConnected()) return Promise.resolve();
      // The REPL hands every link what Scratch Link takes: base64 of the
      // text. The relay forwards text to the hub's serial port as it is (and
      // ws.onmessage above reads the hub's text as it is), so the base64 has
      // to come off here, or the hub's REPL is sent base64 and runs nothing.
      const text =
        options.encoding === "base64"
          ? new TextDecoder().decode(
              Base64Util.base64ToUint8Array(options.message)
            )
          : options.message;
      this._ws.send(text);
      return Promise.resolve();
    }
  }

  // ============================================================================
  // CONSTANTS
  // ============================================================================
  const iconURI =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAFAAAABQCAYAAACOEfKtAAAABGdBTUEAALGPC/xhBQAAADhlWElmTU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAAqACAAQAAAABAAAAUKADAAQAAAABAAAAUAAAAAASKG51AAAEUUlEQVR4Ae2cTWgTURDHZxORatUeFLUeqtaThSDFHopQ1HoQhB4LigjWq3pTEbUXK+LHUb2qICrYkwiCF7UUpYdq0UA9iFVbaFXqoWq1CMm6/022SZNsnsmb3X2kM7Dp5s17k5lf5r15KewjEhECQkAICAEhIASEgBBYjAQs7qB7r9zvoLR90rbtNsd2I7f9Ku1NWZY1TDHrat+pA4NV2ig5jBVg76W7Z2yyLpBts9ot6XkVjY5TabKot+/0wYtVDC85hC1QN/NS6efxeDzW2ZGg1kQzraivK/mhYTf+mp2jkeQYPR1MUiqVSlM8tosrE2NswWDaErnwOtpbjIGH+PBFwid8sfARSwxX3GwAs2uem3lcznHbwayAeL5y2F/CYSRrwy0YUU3b77NEt4aIkpMZbxIbiHraiVbX5yLM842tuHECzHka8h3gHe8n+jmX++CB90SvJ4iudS+EmOvBc8c2hXncqc4KMg/w2pqIbh/KXLhHG3RBSk0A9KbtsZ2ZbMO0xT3E02Xe8b/WBEB+LP9vsSYAomBArg8QYT3EhXuIp8u843+tiSKCaouCMTxOdPhODtJKZx8PXZBSEwCx5qHaqrYxQYCsCYAAA4gn9gSBqLzNmlgDy4cYrFYAavKNfgqPFvxDqMX5uV9OKu1fzhaDTjJQE6IAFICaBDSHR78Gqta8wgAr7V84nvm9TGFNoOFloF/1DLpdE5BquGSgipBCLwAVgFRqAagipNCHtwb6Vc+g2xUAdNWSgZoEw8vAoKutn31NQKrhkoEqQgq9AFQAUqkFoIqQQh/eGhh0tfWzrwCgq5YM1CQYXgb6OepXPStt97MfcLtkoCZgASgANQloDo9+DfSrnpW2a4KodrhM4WrJZcdFn4F+AfhVYb/+EbVLBmqCF4ACUJOA5nBz10C/KqwZMPdwmcKaRAWgANQkoDncyDXw1ZsPhOvb9Iwb3to1DbR92xb30oyXfbhRAPFYav+jlzT26cuCQCcmpwnX23efqbtrh1FPghoF0IPXsGo57d3dSpub1rkgP45/pSfPRlyw6NOzv3MB4CjfGFNEMGWReYB39Mg+Smzd6GYanrDEPdqgQx/0NUWMAggoyLxldUuL+KANOogALMJD8wXDm7YlusxPaa+4lOoTdpsxGRh24FyfZwxAbFUgKBh+4um8vn79wmw3BiD2eRBU2z9zf4sYoA06iNe3qFMEDUYBbN60nmZ+/KYbNx9T0tnzYV+IC/dogw59TAJo1D4Qm2RvL/jg4YuifAI89DFJOAFOOYE1ImPyTseoKFaMwyYZ2xRcXrXl+ikH37ICX1mEDSDOpnLOY+nCCUE45EZHgvrdC98g7jlaOg7mjeVbA52DvZzHBtM4XmlwaNRdu/I+J9JbZB58gm/wEYeQcTlU8Kikntlzl++dtdL2efd4JT1TgYx24Zl6+JgX8WI7/s6LW/4KASEgBISAEBACQkAILC4C/wDBL1fytvgQdgAAAABJRU5ErkJggg==";

  const BTSendRateMax = 40;
  const SpikePorts = ["A", "B", "C", "D", "E", "F"];
  const SpikeMotorStopMode = { float: 0, brake: 1, hold: 2 };
  const SpikeOrientation = {
    front: 1,
    back: 2,
    up: 3,
    down: 4,
    rightside: 5,
    leftside: 6,
  };
  const HubSoundFiles = [
    "menu_click",
    "menu_fastback",
    "menu_program_start",
    "menu_program_stop",
    "menu_shutdown",
    "startup",
  ];
  const ColorEmojiMap = {
    "⚫": 0,
    "🟣": 1,
    "🟪": 2,
    "🔵": 3,
    "🔷": 4,
    "🟢": 5,
    "🟩": 6,
    "🟡": 7,
    "🟠": 8,
    "🔴": 9,
    "⚪": 10,
  };
  const DisplayPatterns = {
    heart: "960000960960a60960960000960",
    smile: "760076000078000076000760",
    sad: "760076000087600076000760",
    angry: "970079000087600079000970",
    surprised: "760076000999900076000760",
    wink: "760070000078000076000760",
    arrow_up: "060060060686060606000000",
    arrow_down: "000060606068606060606000",
    arrow_left: "000060068006000060000000",
    arrow_right: "000600000680600060000000",
    check: "000000080000806080000000",
    x: "970000970000090000970000970",
    square: "979797900009900099000979797",
    triangle: "060060606996999999600000",
    diamond: "060060606906906060000600",
    plus: "060000600999996060000600",
    minus: "000000000999999000000000",
    dot: "000000000000a00000000000000",
    frame: "979797900009900099000979797",
    spiral: "979797060000900009000979797",
  };
  const CenterLEDColors = {
    OFF: 0,
    PINK: 1,
    PURPLE: 2,
    BLUE: 3,
    TEAL: 4,
    GREEN: 5,
    LIME: 6,
    YELLOW: 7,
    ORANGE: 8,
    RED: 9,
    WHITE: 10,
    GREY: 11,
  };
  const SoundWaveforms = {
    sin: "hub.sound.SOUND_SIN",
    square: "hub.sound.SOUND_SQUARE",
    triangle: "hub.sound.SOUND_TRIANGLE",
    sawtooth: "hub.sound.SOUND_SAWTOOTH",
  };

  // ============================================================================
  // MOTOR SETTING CLASS
  // ============================================================================
  class SpikeMotorSetting {
    constructor() {
      this._speed = 75;
      this._stopMode = SpikeMotorStopMode.brake;
      this._stallDetection = true;
      this._acceleration = "medium";
    }
    get speed() {
      return this._speed;
    }
    set speed(value) {
      this._speed = MathUtil.clamp(value, -100, 100);
    }
    get stopMode() {
      return this._stopMode;
    }
    set stopMode(value) {
      if (value >= 0 && value <= 2) this._stopMode = value;
    }
    get stallDetection() {
      return this._stallDetection;
    }
    set stallDetection(value) {
      this._stallDetection = value;
    }
    get acceleration() {
      return this._acceleration;
    }
    set acceleration(value) {
      if (Object.prototype.hasOwnProperty.call(PRIME_ACCELERATION, value)) {
        this._acceleration = value;
      }
    }
  }

  // ============================================================================
  // SPIKE PRIME PERIPHERAL CLASS
  // ============================================================================
  class SpikePrime {
    constructor(runtime, extensionId) {
      this._runtime =
        runtime ||
        (typeof globalThis.vm !== "undefined" ? globalThis.vm.runtime : null);
      this._extensionId = extensionId;
      this._remainingText = "";
      this._firmware = null;
      this._hardwareVariant = null;

      this._sensors = {
        buttons: [null, null, null, null],
        angle: { pitch: null, roll: null, yaw: null },
        acceleration: { x: null, y: null, z: null },
        accelerationFiltered: { x: null, y: null, z: null },
        gyro: { x: null, y: null, z: null },
        gyroFiltered: { x: null, y: null, z: null },
        orientation: null,
        battery: null,
        temperature: null,
        hubTemp: null,
        power: { current: null, voltage: null },
        gestures: {
          tapped: false,
          doubletapped: false,
          shake: false,
          freefall: false,
        },
        motorPositions: {},
      };

      this._portValues = {};
      this._pixelBrightness = 100;
      this._motorSettings = {
        A: new SpikeMotorSetting(),
        B: new SpikeMotorSetting(),
        C: new SpikeMotorSetting(),
        D: new SpikeMotorSetting(),
        E: new SpikeMotorSetting(),
        F: new SpikeMotorSetting(),
      };

      this._movementMotors = ["A", "B"];
      this._timer = { start: Date.now(), current: 0 };
      this._volume = 100;
      this._replHistory = [];
      this._replOutput = "";

      this._bt = null;
      this._rateLimiter = new RateLimiter(BTSendRateMax);
      this._openRequests = {};
      this._pythonAvailable = false;
      this._sensorLoopRunning = false;

      this.reset = this.reset.bind(this);
      this._onConnect = this._onConnect.bind(this);
      this._onMessage = this._onMessage.bind(this);

      // The router owns the peripheral registration now: scratch-vm keeps one
      // peripheral per extension id, and this hub is one of two that can be
      // the active one. PROJECT_STOP_ALL still binds here, because stopping is
      // per-hub and harmless on the idle one.
      if (this._runtime && typeof this._runtime.on === "function") {
        this._runtime.on("PROJECT_STOP_ALL", this.stopAll.bind(this));
      }

      setInterval(() => {
        this._timer.current = (Date.now() - this._timer.start) / 1000;
      }, 10);
    }

    get protocol() {
      return "repl";
    }

    /**
     * The 2.x firmware reports its version through `hub.info()` over the same
     * REPL stream, so unlike SPIKE 3 there is no version in a handshake. It is
     * filled in by the status parser when the hub volunteers it.
     */
    get firmwareVersion() {
      return this._firmware || null;
    }

    /** Give this hub the stream transport it should talk over. */
    attach(link) {
      this._bt = link;
    }

    // Getters
    get angle() {
      return this._sensors.angle;
    }
    get orientation() {
      return this._sensors.orientation;
    }
    get portValues() {
      return this._portValues;
    }
    get pixelBrightness() {
      return this._pixelBrightness;
    }
    set pixelBrightness(value) {
      this._pixelBrightness = value;
    }
    get motorSettings() {
      return this._motorSettings;
    }
    get acceleration() {
      return this._sensors.acceleration;
    }
    get accelerationFiltered() {
      return this._sensors.accelerationFiltered;
    }
    get gyro() {
      return this._sensors.gyro;
    }
    get gyroFiltered() {
      return this._sensors.gyroFiltered;
    }
    get battery() {
      return this._sensors.battery;
    }
    get temperature() {
      return this._sensors.temperature;
    }
    get hubTemp() {
      return this._sensors.hubTemp;
    }
    get power() {
      return this._sensors.power;
    }
    get gestures() {
      return this._sensors.gestures;
    }
    get movementMotors() {
      return this._movementMotors;
    }
    get timer() {
      return this._timer.current;
    }
    get volume() {
      return this._volume;
    }
    get replOutput() {
      return this._replOutput;
    }
    get replHistory() {
      return this._replHistory;
    }

    stopAll() {
      if (!this.isConnected()) return;
      this.stopAllMotors();
      this.stopSound();
    }

    stopSound() {
      this.sendPythonCommand("import hub; hub.sound.stop()");
    }

    stopAllMotors() {
      this.sendPythonCommand(
        'import hub; [hub.port[p].motor.stop() for p in "ABCDEF" if hasattr(hub.port[p], "motor")]'
      );
    }

    /**
     * Scratch Link's Bluetooth Classic discovery, filtered to the device class
     * a SPIKE hub advertises over RFCOMM. Kept as the hub's own scan so that
     * the 2.x path behaves exactly as it did before the transports were split
     * out; the router calls this when it picks this mode.
     */
    scan() {
      if (this._bt) this._bt.disconnect();
      this._bt = new BT(
        this._runtime,
        this._extensionId,
        { majorDeviceClass: 8, minorDeviceClass: 1 },
        this._onConnect,
        this.reset,
        this._onMessage
      );
    }

    connect(id) {
      if (this._bt) this._bt.connectPeripheral(id);
    }

    disconnect() {
      if (this._bt) this._bt.disconnect();
      this.reset();
    }

    reset() {
      this._remainingText = "";
      this._firmware = null;
      this._hardwareVariant = null;
      this._sensors = {
        buttons: [null, null, null, null],
        angle: { pitch: null, roll: null, yaw: null },
        acceleration: { x: null, y: null, z: null },
        accelerationFiltered: { x: null, y: null, z: null },
        gyro: { x: null, y: null, z: null },
        gyroFiltered: { x: null, y: null, z: null },
        orientation: null,
        battery: null,
        temperature: null,
        hubTemp: null,
        power: { current: null, voltage: null },
        gestures: {
          tapped: false,
          doubletapped: false,
          shake: false,
          freefall: false,
        },
        motorPositions: {},
      };
      this._portValues = {};
      this._pythonAvailable = false;
      this._sensorLoopRunning = false;
      this._timer.start = Date.now();
      this._timer.current = 0;
      this._replOutput = "";
      this._replHistory = [];
    }

    isConnected() {
      return this._bt ? this._bt.isConnected() : false;
    }

    sendJSON(json, useLimiter = false) {
      const jsonText = JSON.stringify(json);
      return this.sendRaw(`${jsonText}\r`, useLimiter, json.i);
    }

    /**
     * Scratch Link's RFCOMM `send` takes base64 and an explicit encoding.
     *
     * This extension used to pass the raw text with no encoding field, which
     * is not the protocol — spikeprimeBTC, the extension it shared a hub and
     * a vocabulary with, had always done it correctly. Merging the two forced
     * the difference into the open, and the correct one wins: the virtual
     * Classic transport refuses anything else
     * (test/virtual-spike-classic-extension-e2e.test.mjs), which is how the
     * discrepancy surfaced at all.
     */
    sendRaw(text, useLimiter = false, id = null) {
      if (!this.isConnected()) return Promise.resolve();
      if (useLimiter) {
        return whenSlot(
          this._rateLimiter,
          () => this.isConnected(),
          () => this.sendRaw(text, false, id)
        );
      }

      const options = {
        message: Base64Util.uint8ArrayToBase64(new TextEncoder().encode(text)),
        encoding: "base64",
      };

      if (!id) return this._bt.sendMessage(options);
      const promise = new Promise((resolve, reject) => {
        this._openRequests[id] = { resolve, reject };
      });
      this._bt.sendMessage(options);
      return promise;
    }

    // Change needsResponse default to false for all streaming commands
    sendCommand(method, params, needsResponse = false) {
      // Set default to false
      if (needsResponse) {
        const id = Math.random().toString(36).slice(-4);
        return this.sendJSON({ i: id, m: method, p: params });
      }
      // Sending without an "i" (id) tells the hub we don't need a confirmation
      return this.sendJSON({ m: method, p: params });
    }

    sendPythonCommand(pythonCode) {
      return this.sendRaw(`${pythonCode}\r\n`);
    }

    sendReplCommand(pythonCode) {
      this._replHistory.push(pythonCode);
      if (this._replHistory.length > 50) this._replHistory.shift();
      const wrappedCode = `
try:
    _result = eval("${pythonCode.replace(/"/g, '\\"')}")
    if _result is not None:
        print(f">>> {_result}")
    else:
        exec("${pythonCode.replace(/"/g, '\\"')}")
        print(">>> Command executed")
except Exception as e:
    print(f">>> Error: {e}")
`;
      return this.sendPythonCommand(wrappedCode);
    }

    _onConnect() {
      this.sendRaw("\x03");
      setTimeout(() => {
        this.sendRaw('import hub\r\nprint("PYTHON_AVAILABLE")\r\n');
        // Ask the hub what it is. `hub.info()` gives the firmware tuple and
        // the hardware variant, which is how a SPIKE Prime hub is told from a
        // Robot Inventor one — they run the same firmware line and differ only
        // here. Printed on a tagged line so the stream parser can pick it out
        // without disturbing anything else the REPL emits.
        this.sendRaw(
          'import hub\r\ntry:\r\n print("HUBINFO:%s|%s" % (".".join(str(x) for x in hub.info()["firmware_version"]), hub.info().get("hardware_variant","")))\r\nexcept Exception as e:\r\n print("HUBINFO:|")\r\n'
        );
        this.sendCommand("trigger_current_state", {}, false);
      }, 250);
    }

    _initializeContinuousSensorMonitoring() {
      if (!this._pythonAvailable || this._sensorLoopRunning) return;
      this._sensorLoopRunning = true;

      const sensorScript = `
import hub, utime
def continuous_sensor_loop():
    while True:
        try:
            yaw_angle, pitch_angle, roll_angle = hub.motion.position()
            accel_x, accel_y, accel_z = hub.motion.accelerometer()
            orientation = hub.motion.orientation()
            battery_temp = hub.battery.temperature()
            hub_temp = hub.temperature()
            sup = hub.supervision.info()
            current = sup.get('continuous_current', 0)
            voltage = hub.battery.voltage()
            motor_data = {}
            for port in 'ABCDEF':
                if hasattr(hub.port[port], 'motor'):
                    try:
                        speed, rel_deg, abs_deg, pwm = hub.port[port].motor.get()
                        motor_data[port] = f"{speed},{rel_deg},{abs_deg},{pwm}"
                    except: pass
            motor_str = "|".join([f"{k}:{v}" for k, v in motor_data.items()])
            print(f"SENSORS:{yaw_angle},{pitch_angle},{roll_angle}|{accel_x},{accel_y},{accel_z}|{orientation}|{battery_temp},{hub_temp}|{motor_str}|P:{current},{voltage}")
            for gesture in ['tapped', 'doubletapped', 'shake', 'freefall']:
                if hub.motion.was_gesture(gesture):
                    print(f"GESTURE:{gesture.upper()}")
        except: pass
        utime.sleep_ms(100)
continuous_sensor_loop()
`;
      this.sendPythonCommand(sensorScript);
    }

    _onMessage(params) {
      const message = params.message;
      const data = Base64Util.base64ToUint8Array(message);
      const text = new TextDecoder().decode(data);
      const responses = (this._remainingText + text).split("\r\n");
      this._remainingText = responses.pop();

      for (const responseText of responses) {
        const trimmedText = responseText.trim();
        if (!trimmedText) continue;
        try {
          const json = JSON.parse(trimmedText);
          this._parseResponse(json);
        } catch (error) {
          this._parseData(trimmedText);
        }
      }
    }

    _parseData(dataText) {
      try {
        if (dataText.startsWith("SENSORS:")) {
          const sensorData = dataText.substring(8);
          const parts = sensorData.split("|");
          if (parts.length >= 5) {
            const angles = parts[0].split(",").map(parseFloat);
            if (angles.length === 3)
              this._sensors.angle = {
                yaw: angles[0],
                pitch: angles[1],
                roll: angles[2],
              };
            const accel = parts[1].split(",").map(parseFloat);
            if (accel.length === 3)
              this._sensors.acceleration = {
                x: accel[0],
                y: accel[1],
                z: accel[2],
              };
            this._sensors.orientation = parseInt(parts[2], 10);
            const temps = parts[3].split(",").map(parseFloat);
            if (temps.length >= 2) {
              this._sensors.temperature = temps[0];
              this._sensors.hubTemp = temps[1];
            }
            if (parts[4]) {
              const motorPairs = parts[4].split("|");
              for (const pair of motorPairs) {
                const [port, values] = pair.split(":");
                if (port && values) {
                  const [speed, relDeg, absDeg, pwm] = values
                    .split(",")
                    .map(parseFloat);
                  this._sensors.motorPositions[port] = {
                    speed,
                    relativePosition: relDeg,
                    absolutePosition: absDeg,
                    power: pwm,
                  };
                }
              }
            }
            if (parts.length >= 6 && parts[5].startsWith("P:")) {
              const powerVals = parts[5]
                .substring(2)
                .split(",")
                .map(parseFloat);
              this._sensors.power = {
                current: powerVals[0],
                voltage: powerVals[1],
              };
            }
          }
        } else if (dataText.startsWith("GESTURE:")) {
          const gesture = dataText.substring(8).toLowerCase();
          if (
            Object.prototype.hasOwnProperty.call(
              this._sensors.gestures,
              gesture
            )
          ) {
            this._sensors.gestures[gesture] = true;
            setTimeout(() => {
              this._sensors.gestures[gesture] = false;
            }, 100);
          }
        } else if (dataText.includes("PYTHON_AVAILABLE")) {
          if (!this._pythonAvailable) {
            this._pythonAvailable = true;
            this._initializeContinuousSensorMonitoring();
          }
        } else if (dataText.startsWith("HUBINFO:")) {
          const [firmware, variant] = dataText
            .slice("HUBINFO:".length)
            .split("|");
          this._firmware = firmware || null;
          this._hardwareVariant = variant || null;
        } else if (dataText.startsWith(">>>")) {
          this._replOutput += dataText + "\n";
          if (this._replOutput.length > 1000) {
            this._replOutput = this._replOutput.substring(
              this._replOutput.length - 1000
            );
          }
        }
      } catch (error) {
        console.warn("Error parsing raw data:", error);
      }
    }

    _parseResponse(response) {
      if (Object.prototype.hasOwnProperty.call(response, "m")) {
        switch (response.m) {
          case 0:
            this._parseHubStatus(response);
            break;
          case 2:
            if (response.p && response.p.length >= 2) {
              this._sensors.battery = Math.round(response.p[1]);
            }
            break;
          case 3:
            this._parseButtonEvent(response);
            break;
          case 4:
            this._parseEventResponse(response);
            break;
        }
      }
      if (Object.prototype.hasOwnProperty.call(response, "i")) {
        const openRequest = this._openRequests[response.i];
        delete this._openRequests[response.i];
        if (openRequest) openRequest.resolve();
      }
    }

    _parseHubStatus(response) {
      for (let i = 0; i < 6; i++) {
        const port = SpikePorts[i];
        const deviceId = response.p[i][0];
        const values = response.p[i][1];
        switch (deviceId) {
          case 48:
          case 49:
            this._portValues[port] = {
              type: "motor",
              speed: values[0],
              degreesCounted: values[1],
              position: (values[2] + 360) % 360,
              power: values[3],
              relativePosition: values[1] || 0,
              absolutePosition: values[2] || 0,
            };
            break;
          case 61:
            if (values.length >= 4)
              this._portValues[port] = {
                type: "color",
                color: values[0],
                reflection: values[1],
                ambient: values[2],
                red: values[3] || 0,
                green: values[4] || 0,
                blue: values[5] || 0,
              };
            break;
          case 62:
            this._portValues[port] = {
              type: "distance",
              distance: values[0] === -1 ? 0 : values[0],
            };
            break;
          case 63:
            {
              const force = values[0];
              this._portValues[port] = {
                type: "force",
                force,
                forcePercent: force,
                forceNewtons: force / 10,
                forceUnit: "N",
                pressed: values[1] > 0,
              };
            }
            break;
          default:
            this._portValues[port] = { type: "unknown" };
            break;
        }
      }
      if (response.p.length > 8 && response.p[8] && response.p[8].length >= 3) {
        this._sensors.angle = {
          yaw: response.p[8][0],
          pitch: response.p[8][1],
          roll: response.p[8][2],
        };
      }
    }

    _parseButtonEvent(response) {
      if (response.p && response.p.length >= 2) {
        const button = response.p[0];
        const pressed = response.p[1] === 1;
        const buttonIndex = { left: 0, center: 1, right: 2 }[button];
        if (buttonIndex !== undefined)
          this._sensors.buttons[buttonIndex] = pressed ? 1 : 0;
      }
    }

    _parseEventResponse(response) {
      if (Object.prototype.hasOwnProperty.call(SpikeOrientation, response.p)) {
        this._sensors.orientation = SpikeOrientation[response.p];
      }
      const gestureMap = {
        tapped: "tapped",
        doubletapped: "doubletapped",
        shake: "shake",
        freefall: "freefall",
      };
      if (gestureMap[response.p]) {
        this._sensors.gestures[gestureMap[response.p]] = true;
        setTimeout(() => {
          this._sensors.gestures[gestureMap[response.p]] = false;
        }, 100);
      }
    }
  }

  // ============================================================================
  // SPIKE 3 HUB
  //
  // Presents the same surface as SpikePrime (the 2.x REPL hub) so that nothing
  // above has to know which firmware answered: the same getters, the same
  // portValues shape, the same sendPythonCommand/sendCommand pair.
  //
  // The two differences that matter are hidden here rather than pushed upward:
  //
  //   * sendCommand — the 2.x hub takes JSON-RPC ("scratch.motor_run_timed"
  //     and friends). The 3.x hub only implements a subset as native tunnel
  //     commands. Unsupported methods reject with a typed error; transport
  //     errors stay distinct so callers do not launch a second command after a
  //     failed write. A Python TunnelMessage's wire format is documented, but
  //     Python execution compatibility is not established by that framing.
  //
  //   * portValues — the 3.x device notifications carry different units and a
  //     different layout. They are normalised INTO the 2.x shape, including
  //     millimetres to centimetres for the distance sensor, so that a block
  //     written against the 2.x hub reads the same number from either.
  // ============================================================================
  class Spike3Hub {
    constructor(runtime, extensionId) {
      this._runtime = runtime;
      this._extensionId = extensionId;
      this._link = null;
      this._frame = [];
      this._maxPacketSize = 20;
      this._maxMessageSize = 100;
      this._maxChunkSize = 100;
      this._firmware = null;
      this._rpcVersion = null;
      this._streaming = true;
      this._streamingRequested = false;
      this._streamingFallback = null;
      this._pendingNotificationRequest = null;
      this._connectionSession = 0;
      this._notificationRequestSequence = 0;
      this._reflectionConfigurationGeneration = 0;
      this._notificationRecoveryTimer = null;
      this._notificationRecoveryRequest = null;
      this._notificationRecoveryAttempts = 0;
      this._lastTimedOutNotificationRequest = null;
      this._pendingProtocolResponses = new Map();
      this._pendingControllerCommands = new Map();
      this._controllerVerification = null;
      this._controllerStartWaiters = new Set();
      this._programFlowStartWaiters = new Set();
      this._controllerBootMarkerWaiters = new Set();
      this._controllerConsoleBootBuffer = "";
      this._controllerBootEvidence = null;
      this._lastProgramFlowEvent = null;
      this._runningControllerSession = null;
      this._controllerCommandId = 0;
      this._controllerCommandQueue = Promise.resolve();
      this._controllerCommandGeneration = 0;
      this._controllerInstallQueue = Promise.resolve();
      this._controllerInstallGeneration = 0;
      this._controllerStopping = false;
      this._controllerStopPromise = null;
      this._controllerStopWaiter = null;
      this._runningControllerSlot = null;
      this._controllerReady = false;
      this._pendingProgramFlowStart = null;
      this._controllerVersion = null;
      this._controllerHeartbeatTimer = null;
      this._pendingProjectStop = null;
      this._lastControllerStartSkipKey = null;
      this._controllerBootEvidenceWarningSession = null;

      this._rateLimiter = new RateLimiter(BTSendRateMax);
      this._portValues = {};
      this._portObservations = {};
      this._pixelBrightness = 100;
      this._movementMotors = ["A", "B"];
      this._timer = { start: Date.now(), current: 0 };
      this._volume = 100;
      this._replOutput = "";
      this._replHistory = [];
      this._motorSettings = {
        A: new SpikeMotorSetting(),
        B: new SpikeMotorSetting(),
        C: new SpikeMotorSetting(),
        D: new SpikeMotorSetting(),
        E: new SpikeMotorSetting(),
        F: new SpikeMotorSetting(),
      };
      this._resetSensors();
      this._resetCommunicationDiagnostics();

      this.reset = this.reset.bind(this);
      this._onConnect = this._onConnect.bind(this);
      this._onMessage = this._onMessage.bind(this);
      this._onProjectStart = () => {
        // Runtime.greenFlag() emits PROJECT_STOP_ALL synchronously before it
        // emits PROJECT_START. Only treat that same-turn pair as Scratch's
        // normal restart; an actual red-stop event has no paired start.
        if (this._pendingProjectStop) {
          this._pendingProjectStop.cancelled = true;
          this._pendingProjectStop = null;
        }
        // Also prepare the Prime controller for sensor-only projects. Do not
        // await this event handler: Scratch starts its VM immediately, and
        // subsequent SPIKE commands share the router's preparation promise.
        const router = this._runtime?.peripheralExtensions?.spikeprime;
        if (!this.isConnected() || !router || router.active !== this) return;
        const link = this._link;
        const sessionId = this._connectionSession;
        let preparation;
        try {
          preparation = this._prepareControllerForScratchCommand(
            "PROJECT_START"
          );
        } catch (error) {
          this._recordDiagnosticEvent(
            "scratch-project-start-controller-preparation-failed",
            {
              sessionId,
              code: error?.code || null,
              message: error?.message || String(error),
            }
          );
          return;
        }
        if (!preparation) return;
        this._recordDiagnosticEvent(
          "scratch-project-start-controller-preparation-requested",
          { sessionId }
        );
        Promise.resolve(preparation)
          .then(() => {
            if (
              this._link === link &&
              this._connectionSession === sessionId &&
              router.active === this
            ) {
              this._recordDiagnosticEvent(
                "scratch-project-start-controller-ready",
                { sessionId }
              );
            }
          })
          .catch((error) => {
            if (
              this._link === link &&
              this._connectionSession === sessionId &&
              router.active === this &&
              error?.code !== "ERR_CONTROLLER_COMMAND_CANCELLED_BY_STOP" &&
              error?.code !== "ERR_CONTROLLER_INSTALL_CANCELLED_BY_STOP"
            ) {
              this._recordDiagnosticEvent(
                "scratch-project-start-controller-preparation-failed",
                {
                  sessionId,
                  code: error?.code || null,
                  message: error?.message || String(error),
                }
              );
            }
          });
      };
      this._onProjectStopAll = () => {
        const stopLink = this._link;
        if (!stopLink) return;

        // Defer one microtask so Runtime.greenFlag() can emit its paired
        // PROJECT_START. Capture the link now: if it is replaced before the
        // deferred action, never send an old stop request to the new hub.
        const pendingStop = { link: stopLink, cancelled: false };
        this._pendingProjectStop = pendingStop;
        const stopPromise = Promise.resolve().then(() => {
          if (
            pendingStop.cancelled ||
            this._pendingProjectStop !== pendingStop
          ) {
            return undefined;
          }
          this._pendingProjectStop = null;
          if (this._link !== pendingStop.link) return undefined;
          return this.stopAll({ cancelQueuedInstalls: true });
        });
        this._projectStopPromise = stopPromise;
        // PROJECT_STOP_ALL is an event; the VM does not await its listeners.
        // Keep the rejection visible in diagnostics without creating an
        // unhandled rejection when the stop button is pressed.
        stopPromise.catch((error) => this._recordCommunicationError(error));
      };
      if (this._runtime && typeof this._runtime.on === "function") {
        this._runtime.on("PROJECT_STOP_ALL", this._onProjectStopAll);
        this._runtime.on("PROJECT_START", this._onProjectStart);
      }

      this._timerInterval = setInterval(() => {
        this._timer.current = (Date.now() - this._timer.start) / 1000;
      }, 10);
    }

    _resetSensors() {
      this._sensors = {
        buttons: [0, null, 0, 0],
        angle: { pitch: null, roll: null, yaw: null },
        acceleration: { x: null, y: null, z: null },
        accelerationFiltered: { x: null, y: null, z: null },
        gyro: { x: null, y: null, z: null },
        gyroFiltered: { x: null, y: null, z: null },
        orientation: SpikeOrientation.front,
        faceUp: null,
        battery: null,
        temperature: null,
        hubTemp: null,
        power: { current: null, voltage: null },
        gestures: {
          tapped: false,
          doubletapped: false,
          shake: false,
          freefall: false,
        },
        motorPositions: {},
      };
      this._sensorEdges = new Set();
      this._lastControllerGesture = null;
      this._controllerSensorReceivedAt = null;
      this._lastControllerSensorReceivedAt = null;
      this._controllerSensorSnapshotCurrent = false;
      this._controllerSnapshotImuCountAtReceive = null;
      this._reflectionPortsConfigured = null;
    }

    _resetCommunicationDiagnostics({ preserveHistory = false } = {}) {
      const previous = preserveHistory ? this._diagnostics : null;
      const lastKnownControllerVersion =
        previous?.lastKnownControllerVersion ||
        previous?.controllerVersion ||
        null;
      const previousInstallStage =
        previous?.controllerInstallAttempt?.lastSuccessfulStage;
      const controllerMayBeInstalled = Boolean(
        lastKnownControllerVersion ||
          [
            "file-upload-accepted",
            "transfer-chunk-acknowledged",
            "program-upload-complete",
            "program-flow-request-sent",
            "program-flow-response-accepted",
            "program-start-notified",
            "controller-hello-acknowledged",
          ].includes(previousInstallStage)
      );
      this._diagnostics = {
        infoRequest: {
          requestedAt: null,
          requestMessageHex: null,
          requestFrameHex: null,
          requestPacketLengths: [],
          writeAttemptedAt: null,
          writeCompletedAt: null,
          status: "not-requested",
        },
        infoResponseReceivedAt: null,
        infoResponseMessageHex: null,
        infoResponseFrameHex: null,
        infoResponseStatus: null,
        productGroupDeviceId: null,
        detectedHubModel: null,
        notificationRequest: {
          requestId: null,
          sessionId: null,
          enabled: false,
          intervalMs: 0,
          source: null,
          status: "not-requested",
          requestedAt: null,
          responseAt: null,
          responseCode: null,
          requestMessageHex: null,
          requestFrameHex: null,
          requestPacketLengths: [],
          writeAttemptedAt: null,
          writeCompletedAt: null,
          responseMessageHex: null,
          responseFrameHex: null,
          responseAttribution: null,
        },
        notificationTelemetry: {
          status: "not-received",
          sessionId: null,
          rawNotificationCount: 0,
          validNotificationCount: 0,
          lastRawReceivedAt: null,
          lastReceivedAt: null,
          lastMalformedAt: null,
        },
        reflectionTelemetry: {
          status: "not-received",
          sessionId: null,
          sampleCount: 0,
          errorCount: 0,
          ignoredCount: 0,
          frameGapCount: 0,
          duplicateFrameCount: 0,
          outOfOrderFrameCount: 0,
          duplicateSampleCount: 0,
          outOfOrderSampleCount: 0,
          sampleGapCount: 0,
          workerRestartCount: 0,
          workerBootId: null,
          configurationGeneration: null,
          controllerMetrics: null,
          lastReceivedAt: null,
          lastWorkerHeartbeatAt: null,
          lastSequence: null,
          lastHubTick: null,
          lastIntervalMs: null,
          maxIntervalMs: 0,
          ports: {},
          lastError: null,
        },
        recentDeviceNotificationFrames: [],
        notificationRecovery: {
          status: "not-needed",
          attempts: 0,
          maxAttempts: 1,
          lastAttemptAt: null,
          lastError: null,
        },
        lastLateNotificationResponse: null,
        lateNotificationResponseCount: 0,
        lastImuReceivedAt: null,
        imuNotificationCount: 0,
        motorNotificationCount: 0,
        matrix5x5NotificationCount: 0,
        cobsDecodeFailureCount: 0,
        malformedMessageCount: 0,
        malformedNotificationCount: 0,
        unsupportedRecordCount: 0,
        lastCommunicationError: previous?.lastCommunicationError || "",
        controllerStatus: controllerMayBeInstalled
          ? "not-verified"
          : "not-installed",
        controllerVersion: null,
        lastKnownControllerVersion,
        lastControllerResponseAt: null,
        controllerInstallAttempt: previous?.controllerInstallAttempt || null,
        controllerCommandPreparation:
          previous?.controllerCommandPreparation || null,
        controllerSlotMigration: previous?.controllerSlotMigration || null,
        startupProbeRuns: previous?.startupProbeRuns
          ? JSON.parse(JSON.stringify(previous.startupProbeRuns))
          : [],
        lastSuccessfulControllerStage:
          previous?.lastSuccessfulControllerStage || null,
        lastStopAttempt: previous?.lastStopAttempt || null,
        lastProgramFlowNotification:
          previous?.lastProgramFlowNotification || null,
        lastDisconnect: previous?.lastDisconnect || null,
        disconnectCount: previous?.disconnectCount || 0,
        lastWrite: previous?.lastWrite || null,
        lastTransportError: previous?.lastTransportError || null,
        lastFirmwareVersion: previous?.lastFirmwareVersion || null,
        recentEvents: previous?.recentEvents ? [...previous.recentEvents] : [],
        recentConsoleNotifications: previous?.recentConsoleNotifications
          ? [...previous.recentConsoleNotifications]
          : [],
        recentConsoleOutput: previous?.recentConsoleOutput || "",
      };
      this._matrix5x5 = null;
      this._notificationResponseTimeout = null;
    }

    _clearNotificationResponseTimeout() {
      if (this._notificationResponseTimeout !== null) {
        clearTimeout(this._notificationResponseTimeout);
        this._notificationResponseTimeout = null;
      }
    }

    _clearNotificationRecoveryTimer() {
      if (this._notificationRecoveryTimer !== null) {
        clearTimeout(this._notificationRecoveryTimer);
        this._notificationRecoveryTimer = null;
      }
      this._notificationRecoveryRequest = null;
    }

    _isCurrentConnectionSession(sessionId, link = this._link) {
      return sessionId === this._connectionSession && link === this._link;
    }

    _recordCommunicationError(error) {
      this._diagnostics.lastCommunicationError =
        error instanceof Error
          ? error.message
          : String(error || "unknown error");
      this._recordDiagnosticEvent("communication-error", {
        message: this._diagnostics.lastCommunicationError,
      });
    }

    _recordDiagnosticEvent(type, details = {}) {
      const events = this._diagnostics.recentEvents;
      events.push({ timestamp: Date.now(), type, ...details });
      if (events.length > 50) events.splice(0, events.length - 50);
    }

    _recordControllerStartSkipped(commandName, reason, controllerSlot = null) {
      const sessionId = this._connectionSession;
      const key = `${sessionId}:${commandName}:${reason}:${controllerSlot}`;
      const decision = {
        timestamp: Date.now(),
        sessionId,
        commandName,
        outcome: "skipped",
        reason,
        controllerSlot,
        hubIdentityAvailable: Boolean(this._link?._device?.id),
      };
      this._diagnostics.controllerCommandPreparation = decision;
      if (this._lastControllerStartSkipKey !== key) {
        this._recordDiagnosticEvent("controller-start-skipped", decision);
        this._lastControllerStartSkipKey = key;
      }
    }

    _recordControllerSlotMigration(details) {
      this._diagnostics.controllerSlotMigration = {
        timestamp: Date.now(),
        ...details,
      };
      this._recordDiagnosticEvent(
        "controller-slot-migration",
        this._diagnostics.controllerSlotMigration
      );
    }

    _protocolMessageHex(data) {
      return Array.from(data || [], (byte) =>
        byte.toString(16).padStart(2, "0")
      ).join("");
    }

    _recordTransportError(error, messageContext = null) {
      const errorDetails = {
        timestamp: Date.now(),
        name: error?.name || "Error",
        message: error?.message || String(error || "unknown error"),
        stack: error?.stack || "",
        ...(messageContext || {}),
      };
      const previousTransportError = this._diagnostics.lastTransportError;
      if (
        messageContext ||
        !previousTransportError ||
        previousTransportError.message !== errorDetails.message
      ) {
        this._diagnostics.lastTransportError = errorDetails;
      }
      if (messageContext) {
        this._diagnostics.lastWrite = {
          ...(this._diagnostics.lastWrite || {}),
          ...messageContext,
          status: "failed",
          errorName: errorDetails.name,
          errorMessage: errorDetails.message,
          errorStack: errorDetails.stack,
          completedAt: Date.now(),
        };
      }
      this._recordCommunicationError(error);
      this._recordDiagnosticEvent("transport-error", errorDetails);
      const request = this._diagnostics.notificationRequest;
      if (request.status === "pending") {
        request.status = "write-error";
        this._settleNotificationRequest(error);
      }
      for (const [type, pending] of this._pendingProtocolResponses) {
        this._pendingProtocolResponses.delete(type);
        clearTimeout(pending.timeout);
        pending.reject(error);
      }
      for (const [id, pending] of this._pendingControllerCommands) {
        this._pendingControllerCommands.delete(id);
        clearTimeout(pending.timeout);
        pending.reject(error);
      }
    }

    _recordControllerInstallStage(stage, successful = false, details = {}) {
      const attempt = this._diagnostics.controllerInstallAttempt;
      if (!attempt) return;
      const timestamp = Date.now();
      attempt.stage = stage;
      attempt.updatedAt = timestamp;
      attempt.stageHistory.push({ stage, timestamp, successful, ...details });
      if (attempt.stageHistory.length > 40) {
        attempt.stageHistory.splice(0, attempt.stageHistory.length - 40);
      }
      if (successful) {
        attempt.lastSuccessfulStage = stage;
        this._diagnostics.lastSuccessfulControllerStage = {
          stage,
          timestamp,
          slot: attempt.slot,
        };
      }
      this._recordDiagnosticEvent("controller-install-stage", {
        stage,
        successful,
        slot: attempt.slot,
        ...details,
      });
    }

    _settleNotificationRequest(
      error,
      responseCode = null,
      expectedPending = this._pendingNotificationRequest
    ) {
      const pending = expectedPending;
      if (!pending || this._pendingNotificationRequest !== pending) return;
      this._pendingNotificationRequest = null;
      this._clearNotificationResponseTimeout();
      if (error) pending.reject(error);
      else pending.resolve(responseCode);
    }

    _scheduleNotificationRecovery(timedOutRequest) {
      const recovery = this._diagnostics.notificationRecovery;
      const telemetry = this._diagnostics.notificationTelemetry;
      if (!timedOutRequest.request.enabled) {
        recovery.status = "not-retried-disabled";
        return;
      }
      if (timedOutRequest.request.source !== "connection") {
        recovery.status = "not-retried-manual-request";
        return;
      }
      const telemetryBaseline = timedOutRequest.telemetryCountAtRequest || 0;
      if (telemetry.validNotificationCount > telemetryBaseline) {
        recovery.status = "suppressed-telemetry-received";
        return;
      }
      if (this._notificationRecoveryAttempts >= 1) {
        recovery.status = "retry-limit-reached";
        return;
      }

      const sessionId = timedOutRequest.sessionId;
      const link = timedOutRequest.link;
      const waitingForTelemetry = timedOutRequest.reason === "acknowledged-without-telemetry";
      recovery.status = waitingForTelemetry
        ? "waiting-for-telemetry"
        : "waiting-for-late-response";
      recovery.lastError = waitingForTelemetry
        ? ""
        : "device notification response timed out";
      this._notificationRecoveryRequest = timedOutRequest;
      this._notificationRecoveryTimer = setTimeout(() => {
        this._notificationRecoveryTimer = null;
        this._notificationRecoveryRequest = null;
        if (
          !this._isCurrentConnectionSession(sessionId, link) ||
          !this.isConnected() ||
          this._streaming !== true
        ) {
          recovery.status = "cancelled-session-changed";
          return;
        }
        if (
          this._diagnostics.notificationTelemetry.validNotificationCount >
          telemetryBaseline
        ) {
          recovery.status = "suppressed-telemetry-received";
          return;
        }
        if (timedOutRequest.lateResponseObserved) {
          recovery.status = "suppressed-late-response";
          return;
        }
        if (this._pendingNotificationRequest) {
          recovery.status = "suppressed-request-in-flight";
          return;
        }

        this._notificationRecoveryAttempts++;
        recovery.attempts = this._notificationRecoveryAttempts;
        recovery.status = "retrying-read-only-subscription";
        recovery.lastAttemptAt = Date.now();
        this._recordDiagnosticEvent("device-notification-recovery-started", {
          sessionId,
          attempt: recovery.attempts,
          requestId: timedOutRequest.request.requestId,
          reason: waitingForTelemetry
            ? "acknowledgement-received-but-telemetry-missing"
            : "acknowledgement-and-telemetry-missing",
        });
        this.setDeviceNotifications(
          timedOutRequest.request.enabled,
          timedOutRequest.request.intervalMs,
          {
            source: "bounded-recovery",
            recoveryAttempt: recovery.attempts,
            priorRequestId: timedOutRequest.request.requestId,
          }
        )
          .then(() => {
            recovery.status =
              this._diagnostics.notificationTelemetry.validNotificationCount >
              telemetryBaseline
                ? "retry-acknowledged"
                : "retry-acknowledged-without-telemetry";
          })
          .catch((error) => {
            recovery.status =
              error?.code === "ERR_DEVICE_NOTIFICATION_RESPONSE_TIMEOUT" &&
              this._notificationRecoveryAttempts >= 1
                ? "retry-limit-reached"
                : "retry-failed";
            recovery.lastError = error?.message || String(error);
          });
      }, waitingForTelemetry
        ? SPIKE3.NOTIFICATION_TELEMETRY_TIMEOUT_MS
        : SPIKE3.NOTIFICATION_RECOVERY_DELAY_MS);
    }

    _recordMalformedNotification(message, trace = null) {
      this._diagnostics.malformedNotificationCount++;
      const telemetry = this._diagnostics.notificationTelemetry;
      telemetry.status = "malformed";
      telemetry.sessionId = this._connectionSession;
      telemetry.lastMalformedAt = Date.now();
      if (trace) {
        trace.status = "malformed";
        this._diagnostics.lastMalformedDeviceNotification = {
          ...trace,
          parseError: message,
        };
        this._recordDiagnosticEvent("malformed-device-notification", {
          timestamp: trace.receivedAt,
          sessionId: trace.sessionId,
          failureOffset: trace.failureOffset,
          message,
          firmwareVersion: trace.firmwareVersion,
          rpcVersion: trace.rpcVersion,
        });
      }
      this._recordCommunicationError(message);
    }

    getDiagnostics(connectionMode = "") {
      return {
        protocol: "spike3",
        connected: this.isConnected(),
        connectionMode,
        firmwareVersion: this._firmware,
        productGroupDeviceId: this._diagnostics.productGroupDeviceId,
        detectedHubModel: this._diagnostics.detectedHubModel,
        rpcVersion: this._rpcVersion,
        infoResponseReceivedAt: this._diagnostics.infoResponseReceivedAt,
        notificationRequest: { ...this._diagnostics.notificationRequest },
        notificationTelemetry: {
          ...this._diagnostics.notificationTelemetry,
        },
        reflectionTelemetry: {
          ...this._diagnostics.reflectionTelemetry,
          controllerMetrics: this._diagnostics.reflectionTelemetry.controllerMetrics
            ? {...this._diagnostics.reflectionTelemetry.controllerMetrics}
            : null,
          ports: Object.fromEntries(
            Object.entries(this._diagnostics.reflectionTelemetry.ports || {})
              .map(([port, reading]) => [port, {...reading}])
          ),
          lastError: this._diagnostics.reflectionTelemetry.lastError
            ? {...this._diagnostics.reflectionTelemetry.lastError}
            : null,
        },
        recentDeviceNotificationFrames: (
          this._diagnostics.recentDeviceNotificationFrames || []
        ).map((frame) => ({
          ...frame,
          records: frame.records.map((record) => ({ ...record })),
        })),
        lastMalformedDeviceNotification: this._diagnostics
          .lastMalformedDeviceNotification
          ? {
              ...this._diagnostics.lastMalformedDeviceNotification,
              records: (
                this._diagnostics.lastMalformedDeviceNotification.records || []
              ).map((record) => ({ ...record })),
            }
          : null,
        notificationRecovery: { ...this._diagnostics.notificationRecovery },
        lastLateNotificationResponse: this._diagnostics
          .lastLateNotificationResponse
          ? { ...this._diagnostics.lastLateNotificationResponse }
          : null,
        lateNotificationResponseCount:
          this._diagnostics.lateNotificationResponseCount,
        lastImuReceivedAt: this._diagnostics.lastImuReceivedAt,
        imuNotificationCount: this._diagnostics.imuNotificationCount,
        imuReceived: this._diagnostics.lastImuReceivedAt !== null,
        angles: { ...this._sensors.angle },
        acceleration: { ...this._sensors.acceleration },
        accelerationFiltered: { ...this._sensors.accelerationFiltered },
        gyro: { ...this._sensors.gyro },
        gyroFiltered: { ...this._sensors.gyroFiltered },
        faceUp: this._sensors.faceUp,
        batteryLevel: this._sensors.battery,
        hubTemperatureCelsius: this._sensors.hubTemp,
        controllerSensorReceivedAt: this._controllerSensorReceivedAt,
        lastControllerSensorReceivedAt: this._lastControllerSensorReceivedAt,
        controllerSensorStatus: this._getControllerSensorStatus(),
        portSensors: Object.fromEntries(
          Object.entries(this._portValues).map(([port, values]) => [
            port,
            { ...values },
          ])
        ),
        portObservations: Object.fromEntries(
          SpikePorts.map((port) => {
            const observation = this._portObservations[port] || null;
            const lastObservedAt = observation?.lastObservedAt ?? null;
            return [
              port,
              {
                status: !observation
                  ? "unknown"
                  : Date.now() - lastObservedAt <=
                      SPIKE3.PORT_OBSERVATION_STALE_MS
                    ? "observed"
                    : "stale",
                lastObservedAt,
                type: observation?.type || null,
                deviceType: observation?.deviceType ?? null,
              },
            ];
          })
        ),
        motorPorts: Object.fromEntries(
          Object.entries(this._sensors.motorPositions).map(([port, values]) => [
            port,
            { ...values },
          ])
        ),
        motorNotificationCount: this._diagnostics.motorNotificationCount,
        matrix5x5NotificationCount:
          this._diagnostics.matrix5x5NotificationCount,
        lastMatrix5x5: this._matrix5x5 ? [...this._matrix5x5] : null,
        cobsDecodeFailureCount: this._diagnostics.cobsDecodeFailureCount,
        malformedMessageCount: this._diagnostics.malformedMessageCount,
        malformedNotificationCount:
          this._diagnostics.malformedNotificationCount,
        unsupportedRecordCount: this._diagnostics.unsupportedRecordCount,
        controllerStatus: this._diagnostics.controllerStatus,
        controllerReady: this._controllerReady,
        controllerStopping: this._controllerStopping,
        controllerBootEvidence: this._getCurrentControllerBootEvidence()
          ? {
              status: "callback-ready-marker-received",
              source: this._controllerBootEvidence.source,
              receivedAt: this._controllerBootEvidence.receivedAt,
              sessionId: this._controllerBootEvidence.sessionId,
            }
          : { status: "not-observed" },
        controllerVersion: this._diagnostics.controllerVersion,
        lastKnownControllerVersion:
          this._diagnostics.lastKnownControllerVersion,
        lastControllerResponseAt: this._diagnostics.lastControllerResponseAt,
        controllerInstallAttempt: this._diagnostics.controllerInstallAttempt
          ? JSON.parse(
              JSON.stringify(this._diagnostics.controllerInstallAttempt)
            )
          : null,
        controllerCommandPreparation: this._diagnostics
          .controllerCommandPreparation
          ? { ...this._diagnostics.controllerCommandPreparation }
          : null,
        controllerSlotMigration: this._diagnostics.controllerSlotMigration
          ? JSON.parse(
              JSON.stringify(this._diagnostics.controllerSlotMigration)
            )
          : null,
        lastSuccessfulControllerStage:
          this._diagnostics.lastSuccessfulControllerStage,
        lastStopAttempt: this._diagnostics.lastStopAttempt
          ? JSON.parse(JSON.stringify(this._diagnostics.lastStopAttempt))
          : null,
        lastProgramFlowNotification:
          this._diagnostics.lastProgramFlowNotification,
        lastDisconnect: this._diagnostics.lastDisconnect,
        disconnectCount: this._diagnostics.disconnectCount,
        lastWrite: this._diagnostics.lastWrite,
        lastTransportError: this._diagnostics.lastTransportError,
        recentConsoleNotifications: [
          ...this._diagnostics.recentConsoleNotifications,
        ],
        recentConsoleOutput: this._diagnostics.recentConsoleOutput,
        recentEvents: [...this._diagnostics.recentEvents],
        startupProbeRuns: JSON.parse(
          JSON.stringify(this._diagnostics.startupProbeRuns || [])
        ),
        lastFirmwareVersion: this._diagnostics.lastFirmwareVersion,
        lastCommunicationError: this._diagnostics.lastCommunicationError,
      };
    }

    get protocol() {
      return "spike3";
    }
    get standaloneCapable() {
      return this._diagnostics.detectedHubModel === "prime";
    }
    get detectedHubModel() {
      return this._diagnostics.detectedHubModel;
    }
    get firmwareVersion() {
      return this._firmware;
    }
    get angle() {
      return this._sensors.angle;
    }
    get orientation() {
      return this._sensors.orientation;
    }
    get faceUp() {
      return this._sensors.faceUp;
    }
    get portValues() {
      return this._portValues;
    }
    get pixelBrightness() {
      return this._pixelBrightness;
    }
    set pixelBrightness(value) {
      this._pixelBrightness = value;
    }
    get motorSettings() {
      return this._motorSettings;
    }
    get acceleration() {
      return this._sensors.acceleration;
    }
    get accelerationFiltered() {
      return this._sensors.accelerationFiltered;
    }
    get gyro() {
      return this._sensors.gyro;
    }
    get gyroFiltered() {
      return this._sensors.gyroFiltered;
    }
    get battery() {
      return this._sensors.battery;
    }
    get temperature() {
      return this._sensors.temperature;
    }
    get hubTemp() {
      return this._sensors.hubTemp;
    }
    get power() {
      return this._sensors.power;
    }
    get gestures() {
      return this._sensors.gestures;
    }
    get movementMotors() {
      return this._movementMotors;
    }
    get timer() {
      return this._timer.current;
    }
    get volume() {
      return this._volume;
    }
    get replOutput() {
      return this._replOutput;
    }
    get replHistory() {
      return this._replHistory;
    }

    attach(link) {
      this._link = link;
    }

    isConnected() {
      return Boolean(this._link && this._link.isConnected());
    }

    _getCurrentControllerBootEvidence() {
      const evidence = this._controllerBootEvidence;
      if (
        !evidence ||
        !this.isConnected() ||
        evidence.link !== this._link ||
        evidence.sessionId !== this._connectionSession ||
        (this._lastProgramFlowEvent?.sessionId === this._connectionSession &&
          this._lastProgramFlowEvent.action === "stop")
      ) {
        return null;
      }
      return evidence;
    }

    _hasControllerBootEvidence(evidence = null) {
      const current = this._getCurrentControllerBootEvidence();
      if (!current) return false;
      return !evidence || evidence === current;
    }

    _waitForControllerBootMarker({
      afterTimestamp,
      sessionId = this._connectionSession,
      link = this._link,
      timeoutMs = 5000,
      assertCurrent = null,
    }) {
      const matchingEvidence = () => {
        const evidence = this._getCurrentControllerBootEvidence();
        return evidence && evidence.receivedAt >= afterTimestamp
          ? evidence
          : null;
      };
      const existing = matchingEvidence();
      if (existing) return Promise.resolve(existing);
      if (!this._isCurrentConnectionSession(sessionId, link)) {
        return Promise.reject(this._notConnectedError());
      }
      return new Promise((resolve, reject) => {
        const waiter = {
          resolve: (evidence) => {
            this._controllerBootMarkerWaiters.delete(waiter);
            clearTimeout(waiter.timeout);
            if (assertCurrent) {
              try {
                assertCurrent();
              } catch (error) {
                reject(error);
                return;
              }
            }
            if (!this._isCurrentConnectionSession(sessionId, link)) {
              reject(this._notConnectedError());
              return;
            }
            const current = matchingEvidence();
            if (!current || current !== evidence) {
              reject(
                Object.assign(
                  new Error("SPIKE controller boot evidence was invalidated"),
                  { code: "ERR_CONTROLLER_BOOT_EVIDENCE_INVALIDATED" }
                )
              );
              return;
            }
            resolve(current);
          },
          reject: (error) => {
            this._controllerBootMarkerWaiters.delete(waiter);
            clearTimeout(waiter.timeout);
            reject(error);
          },
          timeout: null,
        };
        waiter.timeout = setTimeout(() => {
          waiter.reject(
            Object.assign(new Error(t("controllerBootEvidenceTimeout")), {
              code: "ERR_CONTROLLER_BOOT_EVIDENCE_TIMEOUT",
            })
          );
        }, timeoutMs);
        this._controllerBootMarkerWaiters.add(waiter);
        const afterRegister = matchingEvidence();
        if (afterRegister) waiter.resolve(afterRegister);
      });
    }

    _settleControllerBootMarkerWaiters(evidence) {
      for (const waiter of [...this._controllerBootMarkerWaiters]) {
        waiter.resolve(evidence);
      }
    }

    _invalidateControllerBootEvidence(reason, timestamp = Date.now()) {
      const previous = this._controllerBootEvidence;
      this._controllerBootEvidence = null;
      this._controllerConsoleBootBuffer = "";
      for (const [requestId, pending] of this._pendingControllerCommands) {
        if (pending.commandName !== "controller.hello") continue;
        this._pendingControllerCommands.delete(requestId);
        clearTimeout(pending.timeout);
        pending.reject(
          Object.assign(new Error(t("controllerBootEvidenceRequired")), {
            code: "ERR_CONTROLLER_BOOT_EVIDENCE_INVALIDATED",
          })
        );
      }
      for (const waiter of [...this._controllerBootMarkerWaiters]) {
        waiter.reject(
          Object.assign(
            new Error(`SPIKE controller boot evidence invalidated: ${reason}`),
            { code: "ERR_CONTROLLER_BOOT_EVIDENCE_INVALIDATED" }
          )
        );
      }
      if (previous) {
        this._recordDiagnosticEvent("controller-boot-evidence-invalidated", {
          reason,
          timestamp,
          evidenceAt: previous.receivedAt,
        });
      }
    }

    disconnect() {
      if (this._link instanceof WebBLELink) {
        this._link.disconnect({ origin: "user-requested" });
      } else {
        if (this._link) this._link.disconnect();
        this.reset({ origin: "user-requested", requested: true });
      }
    }

    reset(details = {}) {
      this._connectionSession++;
      this._invalidateControllerBootEvidence("connection-reset");
      this._lastProgramFlowEvent = null;
      this._runningControllerSlot = null;
      this._runningControllerSession = null;
      this._pendingProgramFlowStart = null;
      if (this._notificationRecoveryTimer !== null) {
        this._diagnostics.notificationRecovery.status =
          "cancelled-disconnected";
      }
      this._clearNotificationRecoveryTimer();
      this._lastTimedOutNotificationRequest = null;
      const disconnect =
        details && typeof details === "object"
          ? details
          : { origin: String(details || "transport-reset") };
      const origin = disconnect.origin || "transport-reset";
      const timestamp = Date.now();
      const messageContext = disconnect.messageContext || null;
      this._diagnostics.disconnectCount++;
      this._diagnostics.lastDisconnect = {
        timestamp,
        origin,
        requested: Boolean(disconnect.requested),
        eventType: disconnect.eventType || null,
        messageContext,
        errorName: disconnect.error?.name || null,
        errorMessage: disconnect.error?.message || null,
        errorStack: disconnect.error?.stack || null,
      };
      this._recordDiagnosticEvent(
        "disconnect",
        this._diagnostics.lastDisconnect
      );
      if (this._firmware) {
        this._diagnostics.lastFirmwareVersion = this._firmware;
      }
      if (disconnect.error) {
        this._recordCommunicationError(disconnect.error);
      } else if (origin === "gattserverdisconnected") {
        this._recordCommunicationError(
          "Web Bluetooth reported gattserverdisconnected"
        );
      }
      const attempt = this._diagnostics.controllerInstallAttempt;
      if (attempt?.outcome === "in-progress") {
        attempt.outcome = "interrupted";
        attempt.finishedAt = timestamp;
        attempt.disconnectOrigin = origin;
        attempt.error = {
          message:
            disconnect.error?.message ||
            `SPIKE hub disconnected during controller installation (${origin})`,
          name: disconnect.error?.name || "HubDisconnectedError",
          stack: disconnect.error?.stack || "",
        };
      }
      const probeRun = this._activeStartupProbe;
      if (probeRun && probeRun.outcome === "running") {
        probeRun.disconnect = {
          timestamp,
          origin,
          requested: Boolean(disconnect.requested),
          errorName: disconnect.error?.name || null,
          errorMessage: disconnect.error?.message || null,
        };
        this._recordDiagnosticEvent("startup-probe-disconnect", {
          probeId: probeRun.probeId,
          slot: probeRun.slot,
          origin,
        });
        for (const waiter of Object.values(probeRun.flowWaiters || {})) {
          clearTimeout(waiter.timeout);
          waiter.resolve(null);
        }
        probeRun.flowWaiters = {};
      }
      for (const waiter of this._controllerStartWaiters) {
        clearTimeout(waiter.timeout);
        waiter.reject(
          Object.assign(
            new Error(
              t(
                "hubDisconnectedBeforeControllerStart",
                t(`diag.disconnectOrigin.${origin}`)
              )
            ),
            {
              code: "ERR_HUB_DISCONNECTED_BEFORE_CONTROLLER_START",
              disconnectOrigin: origin,
            }
          )
        );
      }
      this._controllerStartWaiters.clear();
      for (const waiter of this._programFlowStartWaiters) {
        waiter.reject(this._notConnectedError());
      }
      this._controllerCommandGeneration++;
      this._controllerInstallGeneration++;
      this._controllerStopping = false;
      this._runningControllerSlot = null;
      this._controllerCommandQueue = Promise.resolve();
      if (this._controllerStopWaiter) {
        clearTimeout(this._controllerStopWaiter.timeout);
        this._controllerStopWaiter.reject(this._notConnectedError());
        this._controllerStopWaiter = null;
      }
      for (const waiter of this._infoResponseWaiters || []) {
        waiter.reject?.(
          new Error(
            `SPIKE hub disconnected while waiting for InfoResponse (${origin})`
          )
        );
      }
      this._infoResponseWaiters = [];
      this._clearNotificationResponseTimeout();
      if (this._pendingNotificationRequest) {
        this._pendingNotificationRequest.request.status = "disconnected";
        this._settleNotificationRequest(
          new Error("disconnected while awaiting device notification response")
        );
      }
      if (this._streamingFallback !== null) {
        clearTimeout(this._streamingFallback);
        this._streamingFallback = null;
      }
      this._streamingRequested = false;
      this._controllerReady = false;
      this._controllerVersion = null;
      this._diagnostics.controllerStatus = "disconnected";
      if (this._diagnostics.controllerVersion) {
        this._diagnostics.lastKnownControllerVersion =
          this._diagnostics.controllerVersion;
      }
      if (this._controllerHeartbeatTimer !== null) {
        clearInterval(this._controllerHeartbeatTimer);
        this._controllerHeartbeatTimer = null;
      }
      for (const pending of this._pendingProtocolResponses.values()) {
        clearTimeout(pending.timeout);
        pending.reject(
          Object.assign(
            new Error(
              t(
                "hubDisconnectedDuringControllerCommand",
                t(`diag.disconnectOrigin.${origin}`)
              )
            ),
            { code: "ERR_HUB_DISCONNECTED", disconnectOrigin: origin }
          )
        );
      }
      this._pendingProtocolResponses.clear();
      for (const pending of this._pendingControllerCommands.values()) {
        clearTimeout(pending.timeout);
        pending.reject(
          Object.assign(
            new Error(
              t(
                "hubDisconnectedDuringControllerCommand",
                t(`diag.disconnectOrigin.${origin}`)
              )
            ),
            { code: "ERR_HUB_DISCONNECTED", disconnectOrigin: origin }
          )
        );
      }
      this._pendingControllerCommands.clear();
      if (this._diagnostics.notificationRequest.status === "pending") {
        this._diagnostics.notificationRequest.status = "disconnected";
      }
      this._frame = [];
      this._portValues = {};
      this._portObservations = {};
      this._resetSensors();
      this._timer.start = Date.now();
      this._timer.current = 0;
      this._replOutput = "";
      this._replHistory = [];
      this._firmware = null;
      this._rpcVersion = null;
    }

    stopAll({ cancelQueuedInstalls = true, skipControllerStop = false } = {}) {
      if (cancelQueuedInstalls) this._controllerInstallGeneration++;
      if (!this.isConnected()) {
        const error = this._notConnectedError();
        this._recordCommunicationError(error);
        this._diagnostics.lastStopAttempt = {
          startedAt: Date.now(),
          finishedAt: Date.now(),
          outcome: "failure",
          error: error.message,
          controllerStop: { status: "not-sent" },
          programFlowStop: { status: "not-sent" },
        };
        return Promise.reject(error);
      }
      const stopLink = this._link;
      const isStopLinkActive = () =>
        this._link === stopLink && Boolean(stopLink?.isConnected());
      if (this._controllerStopPromise) return this._controllerStopPromise;
      if (
        !this._controllerReady &&
        !this._runningControllerSlot &&
        this._diagnostics.controllerStatus === "stopped"
      ) {
        return Promise.resolve({ stopped: true, alreadyStopped: true });
      }

      const attempt = this._diagnostics.controllerInstallAttempt;
      const controllerEvidence =
        this._controllerReady || this._hasControllerBootEvidence();
      const slot =
        this._runningControllerSession === this._connectionSession
          ? this._runningControllerSlot
          : this._pendingProgramFlowStart?.sessionId === this._connectionSession
            ? this._pendingProgramFlowStart.slot
            : attempt?.outcome === "in-progress" &&
                attempt.sessionId === this._connectionSession &&
                attempt.programFlowRequestSentAt
              ? attempt.slot
              : null;
      const runtimeKnown = controllerEvidence || slot !== null;
      const statusBeforeStop = this._diagnostics.controllerStatus;
      const stopAttempt = {
        startedAt: Date.now(),
        finishedAt: null,
        outcome: "in-progress",
        slot,
        controllerStop: {
          status: skipControllerStop
            ? "not-required"
            : controllerEvidence
              ? "pending"
              : "not-sent-controller-unverified",
        },
        programFlowStop: {
          status: slot === null ? "not-sent-no-known-active-slot" : "pending",
        },
        programFlowStopRequestSentAt: null,
        programFlowStoppedAt: null,
      };
      this._diagnostics.lastStopAttempt = stopAttempt;
      this._controllerStopping = true;
      this._controllerCommandGeneration++;
      this._controllerCommandQueue = Promise.resolve();
      this._pendingProgramFlowStart = null;
      this._controllerReady = false;
      this._clearControllerSensorSnapshot();
      this._diagnostics.controllerStatus = runtimeKnown
        ? "stopping"
        : statusBeforeStop;
      if (this._controllerHeartbeatTimer !== null) {
        clearInterval(this._controllerHeartbeatTimer);
        this._controllerHeartbeatTimer = null;
      }
      this._recordDiagnosticEvent("controller-stop-started", { slot });

      const cancellation = this._controllerCommandCancelledError();
      for (const [requestId, pending] of this._pendingControllerCommands) {
        this._pendingControllerCommands.delete(requestId);
        clearTimeout(pending.timeout);
        pending.reject(cancellation);
      }
      for (const [responseType, pending] of this._pendingProtocolResponses) {
        if (responseType === SPIKE3.PROGRAM_FLOW_RESPONSE) continue;
        this._pendingProtocolResponses.delete(responseType);
        clearTimeout(pending.timeout);
        pending.reject(cancellation);
      }
      for (const waiter of this._infoResponseWaiters || []) {
        waiter.reject?.(cancellation);
      }
      this._infoResponseWaiters = [];
      for (const waiter of this._controllerStartWaiters) {
        waiter.reject(cancellation);
      }
      this._controllerStartWaiters.clear();
      for (const waiter of this._programFlowStartWaiters) {
        waiter.reject(cancellation);
      }
      if (attempt?.outcome === "in-progress") {
        attempt.outcome = "cancelled-by-stop";
        attempt.finishedAt = Date.now();
        attempt.stage = "cancelled-by-stop";
        attempt.updatedAt = attempt.finishedAt;
        attempt.error = {
          message: cancellation.message,
          code: cancellation.code,
        };
      }

      const stopHardware =
        skipControllerStop || !controllerEvidence
          ? Promise.resolve({ skipped: true })
          : this._sendControllerCommand("controller.stop_all", {}, true, {
              priority: true,
              timeoutMs: 1500,
            }).then(
              (result) => {
                stopAttempt.controllerStop = {
                  status: "acknowledged",
                  responseAt: Date.now(),
                };
                return result;
              },
              (error) => {
                stopAttempt.controllerStop = {
                  status: isStopLinkActive() ? "failed" : "not-reached",
                  error: error.message,
                };
                this._recordCommunicationError(error);
                throw error;
              }
            );

      const previousProgramFlow = this._pendingProtocolResponses.get(
        SPIKE3.PROGRAM_FLOW_RESPONSE
      );
      const stopProgram = (async () => {
        // Preserve the requested stop order. A failed or timed out hardware
        // stop is swallowed here only so ProgramFlow stop is still attempted.
        await stopHardware.catch(() => {});
        // A ProgramFlow response has no request ID. If installation already
        // has one outstanding, let that response settle before issuing stop
        // so it cannot be mistaken for the response to the stop request.
        if (previousProgramFlow?.promise) {
          await previousProgramFlow.promise.catch(() => {});
        }
        if (!isStopLinkActive()) {
          throw Object.assign(
            new Error(
              "SPIKE hub connection changed during emergency stop; the replacement connection was not sent a stop request"
            ),
            { code: "ERR_SPIKE_STOP_CONNECTION_CHANGED" }
          );
        }
        if (slot === null) return { skipped: true };
        stopAttempt.programFlowStop.requestPending = true;
        stopAttempt.programFlowStopRequestSentAt = Date.now();
        const stoppedNotification = this._waitForControllerProgramStop(
          stopAttempt,
          3000
        );
        try {
          const response = await this._requestHubResponse(
            this._buildProgramFlowRequest(true, slot),
            SPIKE3.PROGRAM_FLOW_RESPONSE,
            5000,
            stopAttempt.programFlowStop,
            false
          );
          if (!response.ok) {
            throw new Error("Hub rejected ProgramFlowRequest(stop)");
          }
          if (!isStopLinkActive()) {
            throw Object.assign(
              new Error(
                "SPIKE hub connection changed while waiting for the emergency stop response"
              ),
              { code: "ERR_SPIKE_STOP_CONNECTION_CHANGED" }
            );
          }
          stopAttempt.programFlowStop.status = "acknowledged";
          stopAttempt.programFlowStop.responseAt = Date.now();
        } finally {
          stopAttempt.programFlowStop.notification = await stoppedNotification;
          stopAttempt.programFlowStop.requestPending = false;
          if (this._controllerStopWaiter) {
            clearTimeout(this._controllerStopWaiter.timeout);
            this._controllerStopWaiter = null;
          }
        }
        if (!stopAttempt.programFlowStoppedAt) {
          throw new Error(
            "ProgramFlow stop was accepted but the hub did not report the program stopped"
          );
        }
      })().catch((error) => {
        if (stopAttempt.programFlowStop.status === "pending") {
          stopAttempt.programFlowStop.status = isStopLinkActive()
            ? "failed"
            : "not-reached";
        }
        stopAttempt.programFlowStop.error = error.message;
        if (!isStopLinkActive()) stopAttempt.connectionChanged = true;
        this._recordCommunicationError(error);
        throw error;
      });

      const stopPromise = Promise.allSettled([stopHardware, stopProgram]).then(
        (results) => {
          stopAttempt.finishedAt = Date.now();
          const controllerStopped = skipControllerStop
            ? true
            : controllerEvidence && results[0].status === "fulfilled";
          const programStopped =
            slot !== null && results[1].status === "fulfilled";
          stopAttempt.outcome = !runtimeKnown
            ? "not-verified"
            : controllerStopped && programStopped
              ? "success"
              : stopAttempt.programFlowStoppedAt && programStopped
                ? "partial-failure"
                : "failure";
          if (isStopLinkActive()) {
            if (!runtimeKnown) {
              this._diagnostics.controllerStatus = statusBeforeStop;
            } else if (stopAttempt.programFlowStoppedAt) {
              this._diagnostics.controllerStatus =
                controllerStopped && programStopped
                  ? "stopped"
                  : "stop-partial";
            } else {
              this._diagnostics.controllerStatus = "stop-unconfirmed";
            }
            this._controllerReady = false;
            this._controllerVersion = null;
            if (this._controllerHeartbeatTimer !== null) {
              clearInterval(this._controllerHeartbeatTimer);
              this._controllerHeartbeatTimer = null;
            }
          } else {
            stopAttempt.connectionChanged = true;
          }
          this._recordDiagnosticEvent("controller-stop-finished", {
            outcome: stopAttempt.outcome,
            slot,
            controllerEvidence,
            connectionChanged: Boolean(stopAttempt.connectionChanged),
          });
          if (stopAttempt.outcome === "not-verified") {
            this._controllerStopping = false;
            return {
              stopped: false,
              outcome: "not-verified",
              reason:
                "No active controller boot evidence or current-session program slot is known",
            };
          }
          if (stopAttempt.outcome !== "success") {
            const failures = results
              .filter((result) => result.status === "rejected")
              .map((result) => result.reason?.message || String(result.reason));
            if (!controllerEvidence && slot !== null) {
              failures.push(
                "controller.stop_all was not sent because controller boot evidence was unavailable"
              );
            }
            if (controllerEvidence && slot === null) {
              failures.push(
                "ProgramFlow stop was not sent because no current-session active slot is known"
              );
            }
            const error = new Error(
              `SPIKE stop was not fully confirmed: ${failures.join("; ") || "stop notification missing"}`
            );
            error.code = "ERR_SPIKE_STOP_NOT_CONFIRMED";
            this._recordCommunicationError(error);
            throw error;
          }
          return { stopped: true, slot };
        }
      );
      this._controllerStopPromise = stopPromise.finally(() => {
        this._controllerStopPromise = null;
      });
      return this._controllerStopPromise;
    }

    _controllerCommandCancelledError() {
      return Object.assign(
        new Error("Scratch stopped the pending SPIKE controller command"),
        { code: "ERR_CONTROLLER_COMMAND_CANCELLED_BY_STOP" }
      );
    }

    _assertControllerGeneration(generation) {
      if (this._controllerStopping) {
        throw this._controllerCommandCancelledError();
      }
      if (generation !== this._controllerCommandGeneration) {
        if (this.isConnected()) {
          throw this._controllerCommandCancelledError();
        }
        const origin = this._diagnostics.lastDisconnect?.origin || "unknown";
        throw Object.assign(
          new Error(
            t(
              "hubDisconnectedBeforeControllerStart",
              t(`diag.disconnectOrigin.${origin}`)
            )
          ),
          {
            code: "ERR_HUB_DISCONNECTED_BEFORE_CONTROLLER_START",
            disconnectOrigin: origin,
          }
        );
      }
    }

    _waitForControllerProgramStop(stopAttempt, timeoutMs) {
      if (stopAttempt.programFlowStoppedAt) {
        return Promise.resolve(stopAttempt.programFlowStoppedAt);
      }
      return new Promise((resolve) => {
        const waiter = {
          resolve: (timestamp) => {
            clearTimeout(waiter.timeout);
            resolve(timestamp);
          },
          reject: () => {
            clearTimeout(waiter.timeout);
            resolve(null);
          },
          timeout: setTimeout(() => {
            if (this._controllerStopWaiter === waiter) {
              this._controllerStopWaiter = null;
            }
            resolve(null);
          }, timeoutMs),
        };
        this._controllerStopWaiter = waiter;
      });
    }

    stopSound() {
      return this.sendCommand("scratch.sound_stop", {});
    }

    stopAllMotors() {
      return this._sendControllerCommand("controller.stop_all");
    }

    _motorMaxVelocity(port) {
      const reading =
        this._sensors.motorPositions[port] || this._portValues[port];
      return SPIKE3_MOTOR_MAX_VELOCITY[reading?.motorType] || null;
    }

    _motorPortRequirementError(port) {
      const device = this._portValues[port];
      if (!device) {
        const error = new Error(t("controllerPortReadingPending", port));
        error.code = "ERR_SPIKE_PORT_READING_PENDING";
        return error;
      }
      if (device.connected === false) {
        const error = new Error(t("controllerPortDisconnected", port));
        error.code = "ERR_SPIKE_PORT_DISCONNECTED";
        return error;
      }

      if (
        device.type === "unknown" &&
        Number.isInteger(device.deviceType ?? device.deviceId)
      ) {
        const deviceType = device.deviceType ?? device.deviceId;
        const error = new Error(
          t(
            "controllerPortUnknownDevice",
            port,
            deviceType.toString(16).padStart(2, "0")
          )
        );
        error.code = "ERR_SPIKE_DEVICE_TYPE_UNKNOWN";
        error.port = port;
        error.deviceType = deviceType;
        return error;
      }

      const knownMotor = device.type === "motor";
      const motorReading =
        this._sensors.motorPositions[port] || (knownMotor ? device : null);
      if (device.type && device.type !== "motor") {
        const labels = {
          force: "portType.force",
          distance: "portType.distance",
          color: "portType.color",
          matrix3: "portType.matrix3",
          unknown: "portType.unknown",
        };
        const label = labels[device.type]
          ? t(labels[device.type])
          : device.deviceName || t("portType.unknown");
        const motors = SpikePorts.filter((candidate) => {
          const reading = this._portValues[candidate];
          return reading?.type === "motor" && reading.connected !== false;
        });
        const error = new Error(
          motors.length
            ? t("controllerPortNotMotor", port, label, motors.join(", "))
            : t("controllerPortNotMotorNoMotors", port, label)
        );
        error.code = "ERR_SPIKE_PORT_NOT_MOTOR";
        error.port = port;
        error.deviceType = device.deviceType ?? device.deviceId ?? null;
        error.motorPorts = motors;
        return error;
      }

      const observation = this._portObservations[port];
      if (
        !observation ||
        observation.sessionId !== this._connectionSession ||
        Date.now() - observation.lastObservedAt >
          SPIKE3.PORT_OBSERVATION_STALE_MS
      ) {
        const error = new Error(
          `The last motor observation for port ${port} is stale; wait for a fresh hub notification`
        );
        error.code = "ERR_SPIKE_PORT_OBSERVATION_STALE";
        error.port = port;
        error.lastObservedAt = observation?.lastObservedAt ?? null;
        return error;
      }

      if (!motorReading) {
        const error = new Error(t("controllerPortReadingPending", port));
        error.code = "ERR_SPIKE_PORT_READING_PENDING";
        return error;
      }
      if (!Number.isInteger(motorReading.motorType)) {
        const error = new Error(t("controllerMotorTypePending", port));
        error.code = "ERR_SPIKE_MOTOR_TYPE_PENDING";
        return error;
      }
      const error = new Error(
        t(
          "controllerMotorTypeUnknown",
          port,
          motorReading.motorType.toString(16).padStart(2, "0")
        )
      );
      error.code = "ERR_SPIKE_MOTOR_TYPE_UNKNOWN";
      error.port = port;
      error.motorType = motorReading.motorType;
      return error;
    }

    _motorVelocityForPercent(port, value) {
      const percent = this._speed(value);
      const device = this._portValues[port];
      if (device?.type && device.type !== "motor") {
        throw this._motorPortRequirementError(port);
      }
      const observation = this._portObservations[port];
      if (
        !observation ||
        observation.sessionId !== this._connectionSession ||
        Date.now() - observation.lastObservedAt >
          SPIKE3.PORT_OBSERVATION_STALE_MS
      ) {
        throw this._motorPortRequirementError(port);
      }
      if (percent === 0) return 0;
      const maximum = this._motorMaxVelocity(port);
      if (!maximum) {
        throw this._motorPortRequirementError(port);
      }
      return Math.round((percent * maximum) / 100);
    }

    _pairVelocityForPercent(value) {
      const ports = this._movementMotors;
      for (const port of ports) {
        const observation = this._portObservations[port];
        if (
          !observation ||
          observation.sessionId !== this._connectionSession ||
          Date.now() - observation.lastObservedAt >
            SPIKE3.PORT_OBSERVATION_STALE_MS
        ) {
          throw this._motorPortRequirementError(port);
        }
      }
      const limits = ports.map((port) => this._motorMaxVelocity(port));
      if (limits.some((limit) => !limit)) {
        throw this._unsupportedError(
          "motor types are not known for both movement ports; wait for DeviceMotor notifications"
        );
      }
      const percent = this._speed(value);
      return Math.round((percent * Math.min(...limits)) / 100);
    }

    _stopMode(value) {
      const modes = ["coast", "brake", "hold"];
      const mode = Number.isInteger(value)
        ? modes[value]
        : String(value ?? "brake").toLowerCase();
      if (!modes.includes(mode)) {
        throw this._unsupportedError("invalid motor stop mode");
      }
      return mode;
    }

    // ------------------------------------------------------------------ send

    /**
     * Translate only known Scratch operations to the uploaded controller's
     * explicit command whitelist. A successful BLE write alone is not treated
     * as a successful hub operation; every command waits for a controller ack.
     */
    sendCommand(method, params) {
      try {
        return this._sendCommand(method, params);
      } catch (error) {
        return Promise.reject(error);
      }
    }

    _prepareControllerForScratchCommand(method) {
      const isProjectStart = method === "PROJECT_START";
      if (
        !isProjectStart &&
        !SPIKE3_CONTROLLER_STARTABLE_COMMANDS.has(method)
      )
        return null;
      const runtime = this._runtime;
      const router = runtime?.peripheralExtensions?.spikeprime;
      const api = router?.getControlCenterAPI?.();
      if (!router || router.active !== this) {
        this._recordControllerStartSkipped(
          method,
          "scratch-router-does-not-own-active-hub"
        );
        return Promise.reject(
          Object.assign(
            new Error("The active Scratch SPIKE router does not own this hub"),
            { code: "ERR_CONTROLLER_AUTO_PREPARATION_UNAVAILABLE" }
          )
        );
      }
      if (
        api?.extensionId !== "spikeprime" ||
        api?.hubRouterId !== router.instanceId ||
        typeof api.prepareInternalController !== "function" ||
        typeof api.getState !== "function"
      ) {
        this._recordControllerStartSkipped(
          method,
          "registered-controller-preparation-api-unavailable-or-mismatched"
        );
        return Promise.reject(
          Object.assign(
            new Error(
              "Automatic Brickwright controller preparation is unavailable"
            ),
            { code: "ERR_CONTROLLER_AUTO_PREPARATION_UNAVAILABLE" }
          )
        );
      }
      let state;
      try {
        state = api.getState();
      } catch (error) {
        this._recordControllerStartSkipped(
          method,
          "registered-control-state-unavailable"
        );
        return Promise.reject(error);
      }
      if (
        state.connected !== true ||
        state.protocol !== "spike3" ||
        state.effectiveHubModel !== "prime" ||
        state.standaloneCapable !== true
      ) {
        this._recordControllerStartSkipped(
          method,
          "active-hub-is-not-connected-prime-standalone"
        );
        return Promise.reject(
          Object.assign(
            new Error(
              "Automatic Brickwright controller preparation requires a connected SPIKE Prime hub"
            ),
            { code: "ERR_CONTROLLER_AUTO_PREPARATION_UNAVAILABLE" }
          )
        );
      }
      this._diagnostics.controllerCommandPreparation = {
        timestamp: Date.now(),
        sessionId: this._connectionSession,
        commandName: isProjectStart ? "PROJECT_START" : method,
        outcome: "preparing-internal-controller",
        reason: "fixed-internal-slot",
        controllerSlot: 0,
        hubIdentityAvailable: Boolean(this._link?._device?.id),
      };
      return api.prepareInternalController(
        isProjectStart ? "scratch-project-start" : "scratch-command"
      );
    }

    _sendCommand(method, params) {
      // Report controller state before validating command-specific metadata.
      // Otherwise a project that runs a motor block too early gets a
      // misleading "motor type unknown" error instead of the actual missing
      // hello handshake.
      if (
        this._controllerStopping &&
        (this._controllerStopPromise ||
          this._diagnostics.controllerStatus !== "stopped" ||
          this._diagnostics.lastStopAttempt?.outcome !== "success")
      ) {
        return Promise.reject(this._controllerCommandCancelledError());
      }
      const runningInInternalSlot =
        this._runningControllerSession === this._connectionSession &&
        this._runningControllerSlot === 0;
      if (
        !this._controllerReady ||
        (SPIKE3_CONTROLLER_STARTABLE_COMMANDS.has(method) &&
          !runningInInternalSlot)
      ) {
        const link = this._link;
        const sessionId = this._connectionSession;
        const installGeneration = this._controllerInstallGeneration;
        const prepareController = async () => {
          // PROJECT_STOP_ALL is deferred one microtask to distinguish a red
          // stop from Scratch's same-turn green-flag restart. Let that
          // classification settle before deciding whether a saved controller
          // can be restarted. Commands that began before a real stop are
          // invalidated by the generation checks below.
          if (this._pendingProjectStop && this._projectStopPromise) {
            await this._projectStopPromise;
          }
          if (
            !this.isConnected() ||
            this._link !== link ||
            this._connectionSession !== sessionId ||
            this._controllerInstallGeneration !== installGeneration
          ) {
            throw this._controllerCommandCancelledError();
          }
          if (this._controllerStopping && this._controllerStopPromise) {
            throw this._controllerCommandCancelledError();
          }
          const savedStart = this._prepareControllerForScratchCommand(method);
          if (savedStart) return savedStart;
          return this.ensureControllerReady();
        };
        return prepareController().then(() => {
          if (
            !this.isConnected() ||
            this._link !== link ||
            this._connectionSession !== sessionId ||
            this._controllerInstallGeneration !== installGeneration ||
            this._controllerStopping
          ) {
            throw this._controllerCommandCancelledError();
          }
          if (!this._controllerReady) {
            const error = new Error(t("controllerNotReady"));
            error.code = "ERR_CONTROLLER_NOT_READY";
            throw error;
          }
          return this._sendCommand(method, params);
        });
      }
      const p = params || {};
      const port = String(p.port || "").toUpperCase();
      if (port && !SpikePorts.includes(port)) {
        return Promise.reject(
          this._unsupportedError(`invalid motor port ${port}`)
        );
      }
      const velocity = (value, targetPort = port) =>
        this._motorVelocityForPercent(targetPort, value);
      let stopMode;
      try {
        stopMode = this._stopMode(p.stop_mode ?? p.stop ?? "brake");
      } catch (error) {
        return Promise.reject(error);
      }
      const controllerVersion = Number(
        String(this._controllerVersion || "").split("/").pop()
      );
      const acceleration = Number(p.acceleration ?? 1000);
      const deceleration = Number(p.deceleration ?? acceleration);
      if (![acceleration, deceleration].every((value) =>
        Number.isInteger(value) && value >= 1 && value <= 10000
      )) {
        return Promise.reject(this._unsupportedError("motor ramps must be integers from 1 to 10000"));
      }
      const rampFields = controllerVersion >= 3
        ? {acceleration, deceleration}
        : {};
      const requireControllerV3 = (feature) => {
        if (controllerVersion >= 3) return null;
        const error = Object.assign(
          new Error(`${feature} requires Brickwright SPIKE controller version 3`),
          {code: "ERR_CONTROLLER_UPDATE_REQUIRED"}
        );
        return error;
      };

      switch (method) {
        case "scratch.motor_start":
        case "scratch.motor_set_speed":
          return this._sendTunnelJSON({
            cmd: "motor.run",
            port,
            velocity: velocity(p.speed, port),
            stop_mode: stopMode,
            ...(controllerVersion >= 3 ? {acceleration} : {}),
          });
        case "scratch.motor_stop":
          return this._sendTunnelJSON({
            cmd: "motor.stop",
            port,
            stop_mode: stopMode,
          });
        case "scratch.sound_stop":
          return this._sendTunnelJSON({ cmd: "sound.stop" });
        case "scratch.motor_power":
          return this._sendTunnelJSON({
            cmd: "motor.power",
            port,
            power: Math.max(
              -10000,
              Math.min(10000, Math.round(Number(p.power)))
            ),
          });
        case "scratch.motor_run_for_degrees":
          return this._sendTunnelJSON({
            cmd: "motor.run_degrees",
            port,
            degrees: Math.max(
              -36000,
              Math.min(36000, Math.trunc(Number(p.degrees) || 0))
            ),
            velocity: velocity(p.speed),
            stop_mode: stopMode,
            ...rampFields,
          });
        case "scratch.motor_run_timed":
          return this._sendTunnelJSON({
            cmd: "motor.run_time",
            port,
            duration_ms: Math.max(
              1,
              Math.min(60000, Math.trunc(Number(p.time) || 1))
            ),
            velocity: velocity(p.speed),
            stop_mode: stopMode,
            ...rampFields,
          });
        case "scratch.motor_run_to_position": {
          const path = p.path ?? "shortest";
          const requestedPosition = Number(p.position);
          if (!MOTOR_ANGLE_PATHS.has(path)) {
            return Promise.reject(
              this._unsupportedError(`motor angle path ${path}`)
            );
          }
          if (!Number.isFinite(requestedPosition)) {
            return Promise.reject(
              this._unsupportedError("motor target position must be numeric")
            );
          }
          if (
            this._controllerVersion === "brickwright-spike-controller/1" &&
            path !== "shortest"
          ) {
            return Promise.reject(
              Object.assign(
                new Error(
                  "This SPIKE controller supports only the shortest motor path. Update the Brickwright controller to use another path."
                ),
                { code: "ERR_CONTROLLER_UPDATE_REQUIRED" }
              )
            );
          }
          const controllerVersion = Number(
            String(this._controllerVersion || "").split("/").pop()
          );
          if (![1, 2, 3, 4].includes(controllerVersion)) {
            return Promise.reject(
              Object.assign(
                new Error("SPIKE controller version is not verified"),
                { code: "ERR_CONTROLLER_VERSION_UNVERIFIED" }
              )
            );
          }
          return this._sendTunnelJSON({
            cmd: "motor.run_to_position",
            port,
            position: ((Math.trunc(requestedPosition) % 360) + 360) % 360,
            velocity: Math.max(1, Math.abs(velocity(p.speed, port))),
            stop_mode: stopMode,
            path,
            ...rampFields,
          });
        }
        case "scratch.motor_run_relative_position": {
          const error = requireControllerV3("Relative motor position");
          if (error) return Promise.reject(error);
          const position = Number(p.position);
          if (!Number.isFinite(position)) {
            return Promise.reject(this._unsupportedError("relative target position must be numeric"));
          }
          return this._sendTunnelJSON({
            cmd: "motor.run_relative_target",
            port,
            position: Math.max(-36000, Math.min(36000, Math.trunc(position))),
            velocity: velocity(p.speed),
            stop_mode: stopMode,
            ...rampFields,
          });
        }
        case "scratch.display_set_pixel":
          return this._sendTunnelJSON({
            cmd: "matrix.pixel",
            x: Math.trunc(Number(p.x)),
            y: Math.trunc(Number(p.y)),
            brightness: Math.max(
              0,
              Math.min(100, Math.round(Number(p.brightness)))
            ),
          });
        case "scratch.display_clear":
          return this._sendTunnelJSON({ cmd: "matrix.clear" });
        case "scratch.display_pattern": {
          const pixels = Array.isArray(p.pixels)
            ? p.pixels.map((pixel) =>
                Math.max(0, Math.min(100, Math.round(Number(pixel) || 0)))
              )
            : String(p.pixels || "")
                .slice(0, 25)
                .padEnd(25, "0")
                .split("")
                .map((pixel) =>
                  Math.round(((parseInt(pixel, 16) || 0) * 100) / 15)
                );
          return this._sendTunnelJSON({ cmd: "matrix.pattern", pixels });
        }
        case "scratch.display_text": {
          if (
            typeof p.text !== "string" ||
            new TextEncoder().encode(p.text).length > 32
          ) {
            return Promise.reject(
              this._unsupportedError(
                "text must be a string of at most 32 UTF-8 bytes"
              )
            );
          }
          return this._sendTunnelJSON({ cmd: "matrix.text", text: p.text });
        }
        case "scratch.display_image":
          return this._sendTunnelJSON({
            cmd: "matrix.image",
            image_id: Math.trunc(Number(p.image_id)),
          });
        case "scratch.display_orientation":
          return this._sendTunnelJSON({
            cmd: "matrix.orientation",
            orientation: String(p.orientation).toLowerCase(),
          });
        case "scratch.center_button_lights":
          return this._sendTunnelJSON({
            cmd: "hub.light",
            color_index: Math.trunc(Number(p.color)),
          });
        case "scratch.matrix3_show":
          return this._sendTunnelJSON({
            cmd: "matrix3.show",
            port,
            pixels: p.pixels,
          });
        case "scratch.matrix3_pixel":
          return this._sendTunnelJSON({
            cmd: "matrix3.pixel",
            port,
            x: Math.trunc(Number(p.x)),
            y: Math.trunc(Number(p.y)),
            intensity: Math.trunc(Number(p.intensity)),
          });
        case "scratch.matrix3_clear":
          return this._sendTunnelJSON({ cmd: "matrix3.clear", port });
        case "scratch.distance_lights":
          return this._sendTunnelJSON({
            cmd: "distance.lights",
            port,
            pixels: p.pixels,
          });
        case "scratch.motor_reset_position":
          return this._sendTunnelJSON({
            cmd: "motor.reset_position",
            port,
            position: Math.trunc(Number(p.position) || 0),
          });
        case "scratch.motor_set_stop_action":
          return this._sendTunnelJSON({
            cmd: "motor.set_stop_action",
            port,
            stop_mode: stopMode,
          });
        case "scratch.motion_reset_yaw":
          return this._sendTunnelJSON({
            cmd: "motion.reset_yaw",
            angle: Math.max(
              -3600,
              Math.min(3600, Math.trunc(Number(p.angle) || 0))
            ),
          });
        case "scratch.motion_set_yaw_face": {
          const error = requireControllerV3("Changing the yaw reference face");
          if (error) return Promise.reject(error);
          const face = String(p.face || "").toLowerCase();
          if (!["top", "front", "right", "bottom", "back", "left"].includes(face)) {
            return Promise.reject(this._unsupportedError(`unsupported yaw reference face ${face}`));
          }
          return this._sendTunnelJSON({cmd: "motion.set_yaw_face", face});
        }
        case "scratch.motor_pair_configure":
          return this._sendTunnelJSON({
            cmd: "motor_pair.configure",
            left_port: String(p.left_port || "").toUpperCase(),
            right_port: String(p.right_port || "").toUpperCase(),
          });
        case "scratch.motor_pair_move":
          return this._sendTunnelJSON({
            cmd: "motor_pair.move",
            steering: Math.max(
              -100,
              Math.min(100, Math.round(Number(p.steering) || 0))
            ),
            velocity: this._pairVelocityForPercent(p.speed),
            ...(controllerVersion >= 3 ? {acceleration} : {}),
          });
        case "scratch.motor_pair_move_degrees":
          return this._sendTunnelJSON({
            cmd: "motor_pair.move_degrees",
            degrees: Math.trunc(Number(p.degrees) || 0),
            steering: Math.max(
              -100,
              Math.min(100, Math.round(Number(p.steering) || 0))
            ),
            velocity: Math.abs(this._pairVelocityForPercent(p.speed)),
            stop_mode: stopMode,
            ...rampFields,
          });
        case "scratch.motor_pair_move_time":
          return this._sendTunnelJSON({
            cmd: "motor_pair.move_time",
            duration_ms: Math.trunc(Number(p.duration_ms)),
            steering: Math.max(
              -100,
              Math.min(100, Math.round(Number(p.steering) || 0))
            ),
            velocity: Math.abs(this._pairVelocityForPercent(p.speed)),
            stop_mode: stopMode,
            ...rampFields,
          });
        case "scratch.motor_pair_move_tank":
          return this._sendTunnelJSON({
            cmd: "motor_pair.move_tank",
            left_velocity: velocity(p.left_speed, this._movementMotors[0]),
            right_velocity: velocity(p.right_speed, this._movementMotors[1]),
            ...(controllerVersion >= 3 ? {acceleration} : {}),
          });
        case "scratch.motor_pair_move_tank_degrees":
          return this._sendTunnelJSON({
            cmd: "motor_pair.move_tank_degrees",
            degrees: Math.trunc(Number(p.degrees)),
            left_velocity: velocity(p.left_speed, this._movementMotors[0]),
            right_velocity: velocity(p.right_speed, this._movementMotors[1]),
            stop_mode: stopMode,
            ...rampFields,
          });
        case "scratch.motor_pair_move_tank_time":
          return this._sendTunnelJSON({
            cmd: "motor_pair.move_tank_time",
            duration_ms: Math.trunc(Number(p.duration_ms)),
            left_velocity: velocity(p.left_speed, this._movementMotors[0]),
            right_velocity: velocity(p.right_speed, this._movementMotors[1]),
            stop_mode: stopMode,
            ...rampFields,
          });
        case "scratch.motor_pair_stop":
          return this._sendTunnelJSON({
            cmd: "motor_pair.stop",
            stop_mode: stopMode,
          });
        case "scratch.sound_beep":
          return this._sendTunnelJSON({
            cmd: "sound.beep",
            frequency: Math.trunc(Number(p.frequency)),
            duration_ms: Math.trunc(Number(p.duration)),
            volume: Math.trunc(Number(p.volume ?? this._volume)),
          });
        case "scratch.sound_wave":
          return this._sendTunnelJSON({
            cmd: "sound.wave",
            frequency: Math.trunc(Number(p.frequency)),
            duration_ms: Math.trunc(Number(p.duration)),
            volume: Math.trunc(Number(p.volume ?? this._volume)),
            waveform: String(p.waveform).toLowerCase(),
          });
        case "scratch.sound_volume":
          return this._sendTunnelJSON({
            cmd: "sound.volume",
            volume: Math.trunc(Number(p.volume)),
          });
        case "scratch.file_write":
        case "scratch.file_read":
        case "scratch.file_delete":
        case "scratch.file_list":
          return this._sendTunnelJSON({
            cmd: "file.service",
            operation: method.slice("scratch.file_".length),
            filename: p.filename,
            text: p.text,
            offset: p.offset,
            limit: p.limit,
          });
        default:
          return Promise.reject(
            this._unsupportedError(
              `SPIKE 3.x controller does not support ${method}`
            )
          );
      }
    }

    _speed(value) {
      const n = Number(value);
      return Math.max(
        -100,
        Math.min(100, Math.round(Number.isFinite(n) ? n : 0))
      );
    }

    _sendTunnelJSON(command) {
      return this._enqueueControllerCommand(command.cmd, command);
    }

    _notConnectedError() {
      const error = new Error(t("notConnected"));
      error.code = "ERR_HUB_NOT_CONNECTED";
      return error;
    }

    _unsupportedError(message) {
      const error = new Error(`${t("controllerUnsupported")}: ${message}`);
      error.code = "ERR_UNSUPPORTED_HUB_COMMAND";
      this._recordCommunicationError(error);
      return error;
    }

    _sendTunnelPayload(
      payload,
      useLimiter = true,
      beforeSend = null,
      controllerCommand = null
    ) {
      if (!this.isConnected()) return Promise.reject(this._notConnectedError());
      const bytes = new TextEncoder().encode(payload);
      if (bytes.length > 0xffff) {
        return Promise.reject(
          this._unsupportedError("TunnelMessage is too large")
        );
      }
      const message = new Uint8Array(3 + bytes.length);
      message[0] = SPIKE3.TUNNEL;
      message[1] = bytes.length & 0xff;
      message[2] = (bytes.length >> 8) & 0xff;
      message.set(bytes, 3);
      if (
        this._link?.kind === "gatt" &&
        message.length > this._maxMessageSize
      ) {
        return Promise.reject(
          this._unsupportedError(
            `controller message exceeds the negotiated BLE message size (${this._maxMessageSize})`
          )
        );
      }
      return this._send(message, useLimiter, null, beforeSend, {
        controllerCommand,
      });
    }

    _enqueueControllerCommand(
      commandName,
      fields,
      allowNotReady = false,
      commandOptions = {}
    ) {
      const generation = this._controllerCommandGeneration;
      const commandLink = this._link;
      const run = async () => {
        if (this._pendingProjectStop && this._projectStopPromise) {
          await this._projectStopPromise;
        }
        if (this._link !== commandLink) {
          return Promise.reject(this._controllerCommandCancelledError());
        }
        if (
          this._controllerStopping ||
          generation !== this._controllerCommandGeneration
        ) {
          return Promise.reject(this._controllerCommandCancelledError());
        }
        return this._sendControllerCommand(commandName, fields, allowNotReady, {
          ...commandOptions,
          generation,
        });
      };
      const pending = this._controllerCommandQueue.then(run, run);
      this._controllerCommandQueue = pending.catch(() => {});
      return pending;
    }

    _sendControllerCommand(
      commandName,
      fields = {},
      allowNotReady = false,
      options = {}
    ) {
      const priority = Boolean(options.priority);
      const generation =
        options.generation ?? this._controllerCommandGeneration;
      if (!priority && this._pendingProjectStop && this._projectStopPromise) {
        const deferredStop = this._projectStopPromise;
        const commandLink = this._link;
        return deferredStop.then(() => {
          if (this._link !== commandLink) {
            throw this._controllerCommandCancelledError();
          }
          return this._sendControllerCommand(
            commandName,
            fields,
            allowNotReady,
            { ...options, generation }
          );
        });
      }
      if (!this.isConnected()) return Promise.reject(this._notConnectedError());
      if (
        commandName === "controller.hello" &&
        !this._controllerReady &&
        !this._hasControllerBootEvidence(options.bootEvidence)
      ) {
        const error = Object.assign(
          new Error(t("controllerBootEvidenceRequired")),
          { code: "ERR_CONTROLLER_BOOT_EVIDENCE_REQUIRED" }
        );
        this._recordCommunicationError(error);
        return Promise.reject(error);
      }
      if (
        !priority &&
        (this._controllerStopping ||
          generation !== this._controllerCommandGeneration)
      ) {
        return Promise.reject(this._controllerCommandCancelledError());
      }
      if (!allowNotReady && !this._controllerReady) {
        const error = new Error(t("controllerNotReady"));
        error.code = "ERR_CONTROLLER_NOT_READY";
        this._recordCommunicationError(error);
        return Promise.reject(error);
      }
      const requestId = ++this._controllerCommandId;
      const command = this._encodeControllerCommand(
        commandName,
        fields,
        requestId
      );
      if (commandName === "matrix.text") {
        this._recordDiagnosticEvent("controller-text-request", { requestId });
      }
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(
          () => {
            if (!this._pendingControllerCommands.has(requestId)) return;
            this._pendingControllerCommands.delete(requestId);
            const error = new Error(t("controllerTimeout"));
            error.code = "ERR_CONTROLLER_TIMEOUT";
            if (!priority) {
              this._controllerReady = false;
              this._clearControllerSensorSnapshot();
              this._diagnostics.controllerStatus = "timeout";
            }
            this._recordCommunicationError(error);
            reject(error);
          },
          options.timeoutMs ??
            (new Set([
              "matrix.text",
              "motor.run_degrees",
              "motor.run_time",
              "motor.run_to_position",
              "motor_pair.move_degrees",
              "motor_pair.move_time",
              "motor_pair.move_tank_degrees",
              "motor_pair.move_tank_time",
              "sound.beep",
              "sound.wave",
            ]).has(commandName)
              ? 120000
              : 4000)
        );
        this._pendingControllerCommands.set(requestId, {
          resolve,
          reject,
          timeout,
          commandName,
          generation,
          priority,
          bootEvidence: options.bootEvidence || null,
        });
        const canStillSend = priority
          ? null
          : () =>
              !this._controllerStopping &&
              generation === this._controllerCommandGeneration &&
              (commandName !== "controller.hello" ||
                this._controllerReady ||
                this._hasControllerBootEvidence(options.bootEvidence));
        this._sendTunnelPayload(
          JSON.stringify(command),
          !priority,
          canStillSend,
          commandName
        ).catch((error) => {
          const pending = this._pendingControllerCommands.get(requestId);
          if (!pending) return;
          this._pendingControllerCommands.delete(requestId);
          clearTimeout(pending.timeout);
          this._recordTransportError(error);
          reject(error);
        });
      });
    }

    _encodeControllerCommand(commandName, fields, requestId) {
      const commandCodes = {
        "controller.hello": "h",
        "controller.ping": "p",
        "controller.stop_all": "x",
        "motor.run": "r",
        "motor.stop": "s",
        "motor.power": "u",
        "motor.run_degrees": "d",
        "motor.run_time": "t",
        "motor.run_to_position": "a",
        "motor.run_relative_target": "J",
        "motor.reset_position": "j",
        "motor.set_stop_action": "k",
        "motion.reset_yaw": "N",
        "motion.set_yaw_face": "U",
        "motor_pair.configure": "P",
        "motor_pair.move": "M",
        "motor_pair.move_degrees": "G",
        "motor_pair.move_time": "T",
        "motor_pair.move_tank": "K",
        "motor_pair.move_tank_degrees": "L",
        "motor_pair.move_tank_time": "Y",
        "motor_pair.stop": "Z",
        "matrix.pixel": "l",
        "matrix.pattern": "m",
        "matrix.text": "w",
        "matrix.clear": "c",
        "matrix.image": "I",
        "matrix.orientation": "O",
        "hub.light": "H",
        "matrix3.show": "3",
        "matrix3.pixel": "4",
        "matrix3.clear": "5",
        "distance.lights": "6",
        "sound.beep": "b",
        "sound.wave": "W",
        "sound.volume": "V",
        "sound.stop": "q",
        "file.service": "F",
        "sensor.configure_reflection": "R",
      };
      const fieldCodes = {
        port: "p",
        velocity: "v",
        left_velocity: "j",
        right_velocity: "k",
        left_port: "q",
        right_port: "r",
        steering: "e",
        degrees: "d",
        duration_ms: "t",
        position: "g",
        path: "h",
        // `c` is the command discriminator in the compact wire format. Use
        // separate uppercase keys so a ramp value cannot replace the command.
        acceleration: "A",
        deceleration: "B",
        face: "H",
        power: "u",
        stop_mode: "n",
        x: "x",
        y: "y",
        brightness: "b",
        pixels: "z",
        ["text"]: "t",
        frequency: "f",
        waveform: "w",
        volume: "n",
        image_id: "g",
        orientation: "o",
        color_index: "n",
        angle: "a",
        intensity: "n",
        operation: "k",
        filename: "n",
        offset: "g",
        limit: "u",
        ports: "z",
        generation: "g",
      };
      const code = commandCodes[commandName];
      if (!code)
        throw this._unsupportedError(
          `unsupported controller command ${commandName}`
        );
      const controllerVersion = Number(
        String(this._controllerVersion || "").split("/").pop()
      );
      if (
        ["motor.run_relative_target", "motion.set_yaw_face"].includes(commandName) &&
        controllerVersion < 3
      ) {
        throw Object.assign(
          new Error(`${commandName} requires Brickwright SPIKE controller version 3`),
          {code: "ERR_CONTROLLER_UPDATE_REQUIRED"}
        );
      }
      const encoded = { i: requestId, c: code };
      for (const [key, value] of Object.entries(fields)) {
        if (key === "cmd") continue;
        if (key === "path") {
          if (commandName !== "motor.run_to_position") {
            throw this._unsupportedError(
              "motor path outside absolute position command"
            );
          }
          if (controllerVersion === 1) {
            if (value !== "shortest") {
              throw Object.assign(
                new Error(
                  "This SPIKE controller supports only the shortest motor path. Update the Brickwright controller to use another path."
                ),
                { code: "ERR_CONTROLLER_UPDATE_REQUIRED" }
              );
            }
            continue;
          }
          if (![2, 3, 4, 5].includes(controllerVersion) || !MOTOR_ANGLE_PATHS.has(value)) {
            throw this._unsupportedError(`unsupported motor path ${value}`);
          }
        }
        if (["acceleration", "deceleration", "face"].includes(key) && controllerVersion < 3) {
          throw Object.assign(
            new Error(`${key} requires Brickwright SPIKE controller version 3`),
            {code: "ERR_CONTROLLER_UPDATE_REQUIRED"}
          );
        }
        const fieldCode = fieldCodes[key];
        if (!fieldCode)
          throw this._unsupportedError(`unsupported controller field ${key}`);
        encoded[fieldCode] = value;
      }
      return encoded;
    }

    _consumeSensorEdge(key) {
      if (!this._sensorEdges.has(key)) return false;
      this._sensorEdges.delete(key);
      return true;
    }

    _recordPortEdges(port, previous, next) {
      const nextColor = next?.type === "color"
        ? normalizeSpikeColorId(next.color)
        : null;
      const previousColor = previous?.type === "color"
        ? normalizeSpikeColorId(previous.color)
        : null;
      if (nextColor !== null && nextColor !== previousColor) {
        this._sensorEdges.add(`color:${port}:${nextColor}`);
      }
      if (next?.type === "force") {
        const previousPressed =
          previous?.type === "force" && Boolean(previous.pressed);
        const pressed = Boolean(next.pressed);
        const hardPressed = Number(next.force) > 8;
        const wasHardPressed =
          previous?.type === "force" && Number(previous.force) > 8;
        if (!previousPressed && pressed)
          this._sensorEdges.add(`force:${port}:pressed`);
        if (previousPressed && !pressed)
          this._sensorEdges.add(`force:${port}:released`);
        if (!wasHardPressed && hardPressed)
          this._sensorEdges.add(`force:${port}:hard pressed`);
      }
    }

    _handleControllerReflectionSamples(message) {
      const telemetry = this._diagnostics.reflectionTelemetry;
      const receivedAt = Date.now();
      const sequenceModulus = 0x80000000;
      if (!Number.isInteger(message?.q) || message.q < 0 || message.q >= sequenceModulus ||
          !Number.isInteger(message?.h) ||
          !Array.isArray(message.v) ||
          !Array.isArray(message.x)) {
        telemetry.errorCount++;
        telemetry.status = "malformed-message";
        telemetry.lastError = {
          receivedAt,
          reason: "invalid-reflection-message-shape",
        };
        return;
      }
      const workerBootId = Number.isInteger(message.b) && message.b >= 0
        ? message.b
        : null;
      const workerRestarted = workerBootId !== null &&
        telemetry.workerBootId !== null &&
        telemetry.workerBootId !== workerBootId;
      if (workerRestarted) {
        telemetry.workerRestartCount++;
        telemetry.lastSequence = null;
        telemetry.lastHubTick = null;
        telemetry.ports = {};
        for (const port of SpikePorts) {
          const current = this._portValues[port];
          if (!current || !Object.prototype.hasOwnProperty.call(current, "reflection")) continue;
          const next = {...current};
          delete next.reflection;
          delete next.reflectionPercent;
          delete next.reflectionReceivedAt;
          delete next.reflectionHubSequence;
          delete next.reflectionSampleSequence;
          this._portValues[port] = next;
        }
        this._reflectionPortsConfigured = null;
      }
      if (workerBootId !== null) telemetry.workerBootId = workerBootId;

      const previousSequence = telemetry.lastSequence;
      if (Number.isInteger(previousSequence)) {
        const distance = (message.q - previousSequence + sequenceModulus) % sequenceModulus;
        if (distance === 0) {
          telemetry.duplicateFrameCount++;
          return;
        }
        if (distance > sequenceModulus / 2) {
          telemetry.outOfOrderFrameCount++;
          return;
        }
        if (distance > 1) telemetry.frameGapCount += distance - 1;
      }
      telemetry.sessionId = this._connectionSession;
      telemetry.lastSequence = message.q;
      telemetry.lastWorkerHeartbeatAt = receivedAt;
      const legacyMessage = workerBootId === null && message.g === undefined;
      const configurationMatches = legacyMessage ||
        (Number.isInteger(message.g) &&
          message.g === this._reflectionConfigurationGeneration);
      telemetry.configurationGeneration = Number.isInteger(message.g)
        ? message.g
        : telemetry.configurationGeneration;
      if (message.m && typeof message.m === "object" && !Array.isArray(message.m)) {
        const metricFields = [
          "apiCalls", "validResults", "internalUpdates", "invalidResults",
          "readErrors", "sampleSendAttempts", "sampleSendSuccesses",
          "frameSendAttempts", "frameSendSuccesses", "sendErrors",
          "lastApiDurationMs", "cycleDurationMs", "sendDurationMs",
        ];
        telemetry.controllerMetrics = Object.fromEntries(metricFields
          .filter((key) => message.m[key] === null || Number.isFinite(message.m[key]))
          .map((key) => [key, message.m[key]]));
      }
      if (message.v.length === 0 && message.x.length === 0) {
        telemetry.status = "worker-active";
        telemetry.lastHubTick = message.h;
      }
      if (!configurationMatches) {
        telemetry.status = "configuration-mismatch";
        telemetry.ignoredCount += message.v.length + message.x.length;
        if (this._controllerReady && this.isConnected()) {
          this._syncReflectionPorts().catch((error) => this._recordCommunicationError(error));
        }
        return;
      }
      if (workerRestarted && this._controllerReady && this.isConnected()) {
        this._syncReflectionPorts().catch((error) => this._recordCommunicationError(error));
      }
      const observations = this._portObservations;
      const resolvePort = (entry) => {
        const index = Array.isArray(entry) ? entry[0] : NaN;
        if (!Number.isInteger(index) || index < 0 || index >= SpikePorts.length) {
          telemetry.ignoredCount++;
          return null;
        }
        const port = SpikePorts[index];
        const observation = observations[port];
        if (!observation ||
            observation.sessionId !== this._connectionSession ||
            observation.type !== "color" ||
            !Number.isFinite(observation.lastObservedAt) ||
            receivedAt - observation.lastObservedAt > SPIKE3.PORT_OBSERVATION_STALE_MS) {
          telemetry.ignoredCount++;
          return null;
        }
        return {port, observation};
      };

      for (const sample of message.v) {
        const resolved = resolvePort(sample);
        if (!resolved) continue;
        const [, value, hubTick, sampleSequence] = sample;
        if ((sample.length !== 3 && sample.length !== 4) ||
            !Number.isInteger(value) || value < 0 || value > 100 ||
            !Number.isInteger(hubTick) ||
            (sample.length === 4 && (!Number.isInteger(sampleSequence) ||
              sampleSequence < 0 || sampleSequence >= sequenceModulus))) {
          telemetry.errorCount++;
          telemetry.lastError = {
            receivedAt,
            port: resolved.port,
            reason: "invalid-reflection-sample",
          };
          continue;
        }
        const previousPortTelemetry = telemetry.ports[resolved.port] || {
          sampleCount: 0,
          lastReceivedAt: null,
          lastIntervalMs: null,
          maxIntervalMs: 0,
          lastSampleSequence: null,
          sampleGapCount: 0,
          duplicateSampleCount: 0,
          outOfOrderSampleCount: 0,
        };
        if (sample.length === 4 && Number.isInteger(previousPortTelemetry.lastSampleSequence)) {
          const sampleDistance = (sampleSequence - previousPortTelemetry.lastSampleSequence + sequenceModulus) % sequenceModulus;
          if (sampleDistance === 0) {
            telemetry.duplicateSampleCount++;
            previousPortTelemetry.duplicateSampleCount++;
            continue;
          }
          if (sampleDistance > sequenceModulus / 2) {
            telemetry.outOfOrderSampleCount++;
            previousPortTelemetry.outOfOrderSampleCount++;
            continue;
          }
          if (sampleDistance > 1) {
            const missing = sampleDistance - 1;
            telemetry.sampleGapCount += missing;
            previousPortTelemetry.sampleGapCount += missing;
          }
        }
        const interval = Number.isFinite(previousPortTelemetry.lastReceivedAt)
          ? Math.max(0, receivedAt - previousPortTelemetry.lastReceivedAt)
          : null;
        const current = this._portValues[resolved.port] || {};
        const next = {
          ...current,
          reflection: value,
          reflectionPercent: value,
          reflectionReceivedAt: receivedAt,
          reflectionSessionId: this._connectionSession,
          reflectionDeviceType: resolved.observation.deviceType,
          reflectionStatus: "received",
          reflectionSampleSource: "spike3-controller-notification",
          reflectionConnectionSession: this._connectionSession,
          reflectionHubSequence: message.q,
          reflectionSampleSequence: sample.length === 4 ? sampleSequence : null,
          reflectionWorkerBootId: workerBootId,
          reflectionConfigurationGeneration: Number.isInteger(message.g) ? message.g : null,
          reflectionHubTick: hubTick,
        };
        this._portValues[resolved.port] = next;
        telemetry.sampleCount++;
        telemetry.status = "received";
        telemetry.lastReceivedAt = receivedAt;
        telemetry.lastHubTick = hubTick;
        telemetry.lastIntervalMs = interval;
        if (Number.isFinite(interval)) {
          telemetry.maxIntervalMs = Math.max(telemetry.maxIntervalMs, interval);
        }
        telemetry.ports[resolved.port] = {
          sampleCount: previousPortTelemetry.sampleCount + 1,
          lastReceivedAt: receivedAt,
          lastIntervalMs: interval,
          maxIntervalMs: Number.isFinite(interval)
            ? Math.max(previousPortTelemetry.maxIntervalMs || 0, interval)
            : previousPortTelemetry.maxIntervalMs || 0,
          lastSampleSequence: sample.length === 4 ? sampleSequence : previousPortTelemetry.lastSampleSequence,
          sampleGapCount: previousPortTelemetry.sampleGapCount || 0,
          duplicateSampleCount: previousPortTelemetry.duplicateSampleCount || 0,
          outOfOrderSampleCount: previousPortTelemetry.outOfOrderSampleCount || 0,
        };
      }

      for (const error of message.x) {
        const resolved = resolvePort(error);
        if (!resolved) continue;
        const reason = typeof error[1] === "string" ? error[1] : "read-error";
        telemetry.errorCount++;
        telemetry.status = "read-error";
        telemetry.lastError = {
          receivedAt,
          port: resolved.port,
          reason,
        };
        const current = this._portValues[resolved.port];
        if (current) {
          this._portValues[resolved.port] = {
            ...current,
            reflectionStatus: "read-error",
          };
        }
      }
    }

    _handleControllerSensorSnapshot(snapshot) {
      if (!snapshot || typeof snapshot !== "object") return;
      this._controllerSensorReceivedAt = Date.now();
      this._lastControllerSensorReceivedAt = this._controllerSensorReceivedAt;
      this._controllerSensorSnapshotCurrent = true;
      this._controllerSnapshotImuCountAtReceive =
        this._diagnostics.imuNotificationCount;
      const finiteArray = (value, length) =>
        Array.isArray(value) &&
        value.length === length &&
        value.every(
          (item) => typeof item === "number" && Number.isFinite(item)
        );
      if (finiteArray(snapshot.angles, 3)) {
        // LEGO's SPIKE 3 motion_sensor.tilt_angles() returns decidegrees.
        const [yaw, pitch, roll] = snapshot.angles.map((value) => value / 10);
        this._sensors.angle = { yaw, pitch, roll };
      } else if (Object.prototype.hasOwnProperty.call(snapshot, "angles")) {
        this._sensors.angle = { yaw: null, pitch: null, roll: null };
      }
      if (finiteArray(snapshot.gyro_filtered, 3)) {
        const [x, y, z] = snapshot.gyro_filtered.map((value) => value / 10);
        this._sensors.gyroFiltered = { x, y, z };
      } else if (
        Object.prototype.hasOwnProperty.call(snapshot, "gyro_filtered")
      ) {
        this._sensors.gyroFiltered = { x: null, y: null, z: null };
      }
      if (finiteArray(snapshot.acceleration_filtered, 3)) {
        // The SPIKE 3 API and the block labels use milli-g.
        const [x, y, z] = snapshot.acceleration_filtered;
        this._sensors.accelerationFiltered = { x, y, z };
      } else if (
        Object.prototype.hasOwnProperty.call(snapshot, "acceleration_filtered")
      ) {
        this._sensors.accelerationFiltered = { x: null, y: null, z: null };
      }
      if (typeof snapshot.up_face === "string") {
        const face = snapshot.up_face.toLowerCase();
        if (
          ["top", "front", "right", "bottom", "back", "left"].includes(face)
        ) {
          this._sensors.faceUp = face;
          this._sensors.orientation = {
            top: SpikeOrientation.up,
            front: SpikeOrientation.front,
            right: SpikeOrientation.rightside,
            bottom: SpikeOrientation.down,
            back: SpikeOrientation.back,
            left: SpikeOrientation.leftside,
          }[face];
        }
      } else if (Object.prototype.hasOwnProperty.call(snapshot, "up_face")) {
        this._sensors.faceUp = null;
        this._sensors.orientation = null;
      }
      if (snapshot.gesture !== undefined) {
        const gesture = snapshot.gesture;
        const validGestures = ["tapped", "doubletapped", "shake", "freefall"];
        if (
          validGestures.includes(gesture) &&
          gesture !== this._lastControllerGesture
        ) {
          this._sensorEdges.add(`gesture:${gesture}`);
        }
        this._lastControllerGesture = validGestures.includes(gesture)
          ? gesture
          : null;
        for (const name of validGestures)
          this._sensors.gestures[name] = name === gesture;
      } else if (Object.prototype.hasOwnProperty.call(snapshot, "gesture")) {
        this._lastControllerGesture = null;
        for (const name of ["tapped", "doubletapped", "shake", "freefall"]) {
          this._sensors.gestures[name] = false;
        }
      }
      if (snapshot.buttons && typeof snapshot.buttons === "object") {
        for (const name of ["left", "right"]) {
          const index = name === "left" ? 0 : 2;
          const pressed = snapshot.buttons[name];
          if (typeof pressed !== "boolean") {
            this._sensors.buttons[index] = null;
            continue;
          }
          const previous = this._sensors.buttons[index] === 1;
          this._sensors.buttons[index] = pressed ? 1 : 0;
          if (!previous && pressed) this._sensorEdges.add(`button:${name}`);
        }
        // The public SPIKE 3 button API does not expose the power button.
        this._sensors.buttons[1] = null;
      }
      if (
        typeof snapshot.hub_temperature === "number" &&
        Number.isFinite(snapshot.hub_temperature)
      ) {
        this._sensors.hubTemp = snapshot.hub_temperature / 10;
      } else if (
        Object.prototype.hasOwnProperty.call(snapshot, "hub_temperature")
      ) {
        this._sensors.hubTemp = null;
      }
      if (snapshot.ports && typeof snapshot.ports === "object") {
        for (const [port, reading] of Object.entries(snapshot.ports)) {
          if (
            !SpikePorts.includes(port) ||
            !reading ||
            typeof reading !== "object"
          )
            continue;
          const previous = this._portValues[port] || {};
          const next = { ...previous };
          if (
            typeof reading.reflection === "number" &&
            Number.isFinite(reading.reflection)
          ) {
            const observation = this._portObservations[port];
            if (observation?.sessionId === this._connectionSession &&
                observation.type === "color") {
              next.reflection = reading.reflection;
              next.reflectionReceivedAt = Date.now();
              next.reflectionSessionId = this._connectionSession;
              next.reflectionDeviceType = observation.deviceType;
              next.reflectionStatus = "received";
              next.reflectionSampleSource = "spike3-controller-notification";
              next.reflectionConnectionSession = this._connectionSession;
            } else {
              delete next.reflection;
              delete next.reflectionReceivedAt;
              delete next.reflectionSessionId;
              delete next.reflectionDeviceType;
              next.reflectionStatus = "device-not-confirmed";
            }
          } else {
            if (Object.prototype.hasOwnProperty.call(reading, "reflection")) {
              next.reflection = null;
              next.reflectionReceivedAt = null;
              delete next.reflectionSessionId;
              delete next.reflectionDeviceType;
              next.reflectionStatus = reading.reflection_status || "unavailable";
              if (reading.reflection_error) {
                next.reflectionError = String(reading.reflection_error);
              }
            } else {
              delete next.reflection;
              delete next.reflectionReceivedAt;
              delete next.reflectionSessionId;
              delete next.reflectionDeviceType;
              delete next.reflectionStatus;
              delete next.reflectionError;
            }
          }
          if (
            typeof reading.distance_mm === "number" &&
            Number.isFinite(reading.distance_mm)
          ) {
            next.type = "distance";
            next.distanceMM =
              reading.distance_mm < 0 ? null : reading.distance_mm;
            next.distance =
              reading.distance_mm < 0 ? null : reading.distance_mm / 10;
          } else if (
            Object.prototype.hasOwnProperty.call(reading, "distance_mm")
          ) {
            next.distanceMM = null;
            next.distance = null;
          }
          if (
            typeof reading.force === "number" &&
            Number.isFinite(reading.force)
          ) {
            next.type = "force";
            next.force = reading.force;
            if (typeof reading.pressed === "boolean")
              next.pressed = reading.pressed;
          } else if (Object.prototype.hasOwnProperty.call(reading, "force")) {
            delete next.force;
            delete next.pressed;
          }
          if (
            typeof reading.color === "number" &&
            Number.isInteger(reading.color)
          ) {
            next.type = "color";
            next.color = reading.color;
          } else if (Object.prototype.hasOwnProperty.call(reading, "color")) {
            delete next.color;
          }
          if (finiteArray(reading.rgb, 3)) {
            next.type = "color";
            [next.red, next.green, next.blue] = reading.rgb;
          } else if (Object.prototype.hasOwnProperty.call(reading, "rgb")) {
            delete next.red;
            delete next.green;
            delete next.blue;
          }
          if (
            typeof reading.reflection === "number" &&
            Number.isFinite(reading.reflection)
          ) {
            this._recordPortEdges(port, previous, next);
          }
          this._portValues[port] = next;
        }
        for (const port of SpikePorts) {
          if (Object.prototype.hasOwnProperty.call(snapshot.ports, port))
            continue;
          const current = this._portValues[port];
          if (
            !current ||
            !Object.prototype.hasOwnProperty.call(current, "reflection")
          )
            continue;
          const next = { ...current };
          delete next.reflection;
          this._portValues[port] = next;
        }
      }
    }

    _getControllerSensorStatus() {
      if (this._diagnostics.controllerStatus === "stopped") {
        return "stopped";
      }
      if (this._diagnostics.controllerStatus === "stopping") return "stopping";
      if (this._controllerReady) {
        return this._controllerSensorSnapshotCurrent ? "received" : "waiting";
      }
      if (this._lastControllerSensorReceivedAt !== null) return "stale";
      return "inactive";
    }

    _clearControllerSensorSnapshot() {
      const snapshotOverwroteLatestImu =
        this._controllerSnapshotImuCountAtReceive !== null &&
        this._controllerSnapshotImuCountAtReceive ===
          this._diagnostics.imuNotificationCount;
      this._controllerSensorSnapshotCurrent = false;
      this._controllerSensorReceivedAt = null;
      this._sensors.accelerationFiltered = { x: null, y: null, z: null };
      this._sensors.gyroFiltered = { x: null, y: null, z: null };
      this._sensors.hubTemp = null;
      this._sensors.buttons = [null, null, null, null];
      this._sensors.gestures = {
        tapped: false,
        doubletapped: false,
        shake: false,
        freefall: false,
      };
      this._lastControllerGesture = null;
      if (snapshotOverwroteLatestImu) {
        this._sensors.angle = { pitch: null, roll: null, yaw: null };
        this._sensors.faceUp = null;
        this._sensors.orientation = null;
      }
      for (const edge of this._sensorEdges) {
        if (edge.startsWith("gesture:") || edge.startsWith("button:")) {
          this._sensorEdges.delete(edge);
        }
      }
      for (const port of SpikePorts) {
        const current = this._portValues[port];
        if (
          !current ||
          !Object.prototype.hasOwnProperty.call(current, "reflection")
        ) {
          continue;
        }
        const next = { ...current };
        delete next.reflection;
        this._portValues[port] = next;
      }
      this._reflectionPortsConfigured = null;
    }

    _syncReflectionPorts() {
      if (!this._controllerReady) return Promise.resolve();
      const ports = SpikePorts.filter(
        (port) =>
          this._portValues[port]?.type === "color" &&
          this._portObservations[port]?.sessionId === this._connectionSession &&
          Date.now() - this._portObservations[port].lastObservedAt <=
            SPIKE3.PORT_OBSERVATION_STALE_MS
      );
      const signature = ports
        .map((port) => `${port}:${this._portObservations[port]?.deviceType ?? ""}`)
        .join(",");
      if (signature === this._reflectionPortsConfigured)
        return Promise.resolve();
      const previousSignature = this._reflectionPortsConfigured;
      if (!signature && previousSignature === null) {
        return Promise.resolve();
      }
      this._reflectionConfigurationGeneration++;
      const generation = this._reflectionConfigurationGeneration;
      this._invalidateReflectionReadings();
      this._reflectionPortsConfigured = signature;
      return this._sendControllerCommand("sensor.configure_reflection", { ports, generation }).catch(
        (error) => {
          if (this._reflectionPortsConfigured === signature) {
            this._reflectionPortsConfigured = null;
          }
          this._diagnostics.reflectionTelemetry.status = "configuration-failed";
          this._recordCommunicationError(error);
          throw error;
        }
      );
    }

    _invalidateReflectionReadings() {
      for (const port of SpikePorts) {
        const current = this._portValues[port];
        if (!current || !Object.prototype.hasOwnProperty.call(current, "reflection")) continue;
        const next = {...current};
        for (const key of [
          "reflection", "reflectionPercent", "reflectionReceivedAt",
          "reflectionSessionId", "reflectionDeviceType", "reflectionStatus",
          "reflectionSampleSource", "reflectionConnectionSession",
          "reflectionHubSequence", "reflectionSampleSequence",
          "reflectionWorkerBootId", "reflectionConfigurationGeneration",
          "reflectionHubTick",
        ]) delete next[key];
        this._portValues[port] = next;
      }
    }

    _handleTunnelMessage(data) {
      if (data.length < 3) {
        this._recordCommunicationError("truncated TunnelMessage header");
        return;
      }
      const payloadSize = data[1] | (data[2] << 8);
      if (payloadSize !== data.length - 3) {
        this._recordCommunicationError(
          `TunnelMessage payload size mismatch: expected ${payloadSize}, received ${data.length - 3}`
        );
        return;
      }
      let response;
      try {
        response = JSON.parse(new TextDecoder().decode(data.slice(3)).trim());
      } catch (error) {
        this._recordCommunicationError(
          `invalid controller response JSON: ${error.message}`
        );
        return;
      }
      if (!response || typeof response !== "object") {
        this._recordCommunicationError("controller response must be an object");
        return;
      }
      if (response.e === "sensor") {
        if (!this._controllerReady || this._controllerStopping) {
          this._recordDiagnosticEvent("controller-sensor-snapshot-ignored", {
            reason: this._controllerStopping
              ? "controller-stopping"
              : "controller-not-ready",
          });
          return;
        }
        this._handleControllerSensorSnapshot(response.v);
        return;
      }
      if (response.e === "reflection") {
        if (!this._controllerReady || this._controllerStopping) {
          this._diagnostics.reflectionTelemetry.ignoredCount++;
          return;
        }
        this._handleControllerReflectionSamples(response);
        return;
      }
      if (response.c === "o" || response.event === "pong") {
        this._lastControllerPongAt = Date.now();
        this._diagnostics.lastControllerResponseAt = this._lastControllerPongAt;
        return;
      }
      const requestId = response.i ?? response.request_id;
      const pending = this._pendingControllerCommands.get(requestId);
      if (!pending) {
        if (response.ok === false) {
          this._recordCommunicationError(
            `${response.error?.code || response.error || "controller_error"}: ${response.error?.message || response.detail || "unknown controller error"}`
          );
        }
        return;
      }
      if (
        pending.commandName === "controller.hello" &&
        !this._hasControllerBootEvidence(pending.bootEvidence)
      ) {
        this._pendingControllerCommands.delete(requestId);
        clearTimeout(pending.timeout);
        const error = Object.assign(
          new Error(t("controllerBootEvidenceRequired")),
          { code: "ERR_CONTROLLER_BOOT_EVIDENCE_INVALIDATED" }
        );
        this._diagnostics.controllerStatus = "not-verified";
        this._recordDiagnosticEvent("controller-hello-response-discarded", {
          requestId,
          reason: "callback-ready-evidence-invalidated-before-response",
        });
        pending.reject(error);
        return;
      }
      const state = response.result && response.result.state;
      if (
        response.ok === true &&
        ["accepted", "started"].includes(state) &&
        new Set([
          "motor.run_degrees",
          "motor.run_time",
          "motor.run_to_position",
          "motor_pair.move_degrees",
          "motor_pair.move_time",
          "motor_pair.move_tank_degrees",
          "motor_pair.move_tank_time",
          "sound.beep",
          "sound.wave",
          "matrix.text",
        ]).has(pending.commandName)
      ) {
        pending.lastState = state;
        this._recordDiagnosticEvent("controller-command-stage", {
          requestId,
          command: pending.commandName,
          state,
        });
        return;
      }
      this._pendingControllerCommands.delete(requestId);
      clearTimeout(pending.timeout);
      if (response.ok !== true) {
        const detail =
          response.error?.message ||
          response.detail ||
          "controller rejected the command";
        const error = new Error(`${t("controllerCommandFailed")}: ${detail}`);
        error.code =
          response.error?.code || response.error || "ERR_CONTROLLER_COMMAND";
        this._recordCommunicationError(`${error.message} (${detail})`);
        if (pending.commandName === "matrix.text") {
          this._recordDiagnosticEvent("controller-text-failed", {
            requestId,
            error: error.code,
          });
        }
        pending.reject(error);
        return;
      }
      const result =
        (response.result === "bw-spike-1" ||
          response.result === "bw-spike-2" ||
          response.result === "bw-spike-3" ||
          response.result === "bw-spike-4" ||
          response.result === "bw-spike-5") &&
        pending.commandName === "controller.hello"
          ? {
              protocol: "brickwright-spike-controller",
              version: Number(response.result.slice("bw-spike-".length)),
            }
          : response.result || {};
      if (
        pending.commandName === "controller.hello" &&
        result.protocol === "brickwright-spike-controller" &&
        [1, 2, 3, 4, 5].includes(result.version)
      ) {
        this._controllerReady = true;
        this._controllerVersion = `${result.protocol}/${result.version}`;
        this._diagnostics.controllerStatus = "ready";
        this._diagnostics.controllerVersion = this._controllerVersion;
        this._diagnostics.lastKnownControllerVersion = this._controllerVersion;
        this._recordDiagnosticEvent("controller-hello-acknowledged", {
          version: this._controllerVersion,
          requestId,
        });
        this._syncReflectionPorts().catch(() => {});
        this._startControllerHeartbeat();
        const attempt = this._diagnostics.controllerInstallAttempt;
        if (attempt?.outcome === "in-progress") {
          this._recordControllerInstallStage(
            "controller-hello-acknowledged",
            true
          );
          attempt.programFlowPhase = "controller-ready";
          attempt.outcome = "ready";
          attempt.finishedAt = Date.now();
        }
      }
      this._diagnostics.lastControllerResponseAt = Date.now();
      if (pending.commandName === "matrix.text") {
        this._recordDiagnosticEvent("controller-text-completed", { requestId });
      }
      pending.resolve(result);
    }

    _startControllerHeartbeat() {
      if (this._controllerHeartbeatTimer !== null) {
        clearInterval(this._controllerHeartbeatTimer);
      }
      const generation = this._controllerCommandGeneration;
      this._controllerHeartbeatTimer = setInterval(() => {
        if (
          !this.isConnected() ||
          !this._controllerReady ||
          this._controllerStopping
        ) {
          return;
        }
        this._sendTunnelPayload(
          JSON.stringify({ c: "p" }),
          true,
          () =>
            !this._controllerStopping &&
            this._controllerReady &&
            generation === this._controllerCommandGeneration,
          "controller.ping"
        ).catch((error) => this._recordTransportError(error));
      }, 1000);
    }

    _requestHubResponse(
      message,
      responseType,
      timeoutMs = 5000,
      diagnosticRecord = null,
      useLimiter = true,
      beforeSend = null
    ) {
      if (!this.isConnected()) return Promise.reject(this._notConnectedError());
      if (beforeSend && !beforeSend()) {
        return Promise.reject(
          Object.assign(
            new Error("SPIKE slot cleanup transaction was invalidated"),
            { code: "ERR_CONTROLLER_SLOT_CLEANUP_INVALIDATED" }
          )
        );
      }
      if (this._pendingProtocolResponses.has(responseType)) {
        return Promise.reject(
          this._unsupportedError("another request for this response is pending")
        );
      }
      let resolveRequest;
      let rejectRequest;
      const requestPromise = new Promise((resolve, reject) => {
        resolveRequest = resolve;
        rejectRequest = reject;
      });
      {
        const timeout = setTimeout(() => {
          const pending = this._pendingProtocolResponses.get(responseType);
          if (!pending) return;
          this._pendingProtocolResponses.delete(responseType);
          const error = new Error(
            `Hub protocol response 0x${responseType.toString(16)} timed out`
          );
          error.code = "ERR_HUB_PROTOCOL_TIMEOUT";
          this._recordCommunicationError(error);
          rejectRequest(error);
        }, timeoutMs);
        this._pendingProtocolResponses.set(responseType, {
          resolve: resolveRequest,
          reject: rejectRequest,
          timeout,
          diagnosticRecord,
          promise: requestPromise,
        });
        this._send(message, useLimiter, diagnosticRecord, beforeSend).catch(
          (error) => {
            const pending = this._pendingProtocolResponses.get(responseType);
            if (!pending) return;
            this._pendingProtocolResponses.delete(responseType);
            clearTimeout(pending.timeout);
            rejectRequest(error);
          }
        );
      }
      return requestPromise;
    }

    _handleProtocolResponse(data, wireFrame = null) {
      const pending = this._pendingProtocolResponses.get(data[0]);
      if (!pending) return false;
      this._pendingProtocolResponses.delete(data[0]);
      clearTimeout(pending.timeout);
      if (pending.diagnosticRecord) {
        pending.diagnosticRecord.responseMessageHex =
          this._protocolMessageHex(data);
        pending.diagnosticRecord.responseFrameHex = wireFrame
          ? this._protocolMessageHex(wireFrame)
          : null;
        pending.diagnosticRecord.responseAt = Date.now();
      }
      if (data.length !== 2) {
        const error = new Error(
          `invalid protocol response length for 0x${data[0].toString(16)}: expected 2, received ${data.length}`
        );
        this._recordCommunicationError(error);
        pending.reject(error);
      } else {
        if (
          data[0] === SPIKE3.PROGRAM_FLOW_RESPONSE &&
          data[1] === 0 &&
          this._diagnostics.controllerInstallAttempt?.outcome === "in-progress"
        ) {
          this._diagnostics.controllerStatus = "starting";
          this._recordControllerInstallStage(
            "program-flow-response-accepted",
            true
          );
        }
        pending.resolve({
          ok: data[1] === 0,
          status: data[1],
          receivedAt: Date.now(),
          protocolMessageHex: this._protocolMessageHex(data),
          wireFrameHex: wireFrame ? this._protocolMessageHex(wireFrame) : null,
        });
        if (pending.diagnosticRecord) {
          pending.diagnosticRecord.responseFrameHex = wireFrame
            ? this._protocolMessageHex(wireFrame)
            : null;
        }
      }
      return true;
    }

    _crc32(data, seed = 0) {
      const paddedLength = Math.ceil(data.length / 4) * 4;
      let crc = (seed ^ 0xffffffff) >>> 0;
      for (let i = 0; i < paddedLength; i++) {
        const byte = i < data.length ? data[i] : 0;
        crc ^= byte;
        for (let bit = 0; bit < 8; bit++) {
          crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
        }
      }
      return (crc ^ 0xffffffff) >>> 0;
    }

    _buildClearSlotRequest(slot) {
      return Uint8Array.from([SPIKE3.CLEAR_SLOT_REQUEST, slot]);
    }

    _buildStartFileUploadRequest(fileName, slot, crc) {
      const encodedName = new TextEncoder().encode(fileName);
      if (encodedName.length > 31) {
        throw new RangeError("UTF-8 encoded program filename exceeds 31 bytes");
      }
      const message = new Uint8Array(1 + encodedName.length + 1 + 1 + 4);
      message[0] = SPIKE3.START_FILE_UPLOAD_REQUEST;
      message.set(encodedName, 1);
      // The zero-initialized byte after the name is its NUL terminator.
      const slotOffset = 1 + encodedName.length + 1;
      message[slotOffset] = slot;
      new DataView(message.buffer).setUint32(slotOffset + 1, crc, true);
      return message;
    }

    _buildTransferChunkRequest(runningCrc, chunk) {
      if (chunk.length > 0xffff) {
        throw new RangeError("TransferChunk payload exceeds uint16 size");
      }
      const message = new Uint8Array(7 + chunk.length);
      message[0] = SPIKE3.TRANSFER_CHUNK_REQUEST;
      const view = new DataView(message.buffer);
      view.setUint32(1, runningCrc, true);
      view.setUint16(5, chunk.length, true);
      message.set(chunk, 7);
      return message;
    }

    _buildProgramFlowRequest(stop, slot) {
      return Uint8Array.from([SPIKE3.PROGRAM_FLOW_REQUEST, stop ? 1 : 0, slot]);
    }

    async _waitForInfoResponse(timeoutMs = 3000) {
      if (this._diagnostics.infoResponseReceivedAt !== null) return;
      await new Promise((resolve, reject) => {
        let waiter;
        const timeout = setTimeout(() => {
          this._infoResponseWaiters = (this._infoResponseWaiters || []).filter(
            (candidate) => candidate !== waiter
          );
          reject(new Error("Hub InfoResponse timed out"));
        }, timeoutMs);
        this._infoResponseWaiters = this._infoResponseWaiters || [];
        waiter = {
          resolve: () => {
            clearTimeout(timeout);
            resolve();
          },
          reject: (error) => {
            clearTimeout(timeout);
            reject(error);
          },
        };
        this._infoResponseWaiters.push(waiter);
      });
    }

    _waitForControllerStart(attempt, timeoutMs) {
      const complete = () => {
        if (attempt.programFlowStoppedAt) {
          const consoleOutput = this._diagnostics.recentConsoleOutput;
          const error = Object.assign(
            new Error(
              `${t("controllerStoppedBeforeReady")}${consoleOutput ? `: ${consoleOutput}` : ""}`
            ),
            { code: "ERR_CONTROLLER_STOPPED_BEFORE_READY" }
          );
          attempt.outcome = "startup-error";
          attempt.finishedAt = Date.now();
          this._diagnostics.controllerStatus = "startup-error";
          attempt.stage = "program-stopped-before-handshake";
          attempt.updatedAt = Date.now();
          this._recordDiagnosticEvent("controller-start-failed", {
            slot: attempt.slot,
            reason: "program-stopped-before-handshake",
            consoleOutput,
          });
          return Promise.reject(error);
        }
        if (attempt.programFlowStartedAt) {
          this._recordControllerInstallStage("program-start-notified", true);
          return Promise.resolve({
            timestamp: attempt.programFlowStartedAt,
            action: "start",
          });
        }
        if (!this.isConnected()) {
          const origin = this._diagnostics.lastDisconnect?.origin || "unknown";
          return Promise.reject(
            Object.assign(
              new Error(
                t(
                  "hubDisconnectedBeforeControllerStart",
                  t(`diag.disconnectOrigin.${origin}`)
                )
              ),
              {
                code: "ERR_HUB_DISCONNECTED_BEFORE_CONTROLLER_START",
                disconnectOrigin: origin,
              }
            )
          );
        }
        return null;
      };
      const completed = complete();
      if (completed) return completed;

      return new Promise((resolve, reject) => {
        const waiter = {
          attempt,
          timeout: null,
          resolve: (notification) => {
            this._controllerStartWaiters.delete(waiter);
            clearTimeout(waiter.timeout);
            this._recordControllerInstallStage("program-start-notified", true);
            resolve(notification);
          },
          reject: (error) => {
            this._controllerStartWaiters.delete(waiter);
            clearTimeout(waiter.timeout);
            reject(error);
          },
        };
        waiter.timeout = setTimeout(() => {
          if (!this._controllerStartWaiters.delete(waiter)) return;
          const error = Object.assign(
            new Error(t("controllerStartNotificationTimeout")),
            { code: "ERR_CONTROLLER_START_NOTIFICATION_TIMEOUT" }
          );
          attempt.outcome = "not-verified";
          attempt.finishedAt = Date.now();
          attempt.stage = "start-notification-timeout";
          attempt.updatedAt = Date.now();
          this._diagnostics.controllerStatus = "not-verified";
          this._recordCommunicationError(error);
          reject(error);
        }, timeoutMs);
        this._controllerStartWaiters.add(waiter);
      });
    }

    _waitForProgramFlowStart(afterTimestamp, timeoutMs = 7000) {
      return new Promise((resolve, reject) => {
        const waiter = {
          afterTimestamp,
          resolve: (notification) => {
            this._programFlowStartWaiters.delete(waiter);
            clearTimeout(waiter.timeout);
            resolve(notification);
          },
          reject: (error) => {
            this._programFlowStartWaiters.delete(waiter);
            clearTimeout(waiter.timeout);
            reject(error);
          },
          timeout: null,
        };
        waiter.timeout = setTimeout(() => {
          waiter.reject(
            Object.assign(
              new Error("Hub did not send a ProgramFlow start notification"),
              { code: "ERR_PROGRAM_FLOW_START_TIMEOUT" }
            )
          );
        }, timeoutMs);
        this._programFlowStartWaiters.add(waiter);
      });
    }

    probeController(bootEvidence = null) {
      if (!this.isConnected()) return Promise.reject(this._notConnectedError());
      if (this._controllerReady) {
        return Promise.resolve({
          protocol: "brickwright-spike-controller",
          version: Number(String(this._controllerVersion || "").split("/").pop()),
        });
      }
      const evidence = bootEvidence || this._getCurrentControllerBootEvidence();
      if (!this._hasControllerBootEvidence(evidence)) {
        const error = Object.assign(
          new Error(t("controllerBootEvidenceRequired")),
          { code: "ERR_CONTROLLER_BOOT_EVIDENCE_REQUIRED" }
        );
        this._diagnostics.controllerStatus = "not-verified";
        if (
          this._controllerBootEvidenceWarningSession !== this._connectionSession
        ) {
          this._controllerBootEvidenceWarningSession = this._connectionSession;
          this._recordDiagnosticEvent("controller-hello-not-sent", {
            reason: "current-session-callback-ready-evidence-missing",
          });
          this._recordCommunicationError(error);
        } else {
          this._diagnostics.lastCommunicationError = error.message;
        }
        return Promise.reject(error);
      }
      this._diagnostics.controllerStatus = "checking";
      return this._enqueueControllerCommand("controller.hello", {}, true, {
        bootEvidence: evidence,
      })
        .then((result) => {
          if (
            result.protocol !== "brickwright-spike-controller" ||
            ![1, 2, 3, 4, 5].includes(result.version)
          ) {
            throw new Error(
              `Hub controller returned an incompatible version: ${JSON.stringify(result)}`
            );
          }
          return result;
        })
        .catch((error) => {
          this._controllerReady = false;
          this._diagnostics.controllerStatus = this.isConnected()
            ? this._diagnostics.controllerInstallAttempt?.outcome ===
              "startup-error"
              ? "startup-error"
              : error?.code?.startsWith("ERR_CONTROLLER_BOOT_EVIDENCE")
                ? "not-verified"
                : error?.code === "ERR_CONTROLLER_TIMEOUT"
                  ? "timeout"
                  : "error"
            : "disconnected";
          this._recordCommunicationError(error);
          throw error;
        });
    }

    ensureControllerReady(forceProbe = false) {
      if (!this.isConnected()) return Promise.reject(this._notConnectedError());
      if (this._controllerStopping) {
        return Promise.reject(this._controllerCommandCancelledError());
      }
      if (this._controllerReady) {
        return Promise.resolve({
          protocol: "brickwright-spike-controller",
          version: Number(String(this._controllerVersion || "").split("/").pop()),
        });
      }

      const context = {
        link: this._link,
        sessionId: this._connectionSession,
        generation: this._controllerCommandGeneration,
      };
      const current = this._controllerVerification;
      if (
        current &&
        current.context.link === context.link &&
        current.context.sessionId === context.sessionId &&
        current.context.generation === context.generation
      ) {
        return current.promise;
      }

      const bootEvidence = this._getCurrentControllerBootEvidence();
      const promise = this.probeController(bootEvidence).then((result) => {
        if (
          !this.isConnected() ||
          this._link !== context.link ||
          this._connectionSession !== context.sessionId ||
          this._controllerCommandGeneration !== context.generation ||
          this._controllerStopping
        ) {
          throw this._controllerCommandCancelledError();
        }
        return result;
      });
      const verification = { context, promise };
      this._controllerVerification = verification;
      promise
        .finally(() => {
          if (this._controllerVerification === verification) {
            this._controllerVerification = null;
          }
        })
        .catch(() => {});
      return promise;
    }

    async _handshakeStartedController(attempt, assertCurrent = null) {
      if (assertCurrent) assertCurrent();
      const sessionId = this._connectionSession;
      const link = this._link;
      let bootEvidence;
      try {
        bootEvidence = await this._waitForControllerBootMarker({
          afterTimestamp: attempt.programFlowStartedAt || attempt.startedAt,
          sessionId,
          link,
          timeoutMs: 5000,
          assertCurrent,
        });
      } catch (error) {
        attempt.callbackReadyWaiter = null;
        attempt.callbackReadyObserved = false;
        attempt.bootEvidenceOutcome =
          error?.code === "ERR_CONTROLLER_BOOT_EVIDENCE_TIMEOUT"
            ? "callback-marker-missing"
            : "callback-marker-invalidated";
        this._diagnostics.controllerStatus = "not-verified";
        this._recordDiagnosticEvent("controller-boot-evidence-missing", {
          slot: attempt.slot ?? null,
          reason: attempt.bootEvidenceOutcome,
          errorCode: error?.code || null,
        });
        throw error;
      }
      if (assertCurrent) assertCurrent();
      attempt.callbackReadyWaiter = null;
      attempt.callbackReadyObserved = true;
      attempt.callbackReadyObservedAt = bootEvidence.receivedAt;
      attempt.bootEvidenceOutcome = "callback-marker-received";
      for (let number = 1; number <= 3; number++) {
        if (assertCurrent) assertCurrent();
        if (
          attempt.programFlowStoppedAt ||
          attempt.outcome === "startup-error"
        ) {
          throw Object.assign(new Error(t("controllerStoppedBeforeReady")), {
            code: "ERR_CONTROLLER_STOPPED_BEFORE_READY",
          });
        }
        if (!this.isConnected()) throw this._notConnectedError();
        if (!this._hasControllerBootEvidence(bootEvidence)) {
          throw Object.assign(
            new Error("SPIKE controller boot evidence changed before hello"),
            { code: "ERR_CONTROLLER_BOOT_EVIDENCE_INVALIDATED" }
          );
        }
        this._recordDiagnosticEvent("controller-hello-attempt", {
          number,
          callbackReadyObserved: attempt.callbackReadyObserved,
        });
        try {
          const result = await this.probeController(bootEvidence);
          if (assertCurrent) assertCurrent();
          return result;
        } catch (error) {
          if (error?.code !== "ERR_CONTROLLER_TIMEOUT" || number === 3) {
            throw error;
          }
        }
      }
    }

    async uploadProgramToSlot(source, slot) {
      if (!this.isConnected()) throw this._notConnectedError();
      if (!Number.isInteger(slot) || slot < 0 || slot > 19) {
        throw this._unsupportedError(
          "program slot must be an integer from 0 to 19"
        );
      }
      if (this._link?.kind !== "gatt") {
        throw this._unsupportedError("program transfer requires BLE GATT");
      }
      if (this._runningControllerSlot === slot) {
        throw this._unsupportedError(
          "the selected slot is running the Brickwright controller"
        );
      }
      if (typeof source !== "string" || !source.length) {
        throw this._unsupportedError("program source is empty");
      }
      const generation = this._controllerCommandGeneration;
      const program = new TextEncoder().encode(source);
      const crc = this._crc32(program);
      this._recordDiagnosticEvent("user-program-transfer-started", {
        slot,
        fileName: "program.py",
        bytes: program.length,
        crc32: `0x${crc.toString(16).padStart(8, "0")}`,
      });
      this._assertControllerGeneration(generation);
      await this._waitForInfoResponse();
      this._assertControllerGeneration(generation);
      const clear = await this._requestHubResponse(
        this._buildClearSlotRequest(slot),
        SPIKE3.CLEAR_SLOT_RESPONSE
      );
      this._assertControllerGeneration(generation);
      // LEGO's transfer example accepts a non-acknowledged clear when the
      // selected slot is already empty; the response is still recorded.
      this._recordDiagnosticEvent("user-program-slot-clear-response", {
        slot,
        acknowledged: clear.ok,
        status: clear.status,
      });
      const upload = await this._requestHubResponse(
        this._buildStartFileUploadRequest("program.py", slot, crc),
        SPIKE3.START_FILE_UPLOAD_RESPONSE
      );
      this._assertControllerGeneration(generation);
      if (!upload.ok) throw new Error("Hub rejected StartFileUploadRequest");
      let runningCrc = 0;
      let transferredBytes = 0;
      for (
        let offset = 0;
        offset < program.length;
        offset += this._maxChunkSize
      ) {
        this._assertControllerGeneration(generation);
        const chunk = program.slice(offset, offset + this._maxChunkSize);
        runningCrc = this._crc32(chunk, runningCrc);
        const response = await this._requestHubResponse(
          this._buildTransferChunkRequest(runningCrc, chunk),
          SPIKE3.TRANSFER_CHUNK_RESPONSE
        );
        this._assertControllerGeneration(generation);
        if (!response.ok)
          throw new Error(`Hub rejected program chunk at byte ${offset}`);
        transferredBytes += chunk.length;
      }
      const result = {
        slot,
        fileName: "program.py",
        bytes: program.length,
        crc32: `0x${crc.toString(16).padStart(8, "0")}`,
        transferredBytes,
      };
      this._recordDiagnosticEvent("user-program-transfer-complete", result);
      return result;
    }

    async clearProgramSlot(slot, { beforeSend = null } = {}) {
      if (!this.isConnected()) throw this._notConnectedError();
      if (!Number.isInteger(slot) || slot < 0 || slot > 19) {
        throw this._unsupportedError(
          "program slot must be an integer from 0 to 19"
        );
      }
      if (this._runningControllerSlot === slot) {
        throw this._unsupportedError(
          "cannot clear the currently running program slot"
        );
      }
      await this._waitForInfoResponse();
      if (beforeSend && !beforeSend()) {
        throw Object.assign(
          new Error("SPIKE slot cleanup transaction was invalidated"),
          { code: "ERR_CONTROLLER_SLOT_CLEANUP_INVALIDATED" }
        );
      }
      const response = await this._requestHubResponse(
        this._buildClearSlotRequest(slot),
        SPIKE3.CLEAR_SLOT_RESPONSE,
        5000,
        null,
        true,
        beforeSend
      );
      if (!response.ok)
        throw Object.assign(
          new Error("Hub rejected the program slot clear request"),
          { code: "ERR_HUB_CLEAR_SLOT_REJECTED" }
        );
      this._recordDiagnosticEvent("user-program-slot-cleared", {
        slot,
        status: response.status,
      });
      return { slot, cleared: true };
    }

    async startProgramInSlot(slot) {
      if (!this.isConnected()) throw this._notConnectedError();
      if (!Number.isInteger(slot) || slot < 0 || slot > 19) {
        throw this._unsupportedError(
          "program slot must be an integer from 0 to 19"
        );
      }
      if (this._link?.kind !== "gatt") {
        throw this._unsupportedError("program start requires BLE GATT");
      }
      const afterTimestamp = Date.now();
      const startNotification = this._waitForProgramFlowStart(afterTimestamp);
      const pendingStart = {
        slot,
        sessionId: this._connectionSession,
        requestAt: afterTimestamp,
        notifiedAt: null,
      };
      this._pendingProgramFlowStart = pendingStart;
      if (this._controllerHeartbeatTimer !== null) {
        clearInterval(this._controllerHeartbeatTimer);
        this._controllerHeartbeatTimer = null;
      }
      this._controllerReady = false;
      this._controllerVersion = null;
      this._diagnostics.controllerStatus = "starting-user-program";
      this._clearControllerSensorSnapshot();
      this._recordDiagnosticEvent("user-program-start-requested", { slot });
      try {
        const response = await this._requestHubResponse(
          this._buildProgramFlowRequest(false, slot),
          SPIKE3.PROGRAM_FLOW_RESPONSE
        );
        if (!response.ok)
          throw new Error("Hub rejected ProgramFlowRequest(start)");
        this._recordDiagnosticEvent("user-program-start-request-accepted", {
          slot,
          responseAt: response.receivedAt,
          status: response.status,
        });
        const notification = await startNotification;
        if (this._pendingProgramFlowStart === pendingStart) {
          this._pendingProgramFlowStart = null;
        }
        this._recordDiagnosticEvent("user-program-start-notified", {
          slot,
          notificationAt: notification.timestamp,
        });
        this._diagnostics.controllerStatus = "not-verified";
        return { slot, startedAt: notification.timestamp };
      } catch (error) {
        startNotification.catch(() => {});
        if (this._pendingProgramFlowStart === pendingStart) {
          this._pendingProgramFlowStart = null;
        }
        if (
          this._runningControllerSession === pendingStart.sessionId &&
          this._runningControllerSlot === slot
        ) {
          this._runningControllerSlot = null;
          this._runningControllerSession = null;
        }
        this._diagnostics.controllerStatus = "not-verified";
        this._recordCommunicationError(error);
        throw error;
      }
    }

    _controllerInstallCancelledError() {
      return Object.assign(
        new Error("SPIKE controller installation was cancelled by stop"),
        { code: "ERR_CONTROLLER_INSTALL_CANCELLED_BY_STOP" }
      );
    }

    _assertControllerInstallGeneration(generation) {
      if (generation !== this._controllerInstallGeneration) {
        if (!this.isConnected()) throw this._notConnectedError();
        throw this._controllerInstallCancelledError();
      }
    }

    _getActiveProgramForControllerInstall() {
      const status = this._diagnostics.controllerStatus;
      const attempt = this._diagnostics.controllerInstallAttempt;
      const statusMayBeRunning = new Set([
        "ready",
        "starting",
        "starting-user-program",
        "not-verified",
        "stop-unconfirmed",
        "stop-partial",
      ]).has(status);
      const slot =
        this._runningControllerSlot ??
        (statusMayBeRunning && Number.isInteger(attempt?.slot)
          ? attempt.slot
          : null);
      const active = this._controllerReady || slot !== null;
      if (!active) return { active: false, slot: null, controllerReady: false };
      if (!Number.isInteger(slot)) {
        throw Object.assign(
          new Error(
            "A running SPIKE program was detected, but its slot is unknown; refusing to clear or transfer a slot"
          ),
          { code: "ERR_CONTROLLER_ACTIVE_SLOT_UNKNOWN" }
        );
      }
      return {
        active: true,
        slot,
        controllerReady:
          this._controllerReady ||
          (status === "ready" && attempt?.outcome === "ready"),
      };
    }

    installController(
      slot,
      { beforeInstall = null, afterUpload = null, onReady = null } = {}
    ) {
      const installGeneration = this._controllerInstallGeneration;
      const installLink = this._link;
      const runInstall = async () => {
        this._assertControllerInstallGeneration(installGeneration);
        // A queued install must wait until PROJECT_STOP_ALL is classified.
        // Otherwise its queue microtask could run before the deferred stop
        // and clear a slot while an actual emergency stop is being handled.
        if (this._pendingProjectStop && this._projectStopPromise) {
          await this._projectStopPromise;
        }
        this._assertControllerInstallGeneration(installGeneration);
        if (this._controllerStopPromise) await this._controllerStopPromise;
        this._assertControllerInstallGeneration(installGeneration);
        if ((beforeInstall || onReady) && this._link !== installLink) {
          throw Object.assign(
            new Error("SPIKE hub changed before controller installation"),
            { code: "ERR_CONTROLLER_INSTALL_CONNECTION_CHANGED" }
          );
        }
        if (beforeInstall) {
          await beforeInstall({
            hub: this,
            link: installLink,
            installGeneration,
          });
        }
        this._assertControllerInstallGeneration(installGeneration);
        if ((beforeInstall || onReady) && this._link !== installLink) {
          throw Object.assign(
            new Error("SPIKE hub changed before controller installation"),
            { code: "ERR_CONTROLLER_INSTALL_CONNECTION_CHANGED" }
          );
        }
        const result = await this._installControllerNow(
          slot,
          installGeneration,
          {
            afterUpload,
          }
        );
        this._assertControllerInstallGeneration(installGeneration);
        if (onReady) {
          return onReady(result, {
            hub: this,
            link: installLink,
            installGeneration,
          });
        }
        return result;
      };
      const queued = this._controllerInstallQueue.then(runInstall, runInstall);
      this._controllerInstallQueue = queued.catch(() => {});
      return queued;
    }

    async _installControllerNow(
      slot,
      installGeneration,
      { afterUpload = null } = {}
    ) {
      if (!this.isConnected()) throw this._notConnectedError();
      if (!Number.isInteger(slot) || slot < 0 || slot > 19) {
        throw this._unsupportedError(
          "program slot must be an integer from 0 to 19"
        );
      }
      if (this._link?.kind !== "gatt") {
        throw this._unsupportedError(
          "controller installation requires BLE GATT"
        );
      }

      const previousProgram = this._getActiveProgramForControllerInstall();
      if (previousProgram.active) {
        this._recordDiagnosticEvent("controller-reinstall-stop-requested", {
          previousSlot: previousProgram.slot,
          nextSlot: slot,
          controllerStopRequired: previousProgram.controllerReady,
        });
        await this.stopAll({
          cancelQueuedInstalls: false,
          skipControllerStop: !previousProgram.controllerReady,
        });
        this._assertControllerInstallGeneration(installGeneration);
        this._recordDiagnosticEvent("controller-reinstall-stop-confirmed", {
          previousSlot: previousProgram.slot,
          nextSlot: slot,
          stopAttempt: this._diagnostics.lastStopAttempt,
        });
      }

      this._assertControllerInstallGeneration(installGeneration);
      this._controllerCommandGeneration++;
      const generation = this._controllerCommandGeneration;
      this._controllerStopping = false;
      this._controllerCommandQueue = Promise.resolve();
      this._runningControllerSlot = null;
      this._diagnostics.controllerStatus = "installing";
      this._controllerReady = false;
      const attempt = {
        slot,
        sessionId: this._connectionSession,
        startedAt: Date.now(),
        updatedAt: Date.now(),
        stage: "waiting-info-response",
        outcome: "in-progress",
        lastSuccessfulStage: null,
        stageHistory: [],
        transferredBytes: 0,
        startNotificationTimeoutMs:
          SPIKE3.CONTROLLER_START_NOTIFICATION_TIMEOUT_MS,
        unattributedStopNotifications: [],
        programFlowPhase: null,
        consoleOutput: "",
      };
      this._diagnostics.controllerInstallAttempt = attempt;
      this._recordControllerInstallStage("waiting-info-response");
      try {
        this._assertControllerInstallGeneration(installGeneration);
        this._assertControllerGeneration(generation);
        await this._waitForInfoResponse();
        this._assertControllerInstallGeneration(installGeneration);
        this._assertControllerGeneration(generation);
        this._recordControllerInstallStage("info-response-received", true);
        const program = new TextEncoder().encode(SPIKE3_CONTROLLER_SOURCE);
        this._assertControllerGeneration(generation);
        const clear = await this._requestHubResponse(
          this._buildClearSlotRequest(slot),
          SPIKE3.CLEAR_SLOT_RESPONSE
        );
        this._assertControllerInstallGeneration(installGeneration);
        this._assertControllerGeneration(generation);
        // The official example permits a non-acknowledged clear because the
        // slot may already be empty. The user has confirmed this exact slot.
        void clear;
        this._recordControllerInstallStage(
          "slot-clear-response-received",
          true,
          {
            acknowledged: clear.ok,
          }
        );
        const upload = this._buildStartFileUploadRequest(
          "program.py",
          slot,
          this._crc32(program)
        );
        const startUpload = await this._requestHubResponse(
          upload,
          SPIKE3.START_FILE_UPLOAD_RESPONSE
        );
        this._assertControllerGeneration(generation);
        if (!startUpload.ok)
          throw new Error("Hub rejected StartFileUploadRequest");
        this._recordControllerInstallStage("file-upload-accepted", true);

        let runningCrc = 0;
        for (
          let offset = 0;
          offset < program.length;
          offset += this._maxChunkSize
        ) {
          this._assertControllerGeneration(generation);
          const chunk = program.slice(offset, offset + this._maxChunkSize);
          runningCrc = this._crc32(chunk, runningCrc);
          const request = this._buildTransferChunkRequest(runningCrc, chunk);
          const response = await this._requestHubResponse(
            request,
            SPIKE3.TRANSFER_CHUNK_RESPONSE
          );
          this._assertControllerInstallGeneration(installGeneration);
          this._assertControllerGeneration(generation);
          if (!response.ok) {
            throw new Error(`Hub rejected program chunk at byte ${offset}`);
          }
          attempt.transferredBytes += chunk.length;
          this._recordControllerInstallStage(
            "transfer-chunk-acknowledged",
            true,
            {
              offset,
              chunkLength: chunk.length,
              transferredBytes: attempt.transferredBytes,
              totalBytes: program.length,
            }
          );
        }
        this._recordControllerInstallStage("program-upload-complete", true, {
          totalBytes: program.length,
        });

        if (afterUpload) {
          await afterUpload({
            hub: this,
            slot,
            link: this._link,
            installGeneration,
          });
          this._assertControllerInstallGeneration(installGeneration);
          this._assertControllerGeneration(generation);
        }

        this._assertControllerGeneration(generation);
        this._runningControllerSlot = slot;
        attempt.programFlowPhase = "start-request-pending";
        const started = await this._requestHubResponse(
          this._buildProgramFlowRequest(false, slot),
          SPIKE3.PROGRAM_FLOW_RESPONSE
        );
        if (!started.ok) throw new Error("Hub rejected ProgramFlowRequest");
        attempt.programFlowPhase = "awaiting-start-notification";
        this._diagnostics.controllerStatus = "starting";
        if (attempt.lastSuccessfulStage !== "program-flow-response-accepted") {
          this._recordControllerInstallStage(
            "program-flow-response-accepted",
            true
          );
        }
        if (!this.isConnected()) {
          const origin = this._diagnostics.lastDisconnect?.origin || "unknown";
          throw Object.assign(
            new Error(
              t(
                "hubDisconnectedBeforeControllerStart",
                t(`diag.disconnectOrigin.${origin}`)
              )
            ),
            {
              code: "ERR_HUB_DISCONNECTED_BEFORE_CONTROLLER_START",
              disconnectOrigin: origin,
            }
          );
        }
        this._assertControllerInstallGeneration(installGeneration);
        this._assertControllerGeneration(generation);
        await this._waitForControllerStart(
          attempt,
          SPIKE3.CONTROLLER_START_NOTIFICATION_TIMEOUT_MS
        );
        this._assertControllerInstallGeneration(installGeneration);
        this._assertControllerGeneration(generation);
        if (
          attempt.outcome === "startup-error" ||
          attempt.programFlowStoppedAt
        ) {
          throw Object.assign(new Error(t("controllerStoppedBeforeReady")), {
            code: "ERR_CONTROLLER_STOPPED_BEFORE_READY",
          });
        }
        if (!this.isConnected()) {
          const origin = this._diagnostics.lastDisconnect?.origin || "unknown";
          throw Object.assign(
            new Error(
              t(
                "hubDisconnectedAfterProgramStart",
                t(`diag.disconnectOrigin.${origin}`)
              )
            ),
            {
              code: "ERR_HUB_DISCONNECTED_AFTER_PROGRAM_START",
              disconnectOrigin: origin,
            }
          );
        }
        const handshake = await this._handshakeStartedController(attempt);
        this._assertControllerInstallGeneration(installGeneration);
        this._assertControllerGeneration(generation);
        return handshake;
      } catch (error) {
        this._controllerReady = false;
        if (attempt.outcome === "in-progress") {
          const bootEvidenceUnverified = error?.code?.startsWith(
            "ERR_CONTROLLER_BOOT_EVIDENCE"
          );
          attempt.outcome = bootEvidenceUnverified ? "not-verified" : "failed";
          if (bootEvidenceUnverified) {
            attempt.stage = "controller-boot-evidence-missing";
          }
          attempt.finishedAt = Date.now();
          attempt.error = {
            name: error?.name || "Error",
            message: error?.message || String(error),
            stack: error?.stack || "",
          };
        }
        if (error?.code === "ERR_CONTROLLER_COMMAND_CANCELLED_BY_STOP") {
          if (this._controllerStopping) {
            this._diagnostics.controllerStatus = "stopping";
          }
        } else if (error?.code?.startsWith("ERR_CONTROLLER_BOOT_EVIDENCE")) {
          this._diagnostics.controllerStatus = "not-verified";
        } else if (
          error?.code === "ERR_CONTROLLER_START_NOTIFICATION_TIMEOUT"
        ) {
          this._diagnostics.controllerStatus = "not-verified";
        } else if (error?.code === "ERR_CONTROLLER_STOPPED_BEFORE_READY") {
          this._diagnostics.controllerStatus = "startup-error";
        } else if (!this.isConnected()) {
          this._diagnostics.controllerStatus = "disconnected";
        } else if (attempt.outcome !== "not-verified") {
          this._diagnostics.controllerStatus = "error";
        }
        this._recordCommunicationError(error);
        throw error;
      }
    }

    _waitForStartupProbeNotification(
      run,
      action,
      timeoutMs,
      afterTimestamp = run.startedAt
    ) {
      const existing = run.notifications.flow.find(
        (item) => item.action === action && item.timestamp >= afterTimestamp
      );
      if (existing) return Promise.resolve(existing);
      return new Promise((resolve) => {
        const key = `${action}:${afterTimestamp}:${Math.random()}`;
        const waiter = {
          action,
          afterTimestamp,
          timeout: setTimeout(() => {
            delete run.flowWaiters[key];
            resolve(null);
          }, timeoutMs),
          resolve: (notification) => {
            clearTimeout(waiter.timeout);
            delete run.flowWaiters[key];
            resolve(notification);
          },
        };
        run.flowWaiters[key] = waiter;
      });
    }

    _finishStartupProbeRun(run, outcome, reason) {
      run.outcome = outcome;
      run.reason = reason;
      run.finalStage = run.stage;
      run.finishedAt = Date.now();
      run.transferResponses.infoRequest = JSON.parse(
        JSON.stringify(this._diagnostics.infoRequest)
      );
      run.transferResponses.notificationRequest = JSON.parse(
        JSON.stringify(this._diagnostics.notificationRequest)
      );
      run.runtimeMs = run.finishedAt - run.startedAt;
      const stageMarkers = run.pythonExecution.stageMarkers;
      const allPythonStagesObserved =
        stageMarkers.length > 0 &&
        run.pythonExecution.stageOrderValid &&
        stageMarkers.every((stage) => stage.receivedAt !== null);
      run.pythonExecution.status =
        stageMarkers.length === 0
          ? "not-instrumented"
          : !run.pythonExecution.stageOrderValid
            ? "out-of-order"
            : allPythonStagesObserved
              ? "completed"
              : run.executionStartedAt !== null
                ? "started"
                : stageMarkers.some((stage) => stage.receivedAt !== null)
                  ? "partial"
                  : "not-observed";
      run.pythonExecution.allStagesObserved = allPythonStagesObserved;
      const observedStageCount = stageMarkers.filter(
        (stage) => stage.receivedAt !== null
      ).length;
      run.consoleObservation = {
        status:
          observedStageCount > 0
            ? "probe-markers-observed"
            : run.consoleOutput.length > 0
              ? "notifications-without-probe-markers"
              : "no-console-notifications",
        notificationCount: run.consoleOutput.length,
        probeMarkerCount: observedStageCount,
        interpretation:
          observedStageCount > 0
            ? "At least one per-run Python marker arrived over ConsoleNotification."
            : run.consoleOutput.length > 0
              ? "ConsoleNotification arrived, but no marker for this probe was found. This does not show whether the Python markers were emitted."
              : "No ConsoleNotification was observed. Python execution and console delivery cannot be distinguished from this alone.",
      };
      run.executionDurationMs =
        run.executionStartedAt !== null && run.executionFinishedAt !== null
          ? run.executionFinishedAt - run.executionStartedAt
          : null;
      run.flowNotificationOrder =
        !run.notifications.start || !run.notifications.stop
          ? "incomplete"
          : run.notifications.stop.timestamp >=
              run.notifications.start.timestamp
            ? "start-then-stop"
            : "stop-before-start";
      run.programFlowDurationMs =
        run.flowNotificationOrder === "start-then-stop"
          ? run.notifications.stop.timestamp - run.notifications.start.timestamp
          : null;
      run.runtimeMsMeaning =
        "Total diagnostic duration from request start through final result; includes info wait, slot clear, transfer, and observation.";
      run.stage = "finished";
      this._recordDiagnosticEvent("startup-probe-finished", {
        probeId: run.probeId,
        slot: run.slot,
        outcome,
        reason,
        runtimeMs: run.runtimeMs,
      });
      if (this._activeStartupProbe === run) this._activeStartupProbe = null;
      return JSON.parse(JSON.stringify(run));
    }

    async runStartupProbe(
      probeId,
      slot,
      { observationMs = 3000, startTimeoutMs = 7000, stopTimeoutMs = 3000 } = {}
    ) {
      const probe = SPIKE_STARTUP_PROBES[String(probeId)];
      if (!probe || !Number.isInteger(slot) || slot < 0 || slot > 19) {
        throw this._unsupportedError("unknown startup probe or invalid slot");
      }
      if (!this.isConnected()) throw this._notConnectedError();
      if (this._link?.kind !== "gatt") {
        throw this._unsupportedError("startup probes require BLE GATT");
      }
      if (
        this._activeStartupProbe ||
        this._diagnostics.controllerInstallAttempt?.outcome === "in-progress"
      ) {
        throw this._unsupportedError(
          "another SPIKE program operation is active"
        );
      }

      const boundedDuration = (value, fallback, max) => {
        const number = Number(value);
        return Number.isFinite(number)
          ? Math.max(0, Math.min(max, Math.trunc(number)))
          : fallback;
      };
      observationMs = boundedDuration(observationMs, 3000, 30000);
      startTimeoutMs = boundedDuration(startTimeoutMs, 7000, 30000);
      stopTimeoutMs = boundedDuration(stopTimeoutMs, 3000, 30000);

      const startedAt = Date.now();
      const runId = String(startedAt);
      const source = probe.source.replaceAll("__RUN_ID__", runId);
      const program = new TextEncoder().encode(source);
      const stageMarkers = (probe.pythonStages || []).map((stage) => ({
        id: stage.id,
        marker: stage.marker.replaceAll("__RUN_ID__", runId),
        receivedAt: null,
        characterOffset: null,
      }));
      const run = {
        probeId: String(probeId),
        runId,
        label: t(probe.labelKey),
        slot,
        fileName: probe.fileName,
        source: {
          text: source,
          encoding: "UTF-8",
          byteLength: program.length,
          lineEndings: source.includes("\r\n") ? "CRLF" : "LF",
          hasTrailingNewline: source.endsWith("\n"),
          crc32: `0x${this._crc32(program).toString(16).padStart(8, "0")}`,
        },
        sourceBytes: program.length,
        outcome: "running",
        reason: "",
        stage: "waiting-info-response",
        finalStage: null,
        startedAt,
        finishedAt: null,
        runtimeMs: null,
        runtimeMsMeaning:
          "Total diagnostic duration from request start through final result; includes info wait, slot clear, transfer, and observation.",
        executionStartedAt: null,
        executionFinishedAt: null,
        executionDurationMs: null,
        programFlowStartedAt: null,
        programFlowDurationMs: null,
        terminationStatus: "not-started",
        pythonExecution: {
          status: stageMarkers.length ? "not-observed" : "not-instrumented",
          stageOrderValid: true,
          stageMarkers,
          allStagesObserved: false,
          markerAbsenceMeaning:
            "No marker is not proof that Python did not run; ConsoleNotification delivery may be absent or incomplete.",
        },
        flowCorrelation: {
          notificationType: "ProgramFlowNotification (0x20)",
          notificationContainsSlot: false,
          basis:
            "time-window after ProgramFlowRequest; slot attribution is not guaranteed by the protocol",
          previousNotification: this._diagnostics.lastProgramFlowNotification,
        },
        transferredBytes: 0,
        transferResponses: {
          infoRequest: JSON.parse(
            JSON.stringify(this._diagnostics.infoRequest)
          ),
          infoResponse: null,
          notificationRequest: JSON.parse(
            JSON.stringify(this._diagnostics.notificationRequest)
          ),
          clearSlot: null,
          startFileUpload: null,
          transferChunks: [],
          programFlowStart: null,
          programFlowStop: null,
        },
        notifications: {
          flow: [],
          start: null,
          stop: null,
        },
        consoleOutput: [],
        consoleObservation: {
          status: "not-observed",
          notificationCount: 0,
          probeMarkerCount: 0,
          interpretation:
            "No ConsoleNotification evidence has been collected yet.",
        },
        flowWaiters: {},
        disconnect: null,
        error: null,
      };
      this._activeStartupProbe = run;
      this._diagnostics.startupProbeRuns.push(run);
      if (this._diagnostics.startupProbeRuns.length > 3) {
        this._diagnostics.startupProbeRuns.splice(
          0,
          this._diagnostics.startupProbeRuns.length - 3
        );
      }
      this._recordDiagnosticEvent("startup-probe-started", {
        probeId: run.probeId,
        runId: run.runId,
        slot,
        fileName: probe.fileName,
        sourceBytes: run.sourceBytes,
        sourceCrc32: run.source.crc32,
      });

      const request = async (key, message, responseType, record) => {
        const requestAt = Date.now();
        Object.assign(record, {
          step: key,
          requestAt,
          messageType: message[0],
          protocolMessageHex: this._protocolMessageHex(message),
          requestFrameHex: null,
          requestPacketLengths: [],
          writeAttemptedAt: null,
          writeCompletedAt: null,
          responseFrameHex: null,
          status: "pending",
        });
        try {
          const response = await this._requestHubResponse(
            message,
            responseType,
            5000,
            record
          );
          Object.assign(record, {
            responseAt: record.responseAt || Date.now(),
            ok: response.ok,
            responseStatus: response.status,
            responseMessageHex: response.protocolMessageHex,
            responseFrameHex: response.wireFrameHex,
            status: response.ok ? "acknowledged" : "rejected",
          });
          return response;
        } catch (error) {
          Object.assign(record, {
            errorAt: Date.now(),
            status: "error",
            error: {
              name: error?.name || "Error",
              message: error?.message || String(error),
              stack: error?.stack || "",
            },
          });
          throw error;
        }
      };

      const allPythonStagesObserved = () =>
        run.pythonExecution.stageMarkers.length > 0 &&
        run.pythonExecution.stageOrderValid &&
        run.pythonExecution.stageMarkers.every(
          (stage) => stage.receivedAt !== null
        );

      try {
        await this._waitForInfoResponse();
        run.transferResponses.infoResponse = {
          receivedAt: this._diagnostics.infoResponseReceivedAt,
          firmwareVersion: this._firmware,
          rpcVersion: this._rpcVersion,
          protocolMessageHex: this._diagnostics.infoResponseMessageHex,
          wireFrameHex: this._diagnostics.infoResponseFrameHex,
        };

        run.stage = "clearing-slot";
        const clearRecord = {};
        run.transferResponses.clearSlot = clearRecord;
        // A non-zero clear response is recorded (an empty slot may report it)
        // and the confirmed target proceeds through the official upload flow.
        await request(
          "clearSlot",
          this._buildClearSlotRequest(slot),
          SPIKE3.CLEAR_SLOT_RESPONSE,
          clearRecord
        );

        run.stage = "starting-file-upload";
        const uploadRecord = {};
        run.transferResponses.startFileUpload = uploadRecord;
        const upload = await request(
          "startFileUpload",
          this._buildStartFileUploadRequest(
            probe.fileName,
            slot,
            this._crc32(program)
          ),
          SPIKE3.START_FILE_UPLOAD_RESPONSE,
          uploadRecord
        );
        if (!upload.ok) throw new Error("Hub rejected StartFileUploadRequest");

        let runningCrc = 0;
        for (let offset = 0, index = 0; offset < program.length; index++) {
          const chunk = program.slice(offset, offset + this._maxChunkSize);
          const record = { index, offset, length: chunk.length };
          run.transferResponses.transferChunks.push(record);
          runningCrc = this._crc32(chunk, runningCrc);
          const response = await request(
            `transferChunk:${index}`,
            this._buildTransferChunkRequest(runningCrc, chunk),
            SPIKE3.TRANSFER_CHUNK_RESPONSE,
            record
          );
          if (!response.ok) {
            throw new Error(`Hub rejected program chunk at byte ${offset}`);
          }
          run.transferredBytes += chunk.length;
          offset += chunk.length;
        }

        run.stage = "requesting-program-start";
        const startRecord = {};
        run.transferResponses.programFlowStart = startRecord;
        const startResponse = await request(
          "programFlowStart",
          this._buildProgramFlowRequest(false, slot),
          SPIKE3.PROGRAM_FLOW_RESPONSE,
          startRecord
        );
        if (!startResponse.ok)
          throw new Error("Hub rejected ProgramFlowRequest");
        run.terminationStatus = "start-request-accepted";

        run.stage = "waiting-for-start-notification";
        const start = await this._waitForStartupProbeNotification(
          run,
          "start",
          startTimeoutMs,
          startRecord.requestAt
        );
        if (start) run.programFlowStartedAt = start.timestamp;
        if (run.prematureStopNotification) {
          run.terminationStatus = start
            ? "stop-before-diagnostic-stop-request"
            : "stop-without-start-notification";
          const allStagesObserved = allPythonStagesObserved();
          const orderedFlowNotifications =
            run.notifications.start &&
            run.notifications.stop &&
            run.notifications.stop.timestamp >=
              run.notifications.start.timestamp;
          if (start && allStagesObserved && orderedFlowNotifications) {
            return this._finishStartupProbeRun(
              run,
              "success",
              "The start notification, all Python stage markers, and the natural stop notification were observed."
            );
          }
          return this._finishStartupProbeRun(
            run,
            "indeterminate",
            start
              ? "A stop notification arrived before the expected Python completion marker. The notification has no slot field, and missing console markers do not prove Python did not run."
              : "A stop notification arrived after the start request, but no start notification was received and the stop notification has no slot field; the program and slot could not be attributed."
          );
        }
        if (!start) {
          run.stage = "start-notification-missing";
          run.terminationStatus = "start-notification-missing";
          if (this.isConnected()) {
            const stopRecord = {};
            run.transferResponses.programFlowStop = stopRecord;
            run.stopRequestAt = Date.now();
            run.terminationStatus = "cleanup-stop-requested";
            try {
              const stopResponse = await request(
                "programFlowStop",
                this._buildProgramFlowRequest(true, slot),
                SPIKE3.PROGRAM_FLOW_RESPONSE,
                stopRecord
              );
              if (stopResponse.ok) {
                const cleanupStop = await this._waitForStartupProbeNotification(
                  run,
                  "stop",
                  stopTimeoutMs,
                  run.stopRequestAt
                );
                run.terminationStatus = cleanupStop
                  ? "cleanup-stop-notification-received"
                  : "cleanup-stop-notification-missing";
              } else {
                run.terminationStatus = "cleanup-stop-request-rejected";
              }
            } catch (cleanupError) {
              run.terminationStatus = "cleanup-stop-request-error";
              run.cleanupError = {
                name: cleanupError?.name || "Error",
                message: cleanupError?.message || String(cleanupError),
              };
            }
          } else {
            run.terminationStatus = "cleanup-skipped-disconnected";
          }
          return this._finishStartupProbeRun(
            run,
            "indeterminate",
            run.pythonExecution.stageMarkers.some(
              (stage) => stage.receivedAt !== null
            )
              ? "Python stage markers were received, but the start notification was missing; protocol lifecycle could not be verified."
              : "The hub accepted the start request but no start notification arrived; no Python execution stage was observed. Marker absence does not prove that Python did not run."
          );
        }

        run.stage = "observing-running-program";
        run.programFlowStartedAt = start.timestamp;
        const spontaneousStop = await this._waitForStartupProbeNotification(
          run,
          "stop",
          observationMs,
          start.timestamp
        );
        if (spontaneousStop) {
          run.terminationStatus = "stop-before-diagnostic-stop-request";
          const allStagesObserved = allPythonStagesObserved();
          const orderedFlowNotifications =
            run.notifications.start &&
            run.notifications.stop &&
            run.notifications.stop.timestamp >=
              run.notifications.start.timestamp;
          if (allStagesObserved && orderedFlowNotifications) {
            return this._finishStartupProbeRun(
              run,
              "success",
              "The start notification, all Python stage markers, and the natural stop notification were observed."
            );
          }
          return this._finishStartupProbeRun(
            run,
            "indeterminate",
            "A stop notification arrived before all expected Python stage markers. Its slot cannot be determined from ProgramFlowNotification alone."
          );
        }

        run.stage = "requesting-diagnostic-stop";
        const stopRecord = {};
        run.transferResponses.programFlowStop = stopRecord;
        run.stopRequestAt = Date.now();
        const stopResponse = await request(
          "programFlowStop",
          this._buildProgramFlowRequest(true, slot),
          SPIKE3.PROGRAM_FLOW_RESPONSE,
          stopRecord
        );
        if (!stopResponse.ok) {
          run.terminationStatus = "diagnostic-stop-request-rejected";
          return this._finishStartupProbeRun(
            run,
            "indeterminate",
            "The probe stayed active for the observation window, but the hub rejected the stop request."
          );
        }
        run.stage = "waiting-for-stop-notification";
        const stop = await this._waitForStartupProbeNotification(
          run,
          "stop",
          stopTimeoutMs,
          run.stopRequestAt
        );
        if (!stop) {
          run.terminationStatus = "diagnostic-stop-notification-missing";
          return this._finishStartupProbeRun(
            run,
            "indeterminate",
            "The hub acknowledged the stop request but no stop notification arrived."
          );
        }
        run.terminationStatus = "stopped-after-diagnostic-request";
        if (
          run.pythonExecution.stageMarkers.length > 0 &&
          !allPythonStagesObserved()
        ) {
          return this._finishStartupProbeRun(
            run,
            "indeterminate",
            "The hub acknowledged the diagnostic stop, but not all expected Python stage markers arrived; execution completion is unverified."
          );
        }
        return this._finishStartupProbeRun(
          run,
          "success",
          "Start notification, continued execution through the observation window, stop response, and stop notification were all observed."
        );
      } catch (error) {
        run.error = {
          name: error?.name || "Error",
          message: error?.message || String(error),
          stack: error?.stack || "",
        };
        const startRequest = run.transferResponses.programFlowStart;
        const executionWasRejected = startRequest?.ok === false;
        const executionWasRequested = Boolean(startRequest?.requestAt);
        const outcome =
          executionWasRejected || !executionWasRequested
            ? "failure"
            : "indeterminate";
        run.terminationStatus = executionWasRejected
          ? "start-request-rejected"
          : executionWasRequested
            ? "communication-error-after-start-request"
            : "not-started";
        return this._finishStartupProbeRun(
          run,
          outcome,
          executionWasRequested
            ? "Communication failed after the program start request; the program's state is unknown."
            : "The probe could not be transferred and started."
        );
      }
    }

    /** Arbitrary Python source has no execution semantics in TunnelMessage. */
    sendPythonCommandRaw(text) {
      void text;
      return Promise.reject(
        this._unsupportedError(t("pythonExecutionUnsupported"))
      );
    }

    sendPythonCommand(pythonCode) {
      void pythonCode;
      return Promise.reject(
        this._unsupportedError(t("pythonExecutionUnsupported"))
      );
    }

    sendRaw(text) {
      return this.sendPythonCommand(String(text).replace(/\r?\n$/, ""));
    }

    sendReplCommand(pythonCode) {
      this._replHistory.push(pythonCode);
      if (this._replHistory.length > 50) this._replHistory.shift();
      return this.sendPythonCommand(pythonCode);
    }

    _send(
      message,
      useLimiter = false,
      diagnosticRecord = null,
      beforeSend = null,
      diagnosticMetadata = null
    ) {
      if (!this.isConnected()) return Promise.reject(this._notConnectedError());
      if (beforeSend && this._pendingProjectStop && this._projectStopPromise) {
        const deferredStop = this._projectStopPromise;
        const sendLink = this._link;
        return deferredStop.then(() => {
          if (this._link !== sendLink || !beforeSend()) {
            throw this._controllerCommandCancelledError();
          }
          return this._send(
            message,
            useLimiter,
            diagnosticRecord,
            beforeSend,
            diagnosticMetadata
          );
        });
      }
      if (beforeSend && !beforeSend()) {
        return Promise.reject(this._controllerCommandCancelledError());
      }
      if (useLimiter) {
        return whenSlot(
          this._rateLimiter,
          () => this.isConnected(),
          () =>
            this._send(
              message,
              false,
              diagnosticRecord,
              beforeSend,
              diagnosticMetadata
            )
        );
      }
      const packed = COBS.pack(message);
      if (diagnosticRecord) {
        const packetSize =
          this._link instanceof WebBLELink
            ? this._link._maxPacketSize
            : this._maxPacketSize;
        diagnosticRecord.requestFrameHex = this._protocolMessageHex(packed);
        diagnosticRecord.requestPacketLengths = [];
        for (let offset = 0; offset < packed.length; offset += packetSize) {
          diagnosticRecord.requestPacketLengths.push(
            Math.min(packetSize, packed.length - offset)
          );
        }
      }
      const messageNames = {
        [SPIKE3.INFO_REQUEST]: "InfoRequest",
        [SPIKE3.CLEAR_SLOT_REQUEST]: "ClearSlotRequest",
        [SPIKE3.START_FILE_UPLOAD_REQUEST]: "StartFileUploadRequest",
        [SPIKE3.TRANSFER_CHUNK_REQUEST]: "TransferChunkRequest",
        [SPIKE3.PROGRAM_FLOW_REQUEST]: "ProgramFlowRequest",
        [SPIKE3.DEVICE_NOTIFICATION_REQUEST]: "DeviceNotificationRequest",
        [SPIKE3.TUNNEL]: "TunnelMessage",
      };
      const attemptedAt = Date.now();
      if (diagnosticRecord) diagnosticRecord.writeAttemptedAt = attemptedAt;
      if (
        message[0] === SPIKE3.PROGRAM_FLOW_REQUEST &&
        (message[1] === 0 || message[1] === 1)
      ) {
        this._invalidateControllerBootEvidence(
          `program-flow-${message[1] === 0 ? "start" : "stop"}-requested`,
          attemptedAt
        );
        this._controllerReady = false;
        this._controllerVersion = null;
      }
      const messageContext = {
        attemptedAt,
        messageType: message[0],
        messageName: messageNames[message[0]] || `0x${message[0].toString(16)}`,
        payloadLength: message.length,
        frameLength: packed.length,
        status: "pending",
        ...(diagnosticMetadata?.controllerCommand
          ? { controllerCommand: diagnosticMetadata.controllerCommand }
          : {}),
      };
      this._diagnostics.lastWrite = messageContext;
      const attempt = this._diagnostics.controllerInstallAttempt;
      if (
        message[0] === SPIKE3.PROGRAM_FLOW_REQUEST &&
        attempt?.outcome === "in-progress"
      ) {
        attempt.programFlowRequestSentAt = attemptedAt;
        attempt.programFlowStartedAt = null;
        attempt.programFlowStoppedAt = null;
        attempt.programFlowPhase = "start-request-sent";
        this._recordControllerInstallStage("program-flow-request-sent", false);
      }
      const write =
        this._link instanceof WebBLELink
          ? this._link.write(
              SPIKE3.SERVICE,
              SPIKE3.RX_CHAR,
              Base64Util.uint8ArrayToBase64(packed),
              "base64",
              messageContext
            )
          : this._link.write(
              SPIKE3.SERVICE,
              SPIKE3.RX_CHAR,
              Base64Util.uint8ArrayToBase64(packed),
              "base64"
            );
      return Promise.resolve(write).then(() => {
        if (diagnosticRecord) {
          diagnosticRecord.writeCompletedAt = Date.now();
        }
        if (this._diagnostics.lastWrite === messageContext) {
          this._diagnostics.lastWrite = {
            ...messageContext,
            status: "write-completed",
            completedAt: Date.now(),
          };
        }
      });
    }

    // --------------------------------------------------------------- receive

    _onConnect() {
      const sessionId = ++this._connectionSession;
      const link = this._link;
      this._invalidateControllerBootEvidence("new-connection-session");
      this._lastProgramFlowEvent = null;
      this._runningControllerSlot = null;
      this._runningControllerSession = null;
      this._pendingProgramFlowStart = null;
      this._clearNotificationResponseTimeout();
      this._clearNotificationRecoveryTimer();
      if (this._pendingNotificationRequest) {
        const stalePending = this._pendingNotificationRequest;
        stalePending.request.status = "disconnected";
        this._settleNotificationRequest(
          new Error("notification request belongs to a previous connection"),
          null,
          stalePending
        );
      }
      if (this._streamingFallback !== null)
        clearTimeout(this._streamingFallback);
      this._streamingFallback = null;
      this._notificationRecoveryAttempts = 0;
      this._lastTimedOutNotificationRequest = null;
      this._frame = [];
      this._firmware = null;
      this._rpcVersion = null;
      this._resetCommunicationDiagnostics({ preserveHistory: true });
      this._diagnostics.notificationTelemetry.sessionId = sessionId;
      this._streamingRequested = false;
      return Promise.resolve()
        .then(() =>
          link.startNotifications(SPIKE3.SERVICE, SPIKE3.TX_CHAR, (message) => {
            if (this._isCurrentConnectionSession(sessionId, link)) {
              this._onMessage(message, sessionId, link);
            }
          })
        )
        .then(() => {
          if (!this._isCurrentConnectionSession(sessionId, link)) return;
          // Ask what we are talking to. Device streaming is requested the moment
          // it answers (see _handleInfoResponse) rather than after a fixed wait:
          // the InfoResponse is also what carries the packet size, so asking
          // before it arrives means sending at the wrong MTU. Both BLE extensions
          // used a 500 ms timer instead, which was slower when the hub was quick
          // and still too early when it was not.
          const infoRequest = this._diagnostics.infoRequest;
          const infoMessage = Uint8Array.from([SPIKE3.INFO_REQUEST]);
          infoRequest.requestedAt = Date.now();
          infoRequest.requestMessageHex = this._protocolMessageHex(infoMessage);
          infoRequest.status = "pending";
          this._send(infoMessage, false, infoRequest)
            .then(() => {
              infoRequest.status = "write-completed";
              infoRequest.writeCompletedAt = Date.now();
            })
            .catch((error) => {
              infoRequest.status = "write-failed";
              infoRequest.error = {
                name: error?.name || "Error",
                message: error?.message || String(error),
                stack: error?.stack || "",
              };
              this._recordTransportError(error);
            });
          // A hub that never answers still gets asked, so a missing InfoResponse
          // costs the packet size rather than every sensor reading.
          this._streamingFallback = setTimeout(() => {
            if (this._isCurrentConnectionSession(sessionId, link)) {
              this._requestStreamingOnce();
            }
          }, 1000);
        })
        .catch((error) => {
          if (this._isCurrentConnectionSession(sessionId, link)) {
            this._recordTransportError(error);
          }
        });
    }

    _requestStreamingOnce() {
      if (this._streamingRequested) return;
      this._streamingRequested = true;
      const sessionId = this._connectionSession;
      const link = this._link;
      if (this._streamingFallback) {
        clearTimeout(this._streamingFallback);
        this._streamingFallback = null;
      }
      this.setDeviceNotifications(
        true,
        SPIKE3_DEVICE_NOTIFICATION_INTERVAL_MS,
        { source: "connection" }
      ).catch(
        (error) => {
          if (!this._isCurrentConnectionSession(sessionId, link)) return;
          if (
            error?.code !== "ERR_NOTIFICATION_REQUEST_SUPERSEDED" &&
            error?.code !== "ERR_DEVICE_NOTIFICATION_RESPONSE_TIMEOUT"
          ) {
            this._recordTransportError(error);
          }
        }
      );
    }

    /**
     * Streaming is the hub pushing a device record every interval. Turning it
     * off leaves the sensor getters holding their last value, which is what
     * the legacy "streaming mode" blocks controlled.
     */
    setDeviceNotifications(
      enabled,
      intervalMs = SPIKE3_DEVICE_NOTIFICATION_INTERVAL_MS,
      options = {}
    ) {
      const requestedStreaming = Boolean(enabled);
      const interval = requestedStreaming ? intervalMs : 0;
      const message = new Uint8Array(3);
      message[0] = SPIKE3.DEVICE_NOTIFICATION_REQUEST;
      message[1] = interval & 0xff;
      message[2] = (interval >> 8) & 0xff;
      const messageHex = this._protocolMessageHex(message);
      const sessionId = this._connectionSession;
      if (this._pendingNotificationRequest) {
        const pending = this._pendingNotificationRequest;
        if (
          pending.sessionId === sessionId &&
          pending.messageHex === messageHex
        ) {
          return pending.promise;
        }
        const error = new Error(
          "a different device notification request is already awaiting a response"
        );
        error.code = "ERR_NOTIFICATION_REQUEST_IN_FLIGHT";
        return Promise.reject(error);
      }
      if (
        this._notificationRecoveryTimer !== null &&
        !options.recoveryAttempt
      ) {
        this._clearNotificationRecoveryTimer();
        this._diagnostics.notificationRecovery.status =
          "cancelled-by-new-subscription-request";
      }
      const request = this._diagnostics.notificationRequest;
      this._clearNotificationResponseTimeout();
      request.requestId = ++this._notificationRequestSequence;
      request.sessionId = sessionId;
      request.enabled = requestedStreaming;
      request.intervalMs = interval;
      request.source = options.source || "manual";
      request.requestMessageHex = messageHex;
      request.requestFrameHex = null;
      request.requestPacketLengths = [];
      request.writeAttemptedAt = null;
      request.writeCompletedAt = null;
      request.responseFrameHex = null;
      request.responseMessageHex = null;
      request.status = this.isConnected() ? "pending" : "not-connected";
      request.requestedAt = Date.now();
      request.responseAt = null;
      request.responseCode = null;
      request.responseMessageHex = null;
      request.responseAttribution = null;
      if (request.status === "not-connected") {
        return Promise.reject(new Error("not connected to SPIKE hub"));
      }
      this._streaming = requestedStreaming;
      let resolveResponse;
      let rejectResponse;
      const responsePromise = new Promise((resolve, reject) => {
        resolveResponse = resolve;
        rejectResponse = reject;
      });
      const pending = {
        request,
        sessionId,
        link: this._link,
        messageHex,
        telemetryCountAtRequest:
          this._diagnostics.notificationTelemetry.validNotificationCount,
        recoveryAttempt: options.recoveryAttempt || 0,
        priorRequestId: options.priorRequestId || null,
        lateResponseObserved: false,
        resolve: resolveResponse,
        reject: rejectResponse,
        promise: null,
      };
      this._pendingNotificationRequest = pending;
      if (request.status === "pending") {
        this._notificationResponseTimeout = setTimeout(() => {
          if (this._pendingNotificationRequest !== pending) return;
          request.status = "timeout";
          const error = new Error("device notification response timed out");
          error.code = "ERR_DEVICE_NOTIFICATION_RESPONSE_TIMEOUT";
          this._recordCommunicationError(error);
          this._recordDiagnosticEvent("device-notification-response-timeout", {
            requestId: request.requestId,
            sessionId,
            validNotificationCount:
              this._diagnostics.notificationTelemetry.validNotificationCount,
          });
          this._settleNotificationRequest(error, null, pending);
          const timedOutRequest = {
            ...pending,
            request: { ...pending.request },
          };
          this._lastTimedOutNotificationRequest = timedOutRequest;
          this._scheduleNotificationRecovery(timedOutRequest);
        }, SPIKE3.NOTIFICATION_RESPONSE_TIMEOUT_MS);
      }
      const writePromise = Promise.resolve().then(() =>
        this._send(message, false, request)
      );
      pending.promise = Promise.all([writePromise, responsePromise])
        .then(([, responseCode]) => {
          if (
            requestedStreaming &&
            request.source === "connection" &&
            this._isCurrentConnectionSession(sessionId, pending.link) &&
            this._diagnostics.notificationTelemetry.validNotificationCount <=
              pending.telemetryCountAtRequest
          ) {
            this._scheduleNotificationRecovery({
              ...pending,
              request: { ...request },
              reason: "acknowledged-without-telemetry",
            });
          }
          return responseCode;
        })
        .catch((error) => {
          if (
            this._isCurrentConnectionSession(sessionId, pending.link) &&
            error?.code !== "ERR_NOTIFICATION_REQUEST_SUPERSEDED" &&
            error?.code !== "ERR_DEVICE_NOTIFICATION_RESPONSE_TIMEOUT" &&
            error?.code !== "ERR_NOTIFICATION_RESPONSE_AMBIGUOUS"
          ) {
            this._recordTransportError(error);
          }
          throw error;
        });
      return pending.promise;
    }

    get streaming() {
      return this._streaming;
    }

    /** Bytes arrive base64-encoded, in MTU-sized pieces, delimited by 0x02. */
    _onMessage(
      message,
      sessionId = this._connectionSession,
      link = this._link
    ) {
      if (!this._isCurrentConnectionSession(sessionId, link)) return;
      let bytes;
      try {
        bytes = Base64Util.base64ToUint8Array(message);
      } catch (error) {
        this._diagnostics.malformedMessageCount++;
        this._recordCommunicationError(error);
        return;
      }
      for (const byte of bytes) {
        if (byte !== SPIKE3.DELIMITER) {
          this._frame.push(byte);
          continue;
        }
        if (this._frame.length) {
          const frame = Uint8Array.from(this._frame.concat([SPIKE3.DELIMITER]));
          this._frame = [];
          // A malformed frame is dropped and the stream resumes at the next
          // delimiter. Decoding it anyway would turn a transport glitch into
          // wrong sensor readings, which is the harder failure to notice.
          let data = null;
          try {
            data = COBS.unpack(frame);
          } catch (e) {
            data = null;
            this._diagnostics.cobsDecodeFailureCount++;
            this._recordCommunicationError(`COBS decode failed: ${e.message}`);
          }
          if (data && data.length) {
            this._handleMessage(data, frame);
          } else if (data) {
            this._diagnostics.malformedMessageCount++;
            this._recordCommunicationError(
              "COBS frame decoded to an empty message"
            );
          }
        }
      }
    }

    _handleMessage(data, wireFrame = null) {
      if (this._handleProtocolResponse(data, wireFrame)) return;
      switch (data[0]) {
        case SPIKE3.INFO_RESPONSE:
          this._handleInfoResponse(data, wireFrame);
          break;
        case SPIKE3.DEVICE_NOTIFICATION:
          this._handleDeviceNotification(data, wireFrame);
          break;
        case SPIKE3.DEVICE_NOTIFICATION_RESPONSE:
          this._handleDeviceNotificationResponse(data, wireFrame);
          break;
        case SPIKE3.PROGRAM_FLOW_NOTIFICATION:
          this._handleProgramFlowNotification(data, wireFrame);
          break;
        case SPIKE3.START_FILE_UPLOAD_RESPONSE:
        case SPIKE3.TRANSFER_CHUNK_RESPONSE:
        case SPIKE3.CLEAR_SLOT_RESPONSE:
        case SPIKE3.PROGRAM_FLOW_RESPONSE:
          this._handleProtocolResponse(data, wireFrame);
          break;
        case SPIKE3.TUNNEL:
          this._handleTunnelMessage(data);
          break;
        case SPIKE3.CONSOLE_NOTIFICATION: {
          const text = new TextDecoder()
            .decode(data.slice(1))
            .replace(/\0+$/, "");
          const timestamp = Date.now();
          const bootMarker = "BWCTRL:boot:tunnel-callback-registered";
          this._controllerConsoleBootBuffer =
            `${this._controllerConsoleBootBuffer}${text}`.slice(-512);
          if (this._controllerConsoleBootBuffer.includes(bootMarker)) {
            const evidence = {
              link: this._link,
              sessionId: this._connectionSession,
              receivedAt: timestamp,
              source: "controller-callback-ready-marker",
            };
            this._controllerBootEvidence = evidence;
            this._recordDiagnosticEvent("controller-boot-evidence-received", {
              sessionId: evidence.sessionId,
              timestamp,
              source: evidence.source,
            });
            this._settleControllerBootMarkerWaiters(evidence);
            this._controllerConsoleBootBuffer = "";
          }
          const installAttempt = this._diagnostics.controllerInstallAttempt;
          if (installAttempt?.outcome === "in-progress") {
            installAttempt.consoleOutput =
              `${installAttempt.consoleOutput || ""}${text}`.slice(-4096);
          }
          this._replOutput += text;
          if (this._replOutput.length > 4096) {
            this._replOutput = this._replOutput.slice(-4096);
          }
          const notification = { timestamp, text };
          this._diagnostics.recentConsoleNotifications.push(notification);
          const probeRun = this._activeStartupProbe;
          if (probeRun && notification.timestamp >= probeRun.startedAt) {
            probeRun.consoleOutput.push({
              timestamp: notification.timestamp,
              text: text.slice(0, 4096),
              decodedProtocolMessageHex: this._protocolMessageHex(data),
              wireFrameHex: wireFrame
                ? this._protocolMessageHex(wireFrame)
                : null,
            });
            if (probeRun.consoleOutput.length > 80) {
              probeRun.consoleOutput.splice(
                0,
                probeRun.consoleOutput.length - 80
              );
            }
            const combinedConsole = probeRun.consoleOutput
              .map((item) => item.text)
              .join("");
            for (const stage of probeRun.pythonExecution.stageMarkers) {
              const markerOffset = combinedConsole.indexOf(stage.marker);
              if (stage.receivedAt === null && markerOffset !== -1) {
                stage.receivedAt = notification.timestamp;
                stage.characterOffset = markerOffset;
                probeRun.pythonExecution.lastStage = stage.id;
                if (stage.id === "top-level") {
                  probeRun.executionStartedAt = notification.timestamp;
                } else if (stage.id === "main-completed") {
                  probeRun.executionFinishedAt = notification.timestamp;
                }
                this._recordDiagnosticEvent("startup-probe-python-stage", {
                  probeId: probeRun.probeId,
                  runId: probeRun.runId,
                  stage: stage.id,
                  marker: stage.marker,
                });
              }
            }
            let previousMarkerOffset = -1;
            for (const stage of probeRun.pythonExecution.stageMarkers) {
              if (stage.characterOffset === null) continue;
              if (stage.characterOffset <= previousMarkerOffset) {
                probeRun.pythonExecution.stageOrderValid = false;
                probeRun.pythonExecution.orderViolation = {
                  previousStage: probeRun.pythonExecution.stageMarkers.find(
                    (candidate) =>
                      candidate.characterOffset === previousMarkerOffset
                  )?.id,
                  stage: stage.id,
                };
                break;
              }
              previousMarkerOffset = stage.characterOffset;
            }
          }
          if (this._diagnostics.recentConsoleNotifications.length > 20) {
            this._diagnostics.recentConsoleNotifications.shift();
          }
          this._diagnostics.recentConsoleOutput =
            this._diagnostics.recentConsoleNotifications
              .map((item) => item.text)
              .join("")
              .slice(-4096);
          this._recordDiagnosticEvent("console-notification", { text });
          break;
        }
        default:
          break;
      }
    }

    _handleProgramFlowNotification(data, wireFrame = null) {
      if (data.length !== 2) {
        this._diagnostics.malformedMessageCount++;
        this._recordCommunicationError(
          `invalid ProgramFlowNotification length: expected 2, received ${data.length}`
        );
        return;
      }
      const action = data[1];
      if (action !== 0 && action !== 1) {
        this._diagnostics.malformedMessageCount++;
        this._recordCommunicationError(
          `unknown ProgramFlowNotification action: ${action}`
        );
        return;
      }
      const timestamp = Date.now();
      this._lastProgramFlowEvent = {
        action: action === 0 ? "start" : "stop",
        timestamp,
        sessionId: this._connectionSession,
      };
      this._invalidateControllerBootEvidence(
        `program-flow-${action === 0 ? "start" : "stop"}`,
        timestamp
      );
      if (action === 1) {
        this._runningControllerSlot = null;
        this._runningControllerSession = null;
      } else {
        this._runningControllerSlot = null;
        this._runningControllerSession = null;
        const pendingStart = this._pendingProgramFlowStart;
        if (
          pendingStart?.sessionId === this._connectionSession &&
          timestamp >= pendingStart.requestAt
        ) {
          pendingStart.notifiedAt = timestamp;
          this._runningControllerSlot = pendingStart.slot;
          this._runningControllerSession = this._connectionSession;
        }
      }
      const notification = {
        timestamp,
        action: action === 0 ? "start" : "stop",
        actionValue: action,
        decodedProtocolMessageHex: this._protocolMessageHex(data),
        wireFrameHex: wireFrame ? this._protocolMessageHex(wireFrame) : null,
      };
      this._diagnostics.lastProgramFlowNotification = notification;
      this._recordDiagnosticEvent("program-flow-notification", notification);

      const probeRun = this._activeStartupProbe;
      const programStartRequestAt =
        probeRun?.transferResponses.programFlowStart?.requestAt;
      if (
        probeRun &&
        programStartRequestAt &&
        timestamp >= programStartRequestAt
      ) {
        probeRun.notifications.flow.push(notification);
        if (probeRun.notifications.flow.length > 20) {
          probeRun.notifications.flow.shift();
        }
        if (action === 0 && !probeRun.notifications.start) {
          probeRun.notifications.start = notification;
        } else if (action === 1) {
          probeRun.notifications.stop = notification;
          if (
            !probeRun.notifications.start ||
            !probeRun.stopRequestAt ||
            timestamp < probeRun.stopRequestAt
          ) {
            probeRun.prematureStopNotification = notification;
          }
        }
        for (const [key, waiter] of Object.entries(
          probeRun.flowWaiters || {}
        )) {
          if (
            (waiter.action === notification.action ||
              (action === 1 &&
                !probeRun.notifications.start &&
                waiter.action === "start")) &&
            timestamp >= waiter.afterTimestamp
          ) {
            waiter.resolve(
              waiter.action === notification.action ? notification : null
            );
            delete probeRun.flowWaiters[key];
          }
        }
      }

      if (action === 0) {
        if (this._controllerHeartbeatTimer !== null) {
          clearInterval(this._controllerHeartbeatTimer);
          this._controllerHeartbeatTimer = null;
        }
        this._controllerReady = false;
        this._controllerVersion = null;
        this._diagnostics.controllerStatus = "not-verified";
        for (const waiter of [...this._programFlowStartWaiters]) {
          if (timestamp >= waiter.afterTimestamp) waiter.resolve(notification);
        }
      }

      const stopAttempt = this._diagnostics.lastStopAttempt;
      if (
        action === 1 &&
        this._controllerStopping &&
        stopAttempt?.programFlowStop?.requestPending === true
      ) {
        stopAttempt.programFlowStoppedAt = timestamp;
        stopAttempt.programFlowStop.notificationAt = timestamp;
        stopAttempt.programFlowStop.status =
          stopAttempt.programFlowStop.status === "acknowledged"
            ? "acknowledged-and-notified"
            : "stop-notified";
        this._controllerReady = false;
        this._controllerVersion = null;
        this._runningControllerSlot = null;
        this._diagnostics.controllerStatus = "stopped";
        if (this._controllerHeartbeatTimer !== null) {
          clearInterval(this._controllerHeartbeatTimer);
          this._controllerHeartbeatTimer = null;
        }
        this._controllerStopWaiter?.resolve(timestamp);
        this._recordDiagnosticEvent("controller-program-stopped", {
          slot: stopAttempt.slot,
        });
        return;
      }

      const attempt = this._diagnostics.controllerInstallAttempt;
      if (attempt?.outcome === "in-progress" && attempt.programFlowPhase) {
        if (action === 0) {
          attempt.programFlowStartedAt = timestamp;
          attempt.programFlowPhase = "start-notified";
          this._diagnostics.controllerStatus = "starting";
          this._runningControllerSlot = attempt.slot;
          this._runningControllerSession = this._connectionSession;
          const waiter = [...this._controllerStartWaiters].find(
            (candidate) => candidate.attempt === attempt
          );
          if (waiter) waiter.resolve(notification);
        } else {
          const consoleOutput = attempt.consoleOutput || "";
          const hasPythonStartupError =
            /Traceback\b|(?:^|\n)[A-Za-z_][\w.]*Error:/m.test(consoleOutput);
          if (hasPythonStartupError) {
            const error = Object.assign(
              new Error(
                `${t("controllerStoppedBeforeReady")}: ${consoleOutput.slice(-1024)}`
              ),
              { code: "ERR_CONTROLLER_STOPPED_BEFORE_READY" }
            );
            attempt.programFlowStoppedAt = timestamp;
            attempt.programFlowPhase = "stopped-with-python-startup-error";
            attempt.outcome = "startup-error";
            attempt.finishedAt = timestamp;
            attempt.stage = "program-stopped-before-handshake";
            attempt.updatedAt = timestamp;
            this._diagnostics.controllerStatus = "startup-error";
            this._recordDiagnosticEvent("controller-start-failed", {
              slot: attempt.slot,
              reason: "python-startup-error-before-ready",
              consoleOutput: consoleOutput.slice(-1024),
            });
            const waiter = [...this._controllerStartWaiters].find(
              (candidate) => candidate.attempt === attempt
            );
            if (waiter) waiter.reject(error);
            for (const [requestId, pending] of this
              ._pendingControllerCommands) {
              if (pending.commandName !== "controller.hello") continue;
              this._pendingControllerCommands.delete(requestId);
              clearTimeout(pending.timeout);
              pending.reject(error);
            }
            return;
          }
          attempt.unattributedStopNotifications ||= [];
          attempt.unattributedStopNotifications.push(notification);
          if (attempt.unattributedStopNotifications.length > 20) {
            attempt.unattributedStopNotifications.shift();
          }
          this._recordDiagnosticEvent(
            "program-flow-stop-unattributed-during-controller-start",
            {
              slot: attempt.slot,
              phase: attempt.programFlowPhase,
              notificationAt: timestamp,
              reason:
                "ProgramFlowNotification has no slot or request identifier; install waits for start and hello evidence",
            }
          );
          if (attempt.outcome !== "startup-error") {
            this._diagnostics.controllerStatus = "not-verified";
          }
        }
        return;
      }
      if (action === 1) {
        this._controllerReady = false;
        this._controllerVersion = null;
        this._runningControllerSlot = null;
        this._runningControllerSession = null;
        if (this._diagnostics.controllerStatus !== "startup-error") {
          this._diagnostics.controllerStatus = "not-verified";
        }
        if (this._controllerHeartbeatTimer !== null) {
          clearInterval(this._controllerHeartbeatTimer);
          this._controllerHeartbeatTimer = null;
        }
        this._recordDiagnosticEvent("program-flow-stop-unattributed", {
          reason:
            "ProgramFlowNotification has no slot or request identifier; stop status is not confirmed",
          notificationAt: timestamp,
        });
      }
    }

    _handleDeviceNotificationResponse(data, wireFrame = null) {
      const receivedAt = Date.now();
      const pending = this._pendingNotificationRequest;
      if (data.length < 2) {
        this._diagnostics.malformedMessageCount++;
        const error = new Error("truncated device notification response");
        this._recordCommunicationError(error);
        if (pending?.sessionId === this._connectionSession) {
          pending.request.status = "malformed-response";
          this._settleNotificationRequest(error, null, pending);
        } else {
          this._recordDiagnosticEvent(
            "unsolicited-malformed-device-notification-response",
            { sessionId: this._connectionSession }
          );
        }
        return;
      }

      const responseDetails = {
        receivedAt,
        sessionId: this._connectionSession,
        responseCode: data[1],
        responseMessageHex: this._protocolMessageHex(data),
        responseFrameHex: wireFrame
          ? this._protocolMessageHex(wireFrame)
          : null,
      };
      if (!pending || pending.sessionId !== this._connectionSession) {
        this._diagnostics.lastLateNotificationResponse = responseDetails;
        this._diagnostics.lateNotificationResponseCount++;
        const timedOut = this._lastTimedOutNotificationRequest;
        if (
          timedOut?.sessionId === this._connectionSession &&
          timedOut.request.status === "timeout"
        ) {
          timedOut.lateResponseObserved = true;
          this._clearNotificationRecoveryTimer();
          this._diagnostics.notificationRecovery.status =
            "suppressed-late-response";
          this._recordDiagnosticEvent("late-device-notification-response", {
            ...responseDetails,
            requestId: timedOut.request.requestId,
          });
        } else {
          this._recordDiagnosticEvent(
            "unsolicited-device-notification-response",
            responseDetails
          );
        }
        return;
      }

      const request = pending.request;
      if (request.status !== "pending") {
        this._diagnostics.lastLateNotificationResponse = responseDetails;
        this._diagnostics.lateNotificationResponseCount++;
        this._recordDiagnosticEvent("late-device-notification-response", {
          ...responseDetails,
          requestId: request.requestId,
        });
        return;
      }
      if (request.writeAttemptedAt === null) {
        this._diagnostics.lastLateNotificationResponse = responseDetails;
        this._diagnostics.lateNotificationResponseCount++;
        this._recordDiagnosticEvent(
          "device-notification-response-before-write",
          { ...responseDetails, requestId: request.requestId }
        );
        return;
      }

      this._clearNotificationResponseTimeout();
      request.responseAt = receivedAt;
      request.responseCode = data[1];
      request.responseMessageHex = this._protocolMessageHex(data);
      request.responseFrameHex = wireFrame
        ? this._protocolMessageHex(wireFrame)
        : null;
      const priorTimedOut = this._lastTimedOutNotificationRequest;
      const hasUnresolvedPreviousTimeout = Boolean(
        priorTimedOut &&
          priorTimedOut.sessionId === this._connectionSession &&
          priorTimedOut.request.requestId !== request.requestId &&
          !priorTimedOut.lateResponseObserved
      );
      const sameCommandAsTimedOut =
        hasUnresolvedPreviousTimeout &&
        priorTimedOut.messageHex === pending.messageHex;
      request.responseAttribution = hasUnresolvedPreviousTimeout
        ? sameCommandAsTimedOut
          ? "same-session-identical-command-ambiguous"
          : "uncorrelated-after-previous-timeout"
        : pending.recoveryAttempt
          ? "same-session-retry-response-ambiguous"
          : "active-request";
      if (hasUnresolvedPreviousTimeout && !sameCommandAsTimedOut) {
        request.status = "ambiguous-response";
        this._diagnostics.lastLateNotificationResponse = responseDetails;
        this._diagnostics.lateNotificationResponseCount++;
        const error = new Error(
          "device notification response may belong to a previous timed-out request"
        );
        error.code = "ERR_NOTIFICATION_RESPONSE_AMBIGUOUS";
        this._recordCommunicationError(error);
        this._recordDiagnosticEvent("ambiguous-device-notification-response", {
          ...responseDetails,
          requestId: request.requestId,
          previousRequestId: priorTimedOut.request.requestId,
        });
        this._settleNotificationRequest(error, null, pending);
        return;
      }
      if (data[1] === 0) {
        request.status = sameCommandAsTimedOut
          ? "acknowledged-ambiguous-attribution"
          : "acknowledged";
        this._settleNotificationRequest(null, data[1], pending);
      } else if (data[1] === 1) {
        request.status = sameCommandAsTimedOut
          ? "not-acknowledged-ambiguous-attribution"
          : "not-acknowledged";
        const error = new Error("hub did not acknowledge device notifications");
        this._recordCommunicationError(error);
        this._settleNotificationRequest(error, null, pending);
      } else {
        request.status = "unknown-response-status";
        const error = new Error(
          `unknown device notification response status: ${data[1]}`
        );
        this._recordCommunicationError(error);
        this._settleNotificationRequest(error, null, pending);
      }
    }

    /**
     * InfoResponse carries the versions the legacy extensions threw away: the
     * RPC version at +1, the firmware version at +5, then the two sizes. The
     * firmware version is what tells a Robot Inventor hub from a SPIKE Prime
     * one running the same protocol, so it is kept.
     */
    _handleInfoResponse(data, wireFrame = null) {
      if (data.length < 17) {
        this._diagnostics.malformedMessageCount++;
        this._recordCommunicationError("truncated InfoResponse");
        return;
      }
      const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
      this._rpcVersion = `${data[1]}.${data[2]}.${view.getUint16(3, true)}`;
      this._firmware = `${data[5]}.${data[6]}.${view.getUint16(7, true)}`;
      const productGroupDeviceId = view.getUint16(15, true);
      this._diagnostics.productGroupDeviceId = productGroupDeviceId;
      this._diagnostics.detectedHubModel =
        productGroupDeviceId === 0 ? "prime" : null;
      this._diagnostics.lastFirmwareVersion = this._firmware;
      this._diagnostics.infoResponseReceivedAt = Date.now();
      this._diagnostics.infoResponseMessageHex = this._protocolMessageHex(data);
      this._diagnostics.infoResponseFrameHex = wireFrame
        ? this._protocolMessageHex(wireFrame)
        : null;
      this._diagnostics.infoResponseStatus = "received";
      this._diagnostics.infoRequest.responseAt =
        this._diagnostics.infoResponseReceivedAt;
      this._diagnostics.infoRequest.responseMessageHex =
        this._diagnostics.infoResponseMessageHex;
      this._diagnostics.infoRequest.responseFrameHex =
        this._diagnostics.infoResponseFrameHex;
      this._diagnostics.infoRequest.responseStatus = "received";
      this._maxPacketSize = view.getUint16(9, true) || 20;
      this._maxMessageSize = view.getUint16(11, true) || 100;
      this._maxChunkSize = view.getUint16(13, true) || 100;
      if (this._link && this._link.setMaxPacketSize) {
        this._link.setMaxPacketSize(this._maxPacketSize);
      }
      for (const waiter of this._infoResponseWaiters || []) waiter.resolve();
      this._infoResponseWaiters = [];
      this._requestStreamingOnce();
    }

    /**
     * A notification holds a run of device records, each self-describing and
     * fixed-width. They are normalised into the same `portValues` shapes the
     * 2.x stream parser produces.
     */
    _handleDeviceNotification(data, wireFrame = null) {
      const receivedAt = Date.now();
      const telemetry = this._diagnostics.notificationTelemetry;
      telemetry.rawNotificationCount++;
      telemetry.lastRawReceivedAt = receivedAt;
      const hex = (bytes) => this._protocolMessageHex(bytes).slice(0, 4096);
      const trace = {
        receivedAt,
        sessionId: this._connectionSession,
        firmwareVersion: this._firmware,
        rpcVersion: this._rpcVersion,
        decodedProtocolMessageHex: hex(data),
        wireFrameHex: wireFrame ? hex(wireFrame) : null,
        records: [],
        status: "parsing",
        failureOffset: null,
      };
      const traces = this._diagnostics.recentDeviceNotificationFrames;
      traces.push(trace);
      if (traces.length > 12) traces.splice(0, traces.length - 12);
      const fail = (message, offset = null, expectedLength = null) => {
        trace.failureOffset = offset;
        if (trace.records.length) {
          const last = trace.records[trace.records.length - 1];
          if (last.offset === offset && expectedLength !== null) {
            last.expectedLength = expectedLength;
          }
        }
        this._recordMalformedNotification(message, trace);
      };

      if (data.length < 3) {
        fail("truncated DeviceNotification header", data.length);
        return;
      }
      const payloadSize = data[1] | (data[2] << 8);
      if (payloadSize !== data.length - 3) {
        fail(
          `DeviceNotification payload size mismatch: expected ${payloadSize}, received ${data.length - 3}`,
          1
        );
        return;
      }

      // Parse into local state first. A damaged tail must not commit earlier
      // records from the same 0x3c packet as fresh sensor data.
      const staged = {
        battery: undefined,
        imu: null,
        matrix5x5: null,
        ports: new Map(),
        motorRecords: 0,
        matrix5x5Records: 0,
      };
      let offset = 3;
      const readInt16 = (index) => {
        const value = data[offset + index] | (data[offset + index + 1] << 8);
        return value > 32767 ? value - 65536 : value;
      };
      const readInt32 = (index) => {
        let value =
          data[offset + index] |
          (data[offset + index + 1] << 8) |
          (data[offset + index + 2] << 16) |
          (data[offset + index + 3] << 24);
        if (value > 2147483647) value -= 4294967296;
        return value;
      };
      const stagePort = (port, type, value, recordType, deviceType = null) => {
        staged.ports.set(port, { type, value, recordType, deviceType });
      };

      while (offset < data.length) {
        const type = data[offset];
        const remaining = data.length - offset;
        const record = {
          offset,
          type,
          typeHex: `0x${type.toString(16).padStart(2, "0")}`,
          remaining,
          expectedLength: null,
          portId: null,
          port: null,
        };
        trace.records.push(record);
        const need = (length, name) => {
          record.expectedLength = length;
          if (remaining < length) {
            fail(`truncated ${name} record`, offset, length);
            return false;
          }
          return true;
        };
        const readPort = () => {
          const portId = data[offset + 1];
          record.portId = portId;
          const port = SpikePorts[portId];
          record.port = port || null;
          if (!port) {
            fail(`invalid port id ${portId} in device record`, offset);
            return null;
          }
          return port;
        };

        switch (type) {
          case SPIKE3.DEV_BATTERY:
            if (!need(2, "battery")) return;
            staged.battery = data[offset + 1];
            offset += 2;
            break;
          case SPIKE3.DEV_IMU: {
            if (!need(21, "IMU")) return;
            // LEGO's DeviceImuValues record is 21 bytes: record type, two
            // face indexes, then nine little-endian signed 16-bit values.
            staged.imu = {
              faceUp: Spike3Hub.FACES[data[offset + 1]] ?? null,
              yaw: readInt16(3) / 10,
              pitch: readInt16(5) / 10,
              roll: readInt16(7) / 10,
              acceleration: {
                x: readInt16(9),
                y: readInt16(11),
                z: readInt16(13),
              },
              gyro: {
                x: readInt16(15) / 10,
                y: readInt16(17) / 10,
                z: readInt16(19) / 10,
              },
            };
            offset += 21;
            break;
          }
          case SPIKE3.DEV_MATRIX_5X5:
            if (!need(26, "5x5 matrix")) return;
            staged.matrix5x5 = Array.from(data.slice(offset + 1, offset + 26));
            staged.matrix5x5Records++;
            offset += 26;
            break;
          case SPIKE3.DEV_MOTOR: {
            if (!need(12, "motor")) return;
            const port = readPort();
            if (!port) return;
            const absolutePosition = readInt16(3);
            const power = readInt16(5);
            const rawSpeed = data[offset + 7];
            const speed = rawSpeed > 127 ? rawSpeed - 256 : rawSpeed;
            const position = readInt32(8);
            const normalizedPosition = ((absolutePosition % 360) + 360) % 360;
            stagePort(
              port,
              "motor",
              {
                type: "motor",
                motorType: data[offset + 2],
                speed,
                speedDerived: false,
                speedUnit: "percent-of-max",
                speedSource: "hub-motor-notification",
                degreesCounted: position,
                position: normalizedPosition,
                power,
                relativePosition: position,
                absolutePosition,
                receivedAt,
              },
              type,
              data[offset + 2]
            );
            staged.motorRecords++;
            offset += 12;
            break;
          }
          case SPIKE3.DEV_COLOR: {
            if (!need(9, "color")) return;
            const port = readPort();
            if (!port) return;
            const red = data[offset + 3] | (data[offset + 4] << 8);
            const green = data[offset + 5] | (data[offset + 6] << 8);
            const blue = data[offset + 7] | (data[offset + 8] << 8);
            // The protocol defines each raw RGB channel as a 10-bit value.
            // Reject out-of-range samples rather than displaying corrupt data.
            if ([red, green, blue].some((channel) => channel > 1023)) {
              fail("color record contains RGB value outside 0..1023", offset);
              return;
            }
            const rawColor =
              data[offset + 2] > 127
                ? data[offset + 2] - 256
                : data[offset + 2];
            const color = normalizeSpikeColorId(rawColor);
            stagePort(
              port,
              "color",
              {
                type: "color",
                color,
                colorRawValue: rawColor,
                colorStatus: color === null ? "invalid" : "valid",
                colorReceivedAt: color === null ? null : receivedAt,
                colorRawReceivedAt: receivedAt,
                rawColorStatus: "available",
                red,
                green,
                blue,
                colorChannelReceivedAt: {
                  red: receivedAt,
                  green: receivedAt,
                  blue: receivedAt,
                },
                receivedAt,
              },
              type
            );
            offset += 9;
            break;
          }
          case SPIKE3.DEV_DISTANCE: {
            if (!need(4, "distance")) return;
            const port = readPort();
            if (!port) return;
            let mm = data[offset + 2] | (data[offset + 3] << 8);
            if (mm > 32767) mm -= 65536;
            stagePort(
              port,
              "distance",
              {
                type: "distance",
                distance: mm < 0 ? null : mm / 10,
                distanceMM: mm < 0 ? null : mm,
                receivedAt,
              },
              type
            );
            offset += 4;
            break;
          }
          case SPIKE3.DEV_FORCE: {
            if (!need(4, "force")) return;
            const port = readPort();
            if (!port) return;
            const force = data[offset + 2];
            if (force > 100) {
              fail("force record contains value outside 0..100", offset);
              return;
            }
            stagePort(
              port,
              "force",
              {
                type: "force",
                force,
                forcePercent: force,
                forceNewtons: force / 10,
                forceUnit: "N",
                pressed: data[offset + 3] === 1,
                receivedAt,
              },
              type
            );
            offset += 4;
            break;
          }
          case SPIKE3.DEV_MATRIX_3X3: {
            if (!need(11, "3x3 matrix")) return;
            const port = readPort();
            if (!port) return;
            stagePort(
              port,
              "matrix3",
              {
                type: "matrix3",
                pixels: Array.from(data.slice(offset + 2, offset + 11)),
                receivedAt,
              },
              type
            );
            offset += 11;
            break;
          }
          default:
            // Unknown record widths cannot be walked safely. Preserve the
            // exact bounded frame for diagnosis; never guess the next offset.
            this._diagnostics.unsupportedRecordCount++;
            trace.failureOffset = offset;
            trace.status = "unsupported";
            trace.parseError =
              `unsupported device record: 0x${type.toString(16).padStart(2, "0")}`;
            telemetry.status = "unsupported-record";
            telemetry.sessionId = this._connectionSession;
            this._recordDiagnosticEvent("unsupported-device-record", {
              timestamp: receivedAt,
              sessionId: this._connectionSession,
              offset,
              type: record.typeHex,
            });
            this._recordCommunicationError(trace.parseError);
            return;
        }
      }

      if (staged.battery !== undefined) this._sensors.battery = staged.battery;
      if (staged.imu) {
        this._sensors.faceUp = staged.imu.faceUp;
        this._sensors.angle = {
          yaw: staged.imu.yaw,
          pitch: staged.imu.pitch,
          roll: staged.imu.roll,
        };
        this._sensors.acceleration = staged.imu.acceleration;
        this._sensors.gyro = staged.imu.gyro;
        this._diagnostics.imuNotificationCount++;
        this._diagnostics.lastImuReceivedAt = receivedAt;
      }
      if (staged.matrix5x5) this._matrix5x5 = staged.matrix5x5;
      this._diagnostics.matrix5x5NotificationCount +=
        staged.matrix5x5Records;
      this._diagnostics.motorNotificationCount += staged.motorRecords;
      for (const [port, observation] of staged.ports) {
        const previous = this._portValues[port];
        const previousObservation = this._portObservations[port];
        const previousReflectionIsCurrent = this._controllerReady &&
          previous?.type === "color" &&
          observation.type === "color" &&
          previousObservation?.sessionId === this._connectionSession &&
          previousObservation?.type === "color" &&
          previousObservation?.deviceType === observation.deviceType &&
          previous.reflectionConnectionSession === this._connectionSession &&
          previous.reflectionStatus === "received" &&
          previous.reflectionDeviceType === observation.deviceType &&
          Number.isFinite(previous.reflectionReceivedAt);
        const observedValue = {
          ...observation.value,
          port,
          sampleSource: "spike3-device-notification",
          connectionSession: this._connectionSession,
          connectionGeneration: this._connectionSession,
          deviceType: observation.deviceType,
        };
        this._portValues[port] = previousReflectionIsCurrent
          ? {
            ...observedValue,
            reflection: previous.reflection,
            reflectionPercent: previous.reflectionPercent,
            reflectionReceivedAt: previous.reflectionReceivedAt,
            reflectionSessionId: previous.reflectionSessionId,
            reflectionDeviceType: previous.reflectionDeviceType,
            reflectionStatus: previous.reflectionStatus,
            reflectionSampleSource: previous.reflectionSampleSource,
            reflectionConnectionSession: previous.reflectionConnectionSession,
            reflectionHubSequence: previous.reflectionHubSequence,
            reflectionSampleSequence: previous.reflectionSampleSequence,
            reflectionWorkerBootId: previous.reflectionWorkerBootId,
            reflectionConfigurationGeneration: previous.reflectionConfigurationGeneration,
            reflectionHubTick: previous.reflectionHubTick,
          }
          : observedValue;
        this._portObservations[port] = {
          lastObservedAt: receivedAt,
          type: observation.type,
          recordType: observation.recordType,
          deviceType: observation.deviceType,
          sessionId: this._connectionSession,
        };
        if (observation.type === "motor") {
          this._sensors.motorPositions[port] = {
            motorType: observation.deviceType,
            relativePosition: observation.value.relativePosition,
            absolutePosition: observation.value.absolutePosition,
            speed: observation.value.speed,
            speedDerived: false,
            speedUnit: "percent-of-max",
            speedSource: "hub-motor-notification",
            receivedAt,
          };
        } else {
          delete this._sensors.motorPositions[port];
        }
        if (observation.type === "color" || observation.type === "force") {
          this._recordPortEdges(port, previous, observation.value);
        }
      }

      trace.status = "valid";
      trace.parsedRecordCount = trace.records.length;
      if (offset > 3) {
        telemetry.status = "received";
        telemetry.sessionId = this._connectionSession;
        telemetry.validNotificationCount++;
        telemetry.lastReceivedAt = receivedAt;
        const recoveryRequest = this._notificationRecoveryRequest;
        if (
          this._notificationRecoveryTimer !== null &&
          recoveryRequest?.sessionId === this._connectionSession &&
          telemetry.validNotificationCount >
            (recoveryRequest.telemetryCountAtRequest || 0)
        ) {
          this._clearNotificationRecoveryTimer();
          this._diagnostics.notificationRecovery.status =
            "suppressed-telemetry-received";
        } else if (
          this._diagnostics.notificationRecovery.status ===
            "retry-acknowledged-without-telemetry"
        ) {
          this._diagnostics.notificationRecovery.status =
            "telemetry-received-after-recovery";
        }
        this._syncReflectionPorts().catch(() => {});
      }
    }
  }

  Spike3Hub.FACES = ["top", "front", "right", "bottom", "back", "left"];

  /**
   * LWP3 backend for SPIKE Essential and other two-port small hubs. The
   * command layouts are the same ones used by the legacy Powered Up backend;
   * this adapter intentionally implements only the SPIKE blocks whose device
   * operations are defined for the Essential motor, sensors and 3x3 matrix.
   */
  class SpikeEssentialHub {
    constructor(runtime, extensionId) {
      this._runtime = runtime;
      this._extensionId = extensionId;
      this._link = null;
      this._frame = [];
      this._systemType = null;
      this._detectedHubModel = null;
      this._firmware = null;
      this._battery = null;
      this._devices = {};
      this._portModes = {};
      this._modeInfoRequests = {};
      this._modeValueFormats = {};
      this._inputFormats = {};
      this._inputFormatWaiters = {};
      this._motorPositionModes = {};
      this._portInfoRequests = {};
      this._nextPortAttachmentId = 1;
      this._connectionGeneration = 0;
      this._sensorModeGenerations = {};
      this._portValues = {};
      this._notificationStreams = {};
      this._motorCommandTelemetry = {};
      this._motorPositionModeQueues = {};
      this._motorOutputActive = {};
      this._absolutePositionSequences = {};
      this._absolutePositionWaiters = {};
      this._relativePositionSequences = {};
      this._relativePositionWaiters = {};
      this._outputFeedbackWaiters = {};
      this._motorAngleQueues = {};
      this._motorAngleGenerations = {};
      this._sensorEdges = new Set();
      this._recentProtocolFrames = [];
      this._sensorModeProtocolFrames = [];
      this._colorSensorProtocolFrames = [];
      this._lastCommunicationError = null;
      this._lastUnsupportedOperation = null;
      this._lastDeviceError = null;
      this._motorSettings = Object.fromEntries(
        SpikePorts.map((port) => [port, new SpikeMotorSetting()])
      );
      this._rampProfiles = {};
      this._movementMotors = ["A", "B"];
      this._movementAcceleration = "medium";
      this._pixelBrightness = 100;
      this._volume = 100;
      this._timer = { start: Date.now(), current: 0 };
      this._replOutput = "";
      this._replHistory = [];
      this._portEdgeValues = {};
      this._systemTypeWaiter = null;
    }

    get protocol() {
      // Router's existing native-command branches are shared with the Prime
      // SPIKE 3 path. Diagnostics expose the actual `lwp3-essential` protocol.
      return "spike3";
    }
    get standaloneCapable() {
      return false;
    }
    get detectedHubModel() {
      return this._detectedHubModel;
    }
    get firmwareVersion() {
      return this._firmware;
    }
    get angle() {
      return { pitch: null, roll: null, yaw: null };
    }
    get orientation() {
      return SpikeOrientation.front;
    }
    get faceUp() {
      return null;
    }
    get portValues() {
      return this._portValues;
    }
    get pixelBrightness() {
      return this._pixelBrightness;
    }
    set pixelBrightness(value) {
      this._pixelBrightness = value;
    }
    get motorSettings() {
      return this._motorSettings;
    }
    get acceleration() {
      return { x: null, y: null, z: null };
    }
    get accelerationFiltered() {
      return { x: null, y: null, z: null };
    }
    get gyro() {
      return { x: null, y: null, z: null };
    }
    get gyroFiltered() {
      return { x: null, y: null, z: null };
    }
    get battery() {
      return this._battery;
    }
    get temperature() {
      return null;
    }
    get hubTemp() {
      return null;
    }
    get power() {
      return { current: null, voltage: null };
    }
    get gestures() {
      return {};
    }
    get movementMotors() {
      return this._movementMotors;
    }
    get timer() {
      this._timer.current = (Date.now() - this._timer.start) / 1000;
      return this._timer;
    }
    get volume() {
      return this._volume;
    }
    get replOutput() {
      return this._replOutput;
    }
    get replHistory() {
      return this._replHistory;
    }
    get _sensors() {
      return {
        angle: this.angle,
        motorPositions: Object.fromEntries(
          Object.entries(this._portValues)
            .filter(([, value]) => value.type === "motor")
            .map(([port, value]) => [port, value])
        ),
        battery: this._battery,
        buttons: [null, null, null],
      };
    }
    get _movementMotors() {
      return this.__movementMotors;
    }
    set _movementMotors(value) {
      this.__movementMotors = value;
    }
    get _timer() {
      return this.__timer;
    }
    set _timer(value) {
      this.__timer = value;
    }
    get _volume() {
      return this.__volume;
    }
    set _volume(value) {
      this.__volume = value;
    }
    get _replOutput() {
      return this.__replOutputValue;
    }
    set _replOutput(value) {
      this.__replOutputValue = value;
    }

    attach(link) {
      this._link = link;
    }
    isConnected() {
      return Boolean(this._link && this._link.isConnected());
    }

    _recordProtocolFrame(direction, message, status, error = null) {
      const bytes = Uint8Array.from(message || []);
      const type = bytes[2];
      const messageName = LWP3_DIAGNOSTIC_MESSAGE_NAMES.get(type);
      if (!messageName) return null;
      const portId = bytes.length > 3 ? bytes[3] : null;
      const record = {
        timestamp: Date.now(),
        direction,
        messageType: type,
        messageName,
        portId,
        port:
          Number.isInteger(portId) && portId >= 0 && portId <= 5
            ? SpikePorts[portId]
            : null,
        length: bytes.length,
        frameHex: Array.from(bytes, (byte) =>
          byte.toString(16).padStart(2, "0")
        ).join(""),
        status,
      };
      if (error) {
        record.error = {
          name: String(error.name || "Error").slice(0, 80),
          message: String(error.message || error).slice(0, 240),
        };
      }
      this._recentProtocolFrames.push(record);
      if (this._recentProtocolFrames.length > LWP3_DIAGNOSTIC_FRAME_LIMIT) {
        this._recentProtocolFrames.splice(
          0,
          this._recentProtocolFrames.length - LWP3_DIAGNOSTIC_FRAME_LIMIT
        );
      }
      const isModeSetupFrame = direction === "tx"
        ? [LWP3.PORT_MODE_INFORMATION_REQUEST, LWP3.PORT_INPUT_FORMAT_SETUP_SINGLE,
          LWP3.PORT_INPUT_FORMAT_SETUP_COMBINED].includes(type)
        : [LWP3.PORT_MODE_INFORMATION, LWP3.PORT_INPUT_FORMAT,
          LWP3.PORT_INPUT_FORMAT_COMBINED].includes(type);
      if (isModeSetupFrame) {
        this._sensorModeProtocolFrames.push(record);
        if (this._sensorModeProtocolFrames.length > LWP3_SENSOR_MODE_FRAME_LIMIT) {
          this._sensorModeProtocolFrames.splice(
            0,
            this._sensorModeProtocolFrames.length - LWP3_SENSOR_MODE_FRAME_LIMIT
          );
        }
      }
      const port = Number.isInteger(portId) && portId >= 0 && portId <= 5
        ? SpikePorts[portId]
        : null;
      const colorDevice = port && this._devices[port]?.type === "color";
      const isColorSensorFrame = colorDevice && [
        LWP3.PORT_INFORMATION_REQUEST,
        LWP3.PORT_INFORMATION,
        LWP3.PORT_MODE_INFORMATION_REQUEST,
        LWP3.PORT_MODE_INFORMATION,
        LWP3.PORT_VALUE,
        LWP3.PORT_INPUT_FORMAT_SETUP_SINGLE,
        LWP3.PORT_INPUT_FORMAT,
      ].includes(type);
      if (isColorSensorFrame) {
        this._colorSensorProtocolFrames.push(record);
        if (this._colorSensorProtocolFrames.length > LWP3_COLOR_SENSOR_FRAME_LIMIT) {
          this._colorSensorProtocolFrames.splice(
            0,
            this._colorSensorProtocolFrames.length - LWP3_COLOR_SENSOR_FRAME_LIMIT
          );
        }
      }
      return record;
    }

    getDiagnostics(connectionMode = "") {
      const monotonicNow = this._monotonicNow();
      const portSensors = Object.fromEntries(
        Object.entries(this._portValues).map(([port, value]) => {
          const stream = this._notificationStreams[port];
          const intervals = stream?.intervals || [];
          const meanInterval = intervals.length
            ? intervals.reduce((sum, interval) => sum + interval, 0) / intervals.length
            : null;
          const telemetry = stream ? {
            acquisition: "spontaneous-notifications",
            periodicReadRequests: 0,
            samplesReceived: stream.samplesReceived,
            effectiveHz: meanInterval > 0 ? 1000 / meanInterval : null,
            averageIntervalMs: meanInterval,
            medianIntervalMs: this._sensorSamplePercentile(intervals, 0.5),
            p95IntervalMs: this._sensorSamplePercentile(intervals, 0.95),
            maxIntervalMs: intervals.length ? Math.max(...intervals) : null,
            latestSampleAgeMs: Number.isFinite(stream.lastSampleMonotonicAt)
              ? Math.max(0, monotonicNow - stream.lastSampleMonotonicAt)
              : null,
            notificationCount: stream.notificationCount,
            state: stream.state,
            active: true,
            demandSource: "shared-notification-cache",
            communicationState: stream.communicationState,
            lastError: stream.lastError,
          } : value.sensorTelemetry;
          const colorState = this._devices[port]?.colorModes;
          return [port, {
            ...value,
            ...(colorState ? {
              colorMode: colorState.activeMode,
              colorModeStatus: colorState.switchState,
              rawColorStatus: value.rawColorStatus || "metadata-pending",
              colorModeMetadata: this._devices[port].modeMetadata?.[5] || null,
            } : {}),
            ...(telemetry ? {sensorTelemetry: telemetry} : {})
          }];
        })
      );
      const portModeDiagnostics = Object.fromEntries(
        Object.entries(this._devices).map(([port, device]) => {
          const inputFormat = this._inputFormats[port];
          const modeMetadata = Object.fromEntries(
            Object.entries(device.modeMetadata || {}).map(([mode, metadata]) => [mode, {
              name: metadata.name || null,
              symbol: metadata.symbol || null,
              mapping: metadata.mapping ? {...metadata.mapping} : null,
              rawRange: metadata.rawRange ? {...metadata.rawRange} : null,
              pctRange: metadata.pctRange ? {...metadata.pctRange} : null,
              siRange: metadata.siRange ? {...metadata.siRange} : null,
              format: metadata.format ? {...metadata.format} : null,
            }])
          );
          const requests = this._modeInfoRequests[port] || {};
          const colorState = device.colorModes;
          const motorState = this._motorPositionModes[port];
          const stream = this._notificationStreams[port];
          return [port, {
            deviceType: device.deviceType,
            deviceKind: device.type,
            attachmentId: device.attachmentId,
            portInformation: device.portInformation ? {...device.portInformation} : null,
            portInformationRequest: this._portInfoRequests[port]?.[1] ? {
              status: this._portInfoRequests[port][1].status,
              requestedAt: this._portInfoRequests[port][1].requestedAt || null,
              receivedAt: this._portInfoRequests[port][1].receivedAt || null,
              error: this._portInfoRequests[port][1].error || null,
            } : null,
            acknowledgedMode: Number.isInteger(this._portModes[port]) ? this._portModes[port] : null,
            inputFormat: inputFormat ? {
              mode: inputFormat.mode,
              delta: inputFormat.delta,
              notificationEnabled: inputFormat.notificationEnabled,
              status: inputFormat.status,
              requestedAt: inputFormat.requestedAt,
              acknowledgedAt: inputFormat.acknowledgedAt || null,
              response: inputFormat.response ? {...inputFormat.response} : null,
            } : null,
            modeRequests: Object.fromEntries(Object.entries(requests).map(([key, request]) => [key, {
              status: request.status,
              requestedAt: request.requestedAt || null,
              receivedAt: request.receivedAt || null,
              error: request.error || null,
            }])),
            modeMetadata,
            subscription: {
              active: stream?.state === "active",
              mode: Array.isArray(stream?.mode) ? [...stream.mode] : stream?.mode ?? null,
              requestedAt: stream?.requestedAt || null,
              acknowledgedAt: stream?.acknowledgedAt || null,
              sampleCount: stream?.samplesReceived || 0,
              lastSampleAt: stream?.lastSampleAt || null,
            },
            motorModes: motorState ? {
              positionStreamMode: motorState.positionStreamMode,
              absolutePositionStatus: motorState.aposStatus,
              combinedStatus: motorState.combinedStatus,
              possibleModeCombinations: Array.isArray(motorState.possibleModeCombinations)
                ? [...motorState.possibleModeCombinations]
                : null,
              metadata: Object.fromEntries(Object.entries(motorState.modeMetadata || {}).map(([mode, metadata]) => [mode, {
                name: metadata.name || null,
                symbol: metadata.symbol || null,
                format: metadata.format ? {...metadata.format} : null,
              }])),
            } : null,
            colorModes: colorState ? {
              activeModes: [...(colorState.activeModes || [])],
              status: colorState.switchState,
              combinedStatus: colorState.combinedStatus,
              possibleModeCombinations: Array.isArray(device.possibleModeCombinations)
                ? [...device.possibleModeCombinations]
                : null,
            } : null,
          }];
        })
      );
      return {
        protocol: "lwp3-essential",
        connected: this.isConnected(),
        connectionMode,
        firmwareVersion: this._firmware,
        hubSystemType: this._systemType,
        detectedHubModel: this._detectedHubModel,
        batteryLevel: this._battery,
        portDevices: Object.fromEntries(
          Object.entries(this._devices).map(([port, device]) => [
            port,
            { ...device },
          ])
        ),
        portSensors,
        motorPorts: Object.fromEntries(
          Object.entries(portSensors)
            .filter(([, value]) => value.type === "motor")
            .map(([port, value]) => [port, { ...value }])
        ),
        motorCommandTelemetry: Object.fromEntries(
          Object.entries(this._motorCommandTelemetry).map(([port, state]) => [port, {
            samplesReceived: state.samples.length,
            lastLatencyMs: state.lastLatencyMs,
            medianLatencyMs: this._sensorSamplePercentile(state.samples, 0.5),
            p95LatencyMs: this._sensorSamplePercentile(state.samples, 0.95),
            maxLatencyMs: state.samples.length ? Math.max(...state.samples) : null,
            timing: "feedback received from waiter registration; includes BLE write queue and hub processing"
          }])
        ),
        motorPositionModes: this._getMotorPositionModeDiagnostics(),
        portModeDiagnostics,
        lastPortValueDiagnostic: this._lastPortValueDiagnostic
          ? JSON.parse(JSON.stringify(this._lastPortValueDiagnostic))
          : null,
        sensorNotifications: {
          acquisition: "spontaneous-notifications",
          periodicReadRequests: 0,
          ports: Object.fromEntries(Object.entries(this._notificationStreams).map(([port, stream]) => [port, {
            connectionGeneration: stream.connectionGeneration,
            modeGeneration: stream.modeGeneration,
            attachmentId: stream.attachmentId,
            mode: stream.mode,
            state: stream.state,
            samplesReceived: stream.samplesReceived,
            notificationCount: stream.notificationCount,
            periodicReadRequests: 0,
            averageIntervalMs: stream.intervals.length
              ? stream.intervals.reduce((sum, value) => sum + value, 0) / stream.intervals.length
              : null,
            medianIntervalMs: this._sensorSamplePercentile(stream.intervals, 0.5),
            p95IntervalMs: this._sensorSamplePercentile(stream.intervals, 0.95),
            effectiveNotificationHz: stream.intervals.length
              ? 1000 / (stream.intervals.reduce((sum, value) => sum + value, 0) / stream.intervals.length)
              : null,
          }]))
        },
        recentProtocolFrames: this._recentProtocolFrames.map((frame) => ({
          ...frame,
          error: frame.error ? { ...frame.error } : undefined,
        })),
        sensorModeProtocolFrames: this._sensorModeProtocolFrames.map((frame) => ({
          ...frame,
          error: frame.error ? { ...frame.error } : undefined,
        })),
        colorSensorProtocolFrames: this._colorSensorProtocolFrames.map((frame) => ({
          ...frame,
          error: frame.error ? { ...frame.error } : undefined,
        })),
        lastUnsupportedOperation: this._lastUnsupportedOperation
          ? { ...this._lastUnsupportedOperation }
          : null,
        lastDeviceError: this._lastDeviceError
          ? { ...this._lastDeviceError }
          : null,
        controllerStatus: "not-applicable",
        controllerReady: false,
        standaloneCapable: false,
        lastCommunicationError: this._lastCommunicationError,
      };
    }

    _sensorSamplePercentile(samples, percentile) {
      if (!Array.isArray(samples) || !samples.length) return null;
      const sorted = [...samples].sort((a, b) => a - b);
      return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * percentile) - 1)];
    }

    _recordMotorCommandLatency(port, latencyMs) {
      if (!Number.isFinite(latencyMs) || latencyMs < 0) return;
      const state = this._motorCommandTelemetry[port] || {samples: [], lastLatencyMs: null};
      state.samples.push(latencyMs);
      if (state.samples.length > 100) state.samples.shift();
      state.lastLatencyMs = latencyMs;
      this._motorCommandTelemetry[port] = state;
    }

    _getMotorPositionModeDiagnostics() {
      return Object.fromEntries(
        Object.entries(this._motorPositionModes)
          .filter(
            ([port, state]) =>
              this._devices[port]?.attachmentId === state.attachmentId
          )
          .map(([port, state]) => {
            const modeMetadata = Object.fromEntries(
              Object.entries(state.modeMetadata).map(([mode, metadata]) => [
                mode,
                {
                  name: metadata.name || null,
                  symbol: metadata.symbol || null,
                  siRange: metadata.siRange ? { ...metadata.siRange } : null,
                  format: metadata.format ? { ...metadata.format } : null,
                },
              ])
            );
            const requests = this._modeInfoRequests[port] || {};
            const inputFormat = this._inputFormats[port];
            const portRequests = this._portInfoRequests[port] || {};
            const value = this._portValues[port] || {};
            return [
              port,
              {
                aposStatus: state.aposStatus,
                positionStreamMode: state.positionStreamMode,
                combinedStatus: state.combinedStatus,
                combinedFailure: state.combinedFailure || null,
                combinedAttemptCount: state.combinedAttemptCount || 0,
                combinedRetryBlocked: Boolean(state.combinedRetryBlocked),
                modeInfo: state.modeInfo ? { ...state.modeInfo } : null,
                modeMetadata,
                modeInfoRequestStatuses: Object.fromEntries(
                  Object.entries(requests).map(([key, request]) => [
                    key,
                    request.status,
                  ])
                ),
                portInfoRequestStatuses: Object.fromEntries(
                  Object.entries(portRequests).map(([key, request]) => [
                    key,
                    request.status,
                  ])
                ),
                possibleModeCombinations: Array.isArray(
                  state.possibleModeCombinations
                )
                  ? [...state.possibleModeCombinations]
                  : null,
                inputFormat: inputFormat
                  ? {
                      mode: inputFormat.mode,
                      delta: inputFormat.delta,
                      notificationEnabled: inputFormat.notificationEnabled,
                      status: inputFormat.status,
                      requestedAt: inputFormat.requestedAt,
                      acknowledgedAt: inputFormat.acknowledgedAt || null,
                      response: inputFormat.response
                        ? { ...inputFormat.response }
                        : null,
                    }
                  : null,
                combinedAck: state.lastCombinedAck
                  ? { ...state.lastCombinedAck }
                  : null,
                sample: {
                  receivedAt: value.receivedAt ?? null,
                  source:
                    state.lastAposSource ||
                    (state.positionStreamMode === "apos-pos-combined"
                      ? "port-value-combined"
                      : "port-value"),
                  absolutePositionReceivedAt:
                    value.absolutePositionReceivedAt ?? null,
                  relativePositionReceivedAt:
                    value.relativePositionReceivedAt ?? null,
                },
                lastAposReceivedAt: state.lastAposReceivedAt || null,
                lastAposSource: state.lastAposSource || null,
              },
            ];
          })
      );
    }

    _recordCommunicationError(error) {
      this._lastCommunicationError =
        error && error.message ? error.message : String(error);
      return error;
    }

    _unsupportedError(detail) {
      const error = Object.assign(
        new Error(`SPIKE Essential does not support ${detail}`),
        {
          code: "ERR_SPIKE_UNSUPPORTED_CAPABILITY",
          kind: "unsupported-capability",
        }
      );
      this._lastUnsupportedOperation = {
        code: error.code,
        kind: error.kind,
        message: error.message,
        timestamp: Date.now(),
      };
      return error;
    }

    _deviceNotConnectedError(port, deviceName = "device") {
      const error = Object.assign(
        new Error(`${deviceName} is not connected to port ${port}`),
        {
          code: "ERR_SPIKE_DEVICE_NOT_CONNECTED",
          kind: "device-not-connected",
        }
      );
      this._lastDeviceError = {
        code: error.code,
        kind: error.kind,
        message: error.message,
        port,
        timestamp: Date.now(),
      };
      return error;
    }

    _deviceUnsupportedError(port, device = null) {
      const name =
        device?.deviceName ||
        (Number.isInteger(device?.deviceType)
          ? `device 0x${device.deviceType.toString(16)}`
          : "attached device");
      const error = Object.assign(
        new Error(`${name} on port ${port} does not support this operation`),
        {
          code: "ERR_SPIKE_DEVICE_UNSUPPORTED",
          kind: "unsupported-device",
          port,
        }
      );
      this._lastDeviceError = {
        code: error.code,
        kind: error.kind,
        message: error.message,
        port,
        timestamp: Date.now(),
      };
      return error;
    }

    _recordOperationError(error) {
      if (error?.code === "ERR_SPIKE_UNSUPPORTED_CAPABILITY") {
        this._lastUnsupportedOperation = {
          code: error.code,
          kind: error.kind,
          message: error.message,
          timestamp: Date.now(),
        };
      } else if (error?.code === "ERR_SPIKE_DEVICE_NOT_CONNECTED") {
        this._lastDeviceError = {
          code: error.code,
          kind: error.kind,
          message: error.message,
          timestamp: Date.now(),
        };
      } else if (error?.code === "ERR_SPIKE_DEVICE_UNSUPPORTED") {
        this._lastDeviceError = {
          code: error.code,
          kind: error.kind,
          message: error.message,
          port: error.port || null,
          timestamp: Date.now(),
        };
      } else {
        this._recordCommunicationError(error);
      }
    }

    async _onConnect() {
      this._connectionGeneration += 1;
      this._sensorModeGenerations = {};
      this._cancelAllMotorAngleOperations("SPIKE Essential connection changed");
      this._frame = [];
      this._systemType = null;
      this._detectedHubModel = null;
      this._firmware = null;
      this._battery = null;
      this._devices = {};
      this._portModes = {};
      this._modeInfoRequests = {};
      this._modeValueFormats = {};
      this._motorPositionModes = {};
      this._portInfoRequests = {};
      this._inputFormats = {};
      this._portValues = {};
      this._absolutePositionSequences = {};
      this._absolutePositionWaiters = {};
      this._outputFeedbackWaiters = {};
      this._motorAngleQueues = {};
      this._sensorEdges.clear();
      this._lastUnsupportedOperation = null;
      this._lastDeviceError = null;
      if (!this._link) throw new Error("LWP3 transport is not attached");
      await this._link.startNotifications(
        LWP3.SERVICE,
        LWP3.CHARACTERISTIC,
        (data) => this._onMessage(data)
      );

      let resolveSystemType;
      const systemType = new Promise((resolve) => {
        resolveSystemType = resolve;
      });
      this._systemTypeWaiter = resolveSystemType;
      await this._send([
        5,
        0,
        LWP3.HUB_PROPERTIES,
        LWP3.SYSTEM_TYPE_ID,
        LWP3.REQUEST_UPDATE,
      ]);
      await this._send([
        5,
        0,
        LWP3.HUB_PROPERTIES,
        LWP3.FW_VERSION,
        LWP3.REQUEST_UPDATE,
      ]);
      await this._send([
        5,
        0,
        LWP3.HUB_PROPERTIES,
        LWP3.BATTERY_VOLTAGE,
        LWP3.REQUEST_UPDATE,
      ]);
      await Promise.race([
        systemType,
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ]);
      this._systemTypeWaiter = null;
      return this._detectedHubModel;
    }

    async _send(message, options = {}) {
      if (!this.isConnected()) throw new Error("LWP3 hub is not connected");
      const bytes = Uint8Array.from(message);
      if (bytes[2] === LWP3.PORT_INFORMATION_REQUEST && bytes[4] === 0) {
        throw Object.assign(
          new Error("LWP3 value reads are disabled; sensors must use spontaneous notifications"),
          {code: "ERR_SENSOR_POLLING_DISABLED"}
        );
      }
      const frameRecord = this._recordProtocolFrame(
        "tx",
        bytes,
        "write-attempted"
      );
      try {
        let write;
        if (this._link instanceof BLELink) {
          write = this._link.write(
            LWP3.SERVICE,
            LWP3.CHARACTERISTIC,
            Base64Util.uint8ArrayToBase64(bytes),
            "base64",
            null,
            this._getWriteQueueOptions(bytes, options)
          );
        } else if (this._link instanceof WebBLELink) {
          write = this._link.write(
            LWP3.SERVICE,
            LWP3.CHARACTERISTIC,
            bytes,
            null,
            frameRecord,
            this._getWriteQueueOptions(bytes, options)
          );
        } else {
          write = this._link.write(LWP3.SERVICE, LWP3.CHARACTERISTIC, bytes);
        }
        await write;
        if (frameRecord) {
          frameRecord.status = "write-completed";
          frameRecord.completedAt = Date.now();
        }
      } catch (error) {
        if (frameRecord) {
          frameRecord.status = error?.code === "ERR_BLE_WRITE_CANCELLED"
            ? "queued-cancelled"
            : error?.code === "ERR_BLE_WRITE_SUPERSEDED"
              ? "queued-superseded"
              : error?.code === "ERR_BLE_WRITE_EXPIRED"
                ? "queued-expired"
                : "write-failed";
          frameRecord.completedAt = Date.now();
          frameRecord.error = {
            name: String(error.name || "Error").slice(0, 80),
            message: String(error.message || error).slice(0, 240),
          };
        }
        if (![
          "ERR_BLE_WRITE_CANCELLED",
          "ERR_BLE_WRITE_SUPERSEDED",
          "ERR_BLE_WRITE_EXPIRED",
        ].includes(error?.code)) {
          this._recordCommunicationError(error);
        }
        throw error;
      }
    }

    _getWriteQueueOptions(message, options = {}) {
      const portId = message[3];
      const port = portId === 0 ? "A" : portId === 1 ? "B" : null;
      const isMotorOutput = message[2] === LWP3.OUTPUT &&
        this._devices[port]?.type === "motor";
      const priority = Number.isFinite(options.priority) ? options.priority :
        isMotorOutput ? 100 : 10;
      const result = {priority};
      if (options.coalesceKey) result.coalesceKey = options.coalesceKey;
      if (Number.isFinite(options.expiresInMs)) {
        result.expiresAt = Date.now() + options.expiresInMs;
      }
      if (typeof options.isValid === "function") result.isValid = options.isValid;
      return result;
    }

    _onMessage(data) {
      let bytes;
      try {
        if (typeof data === "string")
          bytes = Base64Util.base64ToUint8Array(data);
        else if (data && typeof data.message === "string") {
          bytes = Base64Util.base64ToUint8Array(data.message);
        } else bytes = Uint8Array.from(data || []);
      } catch (error) {
        this._recordCommunicationError(error);
        return;
      }
      this._frame.push(...bytes);
      while (this._frame.length >= 3) {
        const length = this._frame[0];
        if (length < 3 || length > 64) {
          this._frame.shift();
          this._recordCommunicationError(
            `invalid LWP3 message length ${length}`
          );
          continue;
        }
        if (this._frame.length < length) return;
        const message = Uint8Array.from(this._frame.splice(0, length));
        this._handleMessage(message);
      }
    }

    _handleMessage(message) {
      if (message.length < 3 || message[0] !== message.length) {
        this._recordCommunicationError("malformed LWP3 message");
        return;
      }
      const type = message[2];
      this._recordProtocolFrame("rx", message, "received");
      if (type === LWP3.HUB_PROPERTIES) {
        this._handleHubProperty(message);
      } else if (type === LWP3.HUB_ATTACHED_IO) {
        this._handleAttachedIO(message);
      } else if (type === LWP3.PORT_MODE_INFORMATION) {
        this._handlePortModeInformation(message);
      } else if (type === LWP3.PORT_INFORMATION) {
        this._handlePortInformation(message);
      } else if (type === LWP3.PORT_VALUE) {
        this._handlePortValue(message);
      } else if (type === LWP3.PORT_INPUT_FORMAT) {
        this._handlePortInputFormat(message);
      } else if (type === LWP3.PORT_VALUE_COMBINED) {
        this._handlePortValueCombined(message);
      } else if (type === LWP3.PORT_INPUT_FORMAT_COMBINED) {
        this._handlePortInputFormatCombined(message);
      } else if (type === LWP3.PORT_OUTPUT_COMMAND_FEEDBACK) {
        this._handleOutputCommandFeedback(message);
      }
    }

    _handleHubProperty(message) {
      const property = message[3];
      if (message[4] !== LWP3.UPDATE || message.length < 6) return;
      if (property === LWP3.SYSTEM_TYPE_ID) {
        this._systemType = message[5];
        // 0x83 (Technic Small Hub / SPIKE Essential) comes from LWP3 device
        // identification used by powered-up implementations, not LEGO's
        // published Product Group Device enum. It is trusted only as a value
        // received from the connected hub over the LWP3 property response.
        if (this._systemType === 0x83) this._detectedHubModel = "essential";
        else if (this._systemType === 0x81) this._detectedHubModel = "prime";
        else this._detectedHubModel = null;
        if (this._systemTypeWaiter) this._systemTypeWaiter(this._systemType);
      } else if (property === LWP3.FW_VERSION && message.length >= 9) {
        this._firmware = decodeLWP3Version(message.slice(5, 9));
      } else if (property === LWP3.BATTERY_VOLTAGE) {
        this._battery = message[5];
      }
    }

    _handleAttachedIO(message) {
      if (message.length < 5) {
        this._recordCommunicationError("truncated LWP3 HubAttachedIO message");
        return;
      }
      const portId = message[3];
      const port = portId === 0 ? "A" : portId === 1 ? "B" : null;
      if (!port) return;
      const event = message[4];
      if (event === LWP3.DETACHED) {
        this._cancelMotorAnglePort(
          port,
          "Motor detached during absolute angle move"
        );
        this._clearPortAttachmentTimers(port);
        delete this._relativePositionSequences[port];
        delete this._relativePositionWaiters[port];
        delete this._rampProfiles[port];
        delete this._devices[port];
        delete this._portModes[port];
        delete this._modeInfoRequests[port];
        delete this._modeValueFormats[port];
        delete this._inputFormats[port];
        delete this._motorPositionModes[port];
        delete this._portInfoRequests[port];
        this._portValues[port] = {
          port,
          connected: false,
          type: "unknown",
          deviceId: null,
          deviceType: null,
          deviceName: null,
          deviceModelName: null,
          attachedAt: null,
          receivedAt: null,
        };
        return;
      }
      if (event !== LWP3.ATTACHED) return;
      this._cancelMotorAnglePort(
        port,
        "Motor attachment changed during absolute angle move"
      );
      this._clearPortAttachmentTimers(port);
      delete this._relativePositionSequences[port];
      delete this._relativePositionWaiters[port];
      delete this._rampProfiles[port];
      if (message.length < 7) {
        this._recordCommunicationError(
          "truncated LWP3 attached-device message"
        );
        return;
      }
      const deviceType = message[5] | (message[6] << 8);
      const definition = lwp3DeviceType(deviceType);
      const type = definition?.type || "unknown";
      const now = Date.now();
      const attachmentId = this._nextPortAttachmentId++;
      this._devices[port] = {
        port,
        attachmentId,
        deviceId: deviceType,
        deviceType,
        type,
        deviceName: definition?.name || null,
        deviceModelName: definition?.modelName || null,
        connected: true,
        attachedAt: now,
        inputMode: Number.isInteger(definition?.inputMode)
          ? definition.inputMode
          : null,
        ...(definition?.type === "distance" ? {
          distanceModeRequestSequence: 0,
          distanceModeOperationSequence: 0,
        } : {}),
        inputFormatStatus: Number.isInteger(definition?.inputMode)
          ? definition?.type === "motor"
            ? "mode-value-format-pending"
            : "pending"
          : "not-requested",
        modeValueFormatStatus:
          definition?.type === "motor" ? "pending" : "not-requested",
      };
      this._portValues[port] = {
        port,
        attachmentId,
        deviceId: deviceType,
        deviceType,
        type,
        deviceName: definition?.name || null,
        deviceModelName: definition?.modelName || null,
        connected: true,
        attachedAt: now,
        // Connection discovery and the first PortValue are separate events.
        // A null sample time means "measurement pending", not "not attached".
        receivedAt: null,
        inputMode: Number.isInteger(definition?.inputMode)
          ? definition.inputMode
          : null,
        inputFormatStatus: Number.isInteger(definition?.inputMode)
          ? definition?.type === "motor"
            ? "mode-value-format-pending"
            : "pending"
          : "not-requested",
        modeValueFormatStatus:
          definition?.type === "motor" ? "pending" : "not-requested",
      };
      if (definition?.type === "motor") {
        this._beginNotificationStream(port, this._devices[port], 3);
        this._discoverMotorPositionModes(port, this._devices[port]);
      } else if (definition?.type === "distance") {
        this._discoverDistanceSensorMode(port, this._devices[port], 0);
      } else if (definition?.type === "color") {
        this._discoverColorSensorModes(port, this._devices[port]);
      } else if (definition?.type === "force") {
        this._discoverForceSensorMode(port, this._devices[port]);
      } else if (definition && Number.isInteger(definition.inputMode)) {
        this._setInputMode(port, definition.inputMode).catch((error) =>
          this._recordCommunicationError(error)
        );
      }
    }

    _clearPortAttachmentTimers(port) {
      for (const request of Object.values(this._portInfoRequests[port] || {})) {
        if (request?.timeout) clearTimeout(request.timeout);
      }
      delete this._portInfoRequests[port];
      this._motorOutputActive[port] = false;
      const outputWaiter = this._outputFeedbackWaiters[port];
      if (outputWaiter) {
        outputWaiter.reject(
          this._motorAngleCancelledError(
            `Motor on port ${port} was detached or replaced before feedback`
          )
        );
      }
      const state = this._motorPositionModes[port];
      const colorState = this._devices[port]?.colorModes;
      const oldDevice = this._devices[port];
      if (oldDevice?.forceModeRetryTimer) clearTimeout(oldDevice.forceModeRetryTimer);
      if (colorState) {
        colorState.switchState = "unavailable";
      }
      if (state?.timeout) clearTimeout(state.timeout);
      if (state?.comboTimeout) clearTimeout(state.comboTimeout);
      for (const request of Object.values(this._modeInfoRequests[port] || {})) {
        if (request?.timeout) clearTimeout(request.timeout);
        request?.rejectResponse?.(new Error(`Sensor device detached from port ${port}`));
      }
      const inputWaiter = this._inputFormatWaiters[port];
      if (inputWaiter?.timer) clearTimeout(inputWaiter.timer);
      inputWaiter?.reject?.(new Error(`Sensor device changed on port ${port}`));
      delete this._inputFormatWaiters[port];
    }

    _monotonicNow() {
      return typeof performance !== "undefined" &&
        typeof performance.now === "function"
        ? performance.now()
        : Date.now();
    }

    _beginNotificationStream(port, device, mode) {
      const attachmentId = device?.attachmentId;
      if (!device || !attachmentId) return;
      const old = this._notificationStreams[port];
      this._notificationStreams[port] = {
        port,
        connectionGeneration: this._connectionGeneration,
        attachmentId,
        deviceType: device.deviceType,
        mode,
        modeGeneration: this._sensorModeGenerations[port] || 0,
        state: "NOTIFICATION_STREAM",
        periodicReadRequests: 0,
        samplesReceived: old?.attachmentId === attachmentId ? old.samplesReceived : 0,
        notificationCount: old?.attachmentId === attachmentId ? old.notificationCount : 0,
        communicationState: "NORMAL",
        lastError: null,
        intervals: old?.attachmentId === attachmentId ? old.intervals : [],
        lastSampleMonotonicAt: old?.attachmentId === attachmentId ? old.lastSampleMonotonicAt : null,
      };
    }

    _recordNotificationSample(port, reading, receivedAt) {
      const stream = this._notificationStreams[port];
      if (!stream || stream.attachmentId !== this._devices[port]?.attachmentId) return null;
      const monotonicAt = this._monotonicNow();
      const previousAt = stream.lastSampleMonotonicAt;
      if (Number.isFinite(previousAt) && monotonicAt >= previousAt) {
        stream.intervals.push(monotonicAt - previousAt);
        if (stream.intervals.length > 100) stream.intervals.shift();
      }
      stream.lastSampleMonotonicAt = monotonicAt;
      stream.samplesReceived += 1;
      stream.lastError = null;
      stream.notificationCount += 1;
      stream.state = "NOTIFICATION_STREAM";
      const telemetry = {
        acquisition: "spontaneous-notifications",
        periodicReadRequests: 0,
        samplesReceived: stream.samplesReceived,
        effectiveHz: null,
        averageIntervalMs: null,
        medianIntervalMs: null,
        p95IntervalMs: null,
        maxIntervalMs: null,
        latestSampleAgeMs: 0,
        notificationCount: stream.notificationCount,
        state: stream.state,
        active: true,
        demandSource: "shared-notification-cache",
        communicationState: stream.communicationState,
        quality: reading.quality || "valid",
        lastError: stream.lastError,
        receivedAt,
        monotonicReceivedAt: monotonicAt,
      };
      return telemetry;
    }

    _invalidatePortMeasurements(port) {
      const current = this._portValues[port];
      if (!current) return;
      const next = {...current, measurementModeGenerations: {}};
      for (const key of [
        "position", "absolutePosition", "absolutePositionRaw", "absolutePositionDecimals",
        "absolutePositionReceivedAt", "relativePosition", "relativePositionReceivedAt",
        "degreesCounted", "speed", "speedPercent", "speedReceivedAt", "speedDerived",
        "speedUnit", "speedSource", "power", "powerReceivedAt", "color", "colorRawValue",
        "colorStatus", "colorReceivedAt", "reflection", "reflectionPercent",
        "reflectionRawValue", "reflectionUnit", "reflectionReceivedAt", "red", "green",
        "blue", "intensity", "colorChannelReceivedAt", "colorRawReceivedAt", "ambient",
        "ambientReceivedAt", "distance", "distanceMM", "distanceReceivedAt", "force",
        "forcePercent", "forceNewtons", "forceUnit", "forceReceivedAt", "pressed", "pixels",
        "absolutePositionSequence", "absolutePositionSampleSource",
        "relativePositionSequence", "relativePositionSampleSource",
      ]) next[key] = null;
      next.absolutePositionAvailable = false;
      next.receivedAt = null;
      delete next.sampleSource;
      delete next.modeGeneration;
      this._portValues[port] = next;
    }

    async _prepareMotorPositionMode(port, mode) {
      const attachedDevice = this._devices[port];
      const attachmentId = attachedDevice?.attachmentId;
      try {
        await this._requestModeValueFormat(port, mode);
      } catch (error) {
        // The 0x22 format query is diagnostic for a known angular motor, not
        // a prerequisite for the existing mode-2 POS notification path.
        this._recordCommunicationError(error);
      }
      if (this._devices[port]?.attachmentId !== attachmentId) return;
      await this._setInputMode(port, mode);
    }

    async _requestModeValueFormat(port, mode, waitForResponse = false) {
      this._requirePort(port);
      const portId = port === "A" ? 0 : 1;
      const key = `${mode}:${LWP3.MODE_VALUE_FORMAT}`;
      const current = this._modeInfoRequests[port]?.[key];
      if (current?.status === "pending" && current.responsePromise) {
        if (waitForResponse) return current.responsePromise;
        return;
      }
      const request = {
        mode,
        informationType: LWP3.MODE_VALUE_FORMAT,
        attachmentId: this._devices[port].attachmentId,
        requestedAt: Date.now(),
        status: "pending",
      };
      let resolveResponse;
      let rejectResponse;
      request.responsePromise = new Promise((resolve, reject) => {
        resolveResponse = resolve;
        rejectResponse = reject;
      });
      request.responsePromise.catch(() => {});
      request.resolveResponse = resolveResponse;
      request.rejectResponse = rejectResponse;
      request.timeout = setTimeout(() => {
        if (request.status !== "pending" || this._devices[port]?.attachmentId !== request.attachmentId) return;
        request.status = "timeout";
        request.rejectResponse(new Error(`LWP3 mode ${mode} value format timed out on port ${port}`));
      }, 900);
      if (!this._modeInfoRequests[port]) this._modeInfoRequests[port] = {};
      this._modeInfoRequests[port][key] = request;
      try {
        await this._send([
          6,
          0,
          LWP3.PORT_MODE_INFORMATION_REQUEST,
          portId,
          mode,
          LWP3.MODE_VALUE_FORMAT,
        ]);
      } catch (error) {
        if (
          this._modeInfoRequests[port][key] === request
        ) {
          clearTimeout(request.timeout);
          request.status = "write-failed";
          request.rejectResponse(error);
          if (mode === 2) {
            this._portValues[port] = {
              ...this._portValues[port],
              modeValueFormatStatus: request.status,
              inputFormatStatus: request.status,
            };
          }
        }
        throw error;
      }
      if (waitForResponse) return request.responsePromise;
    }

    async _ensureMotorPositionMode(port, mode) {
      const previous = this._motorPositionModeQueues[port] || Promise.resolve();
      const current = previous.catch(() => {}).then(async () => {
        const device = this._devices[port];
        const state = this._motorPositionModes[port];
        const attachmentId = device?.attachmentId;
        if (!device || device.type !== "motor" || !state || state.attachmentId !== attachmentId) {
          throw this._deviceNotConnectedError(port, "angular motor");
        }
        if (mode !== 2 && mode !== 3) throw new Error(`Unsupported position mode ${mode}`);
        if (state.combinedStatus === "ready" && state.combinedModes?.includes(mode)) return;
        if (
          state.positionStreamMode === (mode === 2 ? "pos-single" : "apos-single") &&
          this._portModes[port] === mode &&
          this._inputFormats[port]?.status === "acknowledged"
        ) return;
        if (this._motorOutputActive[port]) {
          throw Object.assign(new Error(`Stop the motor on port ${port} before changing its position mode`), {
            code: "ERR_POSITION_MODE_REQUIRES_STOPPED_MOTOR"
          });
        }
        if (mode === 2) {
          await this._requestModeValueFormat(port, 2, true);
          const format = this._motorPositionModes[port]?.modeMetadata?.[2]?.format;
          if (!format || format.status !== "verified" || format.dataSets !== 1 || format.dataType !== 2 || format.decimals !== 0) {
            throw Object.assign(new Error(`POS mode 2 format is unsupported on port ${port}`), {
              code: "ERR_POS_MODE_UNAVAILABLE"
            });
          }
        }
        if (this._devices[port]?.attachmentId !== attachmentId) {
          throw this._motorAngleCancelledError("Motor attachment changed during position mode setup");
        }
        await this._setInputMode(port, mode, LWP3.PORT_VALUE_DELTA, {waitForAck: true});
        if (this._devices[port]?.attachmentId !== attachmentId) {
          throw this._motorAngleCancelledError("Motor attachment changed during position mode setup");
        }
      });
      this._motorPositionModeQueues[port] = current.catch(() => {});
      return current;
    }

    _discoverDistanceSensorMode(port, device, mode) {
      if (!device || device.type !== "distance") return;
      device.modeMetadata = device.modeMetadata || {};
      device.distanceMode = mode;
      device.requestedDistanceMode = mode;
      this._applyDistanceSensorMode(port, device, mode).catch((error) => {
        if (this._devices[port]?.attachmentId !== device.attachmentId) return;
        device.distanceModeStatus = "mode-setup-failed";
        this._portValues[port] = {
          ...this._portValues[port],
          distanceModeStatus: device.distanceModeStatus,
          distanceMM: null,
          distance: null,
          receivedAt: null,
          quality: "mode-setup-failed",
        };
        this._recordCommunicationError(error);
      });
    }

    setDistanceSensorMode(port, mode) {
      const normalized = this._requirePort(port);
      const target = Number(mode);
      const device = this._devices[normalized];
      if (!device || device.type !== "distance") {
        return Promise.reject(new Error(`No distance sensor attached to port ${normalized}`));
      }
      if (target !== 0 && target !== 1) {
        return Promise.reject(new Error(`Unsupported distance sensor mode ${mode}`));
      }
      device.requestedDistanceMode = target;
      device.distanceModeRequestSequence = (device.distanceModeRequestSequence || 0) + 1;
      if (device.distanceModeSwitchPromise) return device.distanceModeSwitchPromise;
      const attachmentId = device.attachmentId;
      const connectionGeneration = this._connectionGeneration;
      let switchPromise;
      switchPromise = (async () => {
        while (this._connectionGeneration === connectionGeneration &&
            this._devices[normalized]?.attachmentId === attachmentId &&
            this._devices[normalized].requestedDistanceMode !== this._devices[normalized].distanceMode) {
          const currentDevice = this._devices[normalized];
          const requestSequence = currentDevice.distanceModeRequestSequence || 0;
          const requested = currentDevice.requestedDistanceMode;
          const previous = currentDevice.distanceMode;
          try {
            await this._applyDistanceSensorMode(normalized, currentDevice, requested);
          } catch (error) {
            try {
              const stillSameAttachment = this._connectionGeneration === connectionGeneration &&
                this._devices[normalized]?.attachmentId === attachmentId;
              if (!stillSameAttachment) throw new Error("Distance sensor changed before rollback");
              if (previous === 0 || previous === 1) {
                await this._applyDistanceSensorMode(normalized, this._devices[normalized], previous, {force: true});
                const restoredDevice = this._devices[normalized];
                if (this._connectionGeneration === connectionGeneration &&
                    restoredDevice?.attachmentId === attachmentId) {
                  restoredDevice.distanceModeStatus = "switch-failed-restored";
                }
              } else {
                throw new Error("No previous distance mode is available for rollback");
              }
            } catch (rollbackError) {
              const attached = this._devices[normalized];
              if (this._connectionGeneration === connectionGeneration &&
                  attached?.attachmentId === attachmentId) {
                attached.distanceModeStatus = "mode-setup-failed";
                this._portValues[normalized] = {
                  ...this._portValues[normalized],
                  distanceMM: null,
                  distance: null,
                  receivedAt: null,
                  distanceModeStatus: "mode-setup-failed",
                  quality: "mode-setup-failed",
                  distanceModeError: rollbackError.message,
                };
              }
              error.rollbackError = rollbackError.message;
            }
            const latestDevice = this._devices[normalized];
            if (this._connectionGeneration === connectionGeneration &&
                latestDevice?.attachmentId === attachmentId &&
                (latestDevice.distanceModeRequestSequence || 0) > requestSequence) {
              continue;
            }
            throw error;
          }
        }
        if (this._connectionGeneration !== connectionGeneration ||
            this._devices[normalized]?.attachmentId !== attachmentId) {
          throw new Error("Distance sensor was detached during mode change");
        }
        return this._devices[normalized].distanceMode;
      })().finally(() => {
        const currentDevice = this._devices[normalized];
        if (this._connectionGeneration === connectionGeneration &&
            currentDevice?.attachmentId === attachmentId) {
          if (currentDevice.distanceModeSwitchPromise === switchPromise) {
            currentDevice.distanceModeSwitchPromise = null;
          }
          if (currentDevice.requestedDistanceMode === currentDevice.distanceMode) {
            currentDevice.requestedDistanceMode = currentDevice.distanceMode;
          }
        }
      });
      device.distanceModeSwitchPromise = switchPromise;
      return switchPromise;
    }

    async _applyDistanceSensorMode(port, device, mode, options = {}) {
      const attachmentId = device.attachmentId;
      const connectionGeneration = this._connectionGeneration;
      const operationSequence = (device.distanceModeOperationSequence || 0) + 1;
      device.distanceModeOperationSequence = operationSequence;
      let expectedModeGeneration = this._sensorModeGenerations[port] || 0;
      const assertCurrent = (stage, allowModeChange = false) => {
        const current = this._devices[port];
        if (this._connectionGeneration !== connectionGeneration ||
            current?.attachmentId !== attachmentId ||
            current?.distanceModeOperationSequence !== operationSequence ||
            (!allowModeChange && (this._sensorModeGenerations[port] || 0) !== expectedModeGeneration)) {
          throw Object.assign(new Error(`Distance sensor request became stale during ${stage}`), {
            code: "ERR_DISTANCE_MODE_CANCELLED"
          });
        }
        return current;
      };
      if (this._connectionGeneration !== connectionGeneration ||
          this._devices[port]?.attachmentId !== attachmentId) {
        throw new Error("Distance sensor attachment changed during mode setup");
      }
      if (this._devices[port]?.distanceModeConfiguring) {
        const pendingSetup = this._devices[port].distanceModeSetupPromise;
        if (pendingSetup) await pendingSetup;
        assertCurrent("waiting for existing mode setup");
        if (!options.force && this._devices[port].distanceMode === mode &&
            this._inputFormats[port]?.status === "acknowledged") return;
      }
      const activeDevice = this._devices[port];
      activeDevice.distanceModeConfiguring = true;
      activeDevice.distanceModeStatus = "reading-mode-metadata";
      this._portValues[port] = {
        ...this._portValues[port],
        requestedDistanceMode: mode,
        distanceModeStatus: device.distanceModeStatus,
        distanceModeSwitching: true,
        distanceModeMetadata: device.modeMetadata,
        distanceMM: null,
        distance: null,
        rawValue: null,
        receivedAt: null,
        quality: "pending-mode-metadata",
      };
      const setupPromise = (async () => {
        const metadataValues = await Promise.all([0, LWP3.MODE_VALUE_FORMAT, 3, 4].map((informationType) =>
          this._requestDistanceModeMetadata(port, mode, informationType, this._devices[port])
        ));
        const currentDevice = assertCurrent("metadata response");
        const metadata = currentDevice.modeMetadata?.[mode];
        const format = metadata?.format;
        const expectedName = mode === 0 ? "DISTL" : "DISTS";
        const symbol = String(metadata?.symbol || "").toLowerCase();
        if (metadataValues.length !== 4 || metadata?.name !== expectedName ||
            format?.status !== "verified" || format.dataSets !== 1 || format.dataType !== 1 ||
            format.decimals !== 1 || symbol !== "cm" ||
            !Number.isFinite(metadata?.siRange?.min) || !Number.isFinite(metadata?.siRange?.max)) {
          throw Object.assign(new Error(`Distance mode ${mode} metadata does not match ${expectedName}/int16/0.1 cm`), {
            code: "ERR_DISTANCE_MODE_UNSUPPORTED",
            metadata: metadata ? {...metadata, format: format ? {...format} : null} : null,
          });
        }
        currentDevice.distanceModeStatus = "configuring";
        this._portValues[port] = {
          ...this._portValues[port],
          requestedDistanceMode: mode,
          distanceModeStatus: currentDevice.distanceModeStatus,
          distanceModeSwitching: true,
          distanceModeMetadata: metadata,
        };
        assertCurrent("input-mode write");
        const modeBeforeWrite = this._portModes[port];
        const modeGenerationBeforeWrite = this._sensorModeGenerations[port] || 0;
        await this._setInputMode(port, mode, LWP3.DISTANCE_DELTA, {
          waitForAck: true,
          force: options.force === true,
        });
        expectedModeGeneration = modeGenerationBeforeWrite + (modeBeforeWrite !== mode ? 1 : 0);
        const acknowledgedDevice = assertCurrent("input-mode acknowledgement");
        if (this._inputFormats[port]?.mode !== mode || this._inputFormats[port]?.status !== "acknowledged") {
          throw new Error(`Distance mode ${mode} acknowledgement was not confirmed`);
        }
        acknowledgedDevice.distanceMode = mode;
        acknowledgedDevice.distanceModeStatus = "awaiting-sample";
        this._portValues[port] = {
          ...this._portValues[port],
          distanceMode: mode,
          requestedDistanceMode: mode,
          distanceModeStatus: device.distanceModeStatus,
          distanceModeMetadata: metadata,
          distanceMM: null,
          distance: null,
          rawValue: null,
          receivedAt: null,
          quality: "waiting-for-mode-sample",
        };
      })();
      activeDevice.distanceModeSetupPromise = setupPromise;
      try {
        await setupPromise;
      } finally {
        const currentDevice = this._devices[port];
        if (currentDevice?.attachmentId === attachmentId &&
            currentDevice.distanceModeSetupPromise === setupPromise) {
          currentDevice.distanceModeConfiguring = false;
          currentDevice.distanceModeSetupPromise = null;
          this._portValues[port] = {
            ...this._portValues[port],
            distanceModeSwitching: false,
          };
        }
      }
    }

    _discoverColorSensorModes(port, device) {
      if (!device || device.type !== "color") return;
      device.modeMetadata = device.modeMetadata || {};
      const state = device.colorModes = {
        attachmentId: device.attachmentId,
        activeMode: null,
        activeModes: [],
        verifiedModes: {},
        switchState: "reading-mode-metadata",
        initialSetupStarted: false,
        metadataSettledModes: {},
        portInformationSettled: false,
        colorBaselineSet: false,
        combinedSetup: null,
        combinedStatus: "checking-combinations",
        combinedAttemptedCandidates: [],
      };
      this._portValues[port] = {
        ...this._portValues[port],
        colorMode: null,
        colorModeStatus: state.switchState,
        rawColorStatus: "metadata-pending",
        colorModeMetadata: device.modeMetadata,
      };
      this._requestColorPortInformation(port, device);
      const informationTypesByMode = {0: [0, 1, 3, 4, 5, LWP3.MODE_VALUE_FORMAT],
        1: [0, 1, 3, 4, LWP3.MODE_VALUE_FORMAT],
        5: [0, 1, 3, 4, LWP3.MODE_VALUE_FORMAT]};
      for (const [modeText, informationTypes] of Object.entries(informationTypesByMode)) {
        const mode = Number(modeText);
        const metadataRequests = informationTypes.map(informationType =>
          this._requestDistanceModeMetadata(port, mode, informationType, device));
        Promise.allSettled(metadataRequests).then(() => {
          if (this._devices[port]?.attachmentId !== device.attachmentId) return;
          state.metadataSettledModes[mode] = true;
          this._maybeConfigureColorNotifications(port, device);
        });
      }
    }

    _requestColorPortInformation(port, device) {
      if (device?.type !== "color" ||
          this._devices[port]?.attachmentId !== device.attachmentId) return;
      if (!this._portInfoRequests[port]) this._portInfoRequests[port] = {};
      for (const informationType of [1, 2]) {
        const request = {
          informationType,
          attachmentId: device.attachmentId,
          requestedAt: Date.now(),
          status: "pending",
        };
        this._portInfoRequests[port][informationType] = request;
        request.timeout = setTimeout(() => {
          if (this._devices[port]?.attachmentId !== request.attachmentId ||
              request.status !== "pending") return;
          request.status = "timeout";
          request.receivedAt = null;
          if (informationType === 1) {
            device.portInformation = {
              status: "timeout",
              requestedAt: request.requestedAt,
              receivedAt: null,
            };
            this._portValues[port] = {
              ...this._portValues[port],
              portInformation: device.portInformation,
            };
          }
          if (informationType === 2) {
            device.possibleModeCombinations = null;
            device.colorModes.portInformationSettled = true;
            this._maybeConfigureColorNotifications(port, device);
          }
        }, 900);
        this._send([
          5, 0, LWP3.PORT_INFORMATION_REQUEST, port === "A" ? 0 : 1, informationType,
        ]).catch(error => {
          if (this._devices[port]?.attachmentId !== request.attachmentId ||
              request.status !== "pending") return;
          clearTimeout(request.timeout);
          request.status = "write-failed";
          request.error = error?.message || String(error);
          if (informationType === 1) {
            device.portInformation = {
              status: "write-failed",
              requestedAt: request.requestedAt,
              receivedAt: null,
              error: request.error,
            };
            this._portValues[port] = {
              ...this._portValues[port],
              portInformation: device.portInformation,
            };
          }
          if (informationType === 2) {
            device.possibleModeCombinations = null;
            device.colorModes.portInformationSettled = true;
            this._maybeConfigureColorNotifications(port, device);
          }
          this._recordCommunicationError(error);
        });
      }
    }

    _maybeStartColorSensorMode(port, device, mode) {
      if (device?.type !== "color" || ![0, 1, 5].includes(mode) ||
          device.attachmentId !== this._devices[port]?.attachmentId) return;
      const metadata = device.modeMetadata?.[mode];
      const informationTypes = mode === 0
        ? [0, 1, 3, 4, 5, LWP3.MODE_VALUE_FORMAT]
        : [0, 1, 3, 4, LWP3.MODE_VALUE_FORMAT];
      const requests = informationTypes.map(type => this._modeInfoRequests[port]?.[`${mode}:${type}`]);
      const metadataComplete = requests.every(request => request &&
        request.attachmentId === device.attachmentId && request.status !== "pending");
      const portInformation = device.portInformation;
      if (portInformation?.status === "received" &&
          (portInformation.inputModes & (1 << mode)) === 0) {
        device.colorModes.verifiedModes[mode] = false;
        return;
      }
      if (!metadataComplete) {
        return;
      }
      const format = metadata?.format;
      const rawRange = metadata?.rawRange;
      const siRange = metadata?.siRange;
      const verified = mode === 0
        ? metadata?.name === "COLOR" && format?.status === "verified" &&
          format.dataSets === 1 && format.dataType === 0 && format.decimals === 0 &&
          Number.isFinite(rawRange?.min) && Number.isFinite(rawRange?.max) &&
          rawRange.min <= 0 && rawRange.max >= 10 &&
          Number.isFinite(siRange?.min) && Number.isFinite(siRange?.max) &&
          siRange.min <= 0 && siRange.max >= 10 &&
          metadata.symbol === "IDX" && metadata.mapping?.status === "received" &&
          metadata.mapping.supportsNull === true
        : mode === 1
          ? metadata?.name === "REFLT" && format?.status === "verified" &&
            format.dataSets === 1 && format.dataType === 0 &&
            format.decimals === 0 && Number.isFinite(rawRange?.min) &&
            Number.isFinite(rawRange?.max) && rawRange.min <= 0 && rawRange.max >= 100 &&
            Number.isFinite(siRange?.min) && Number.isFinite(siRange?.max) &&
            siRange.min <= 0 && siRange.max >= 100 && metadata.symbol === "PCT"
          : metadata?.name === "RGB I" && metadata?.symbol === "RAW" &&
            format?.status === "verified" && format.dataSets === 4 &&
            format.dataType === 1 && format.decimals === 0 &&
            Number.isFinite(rawRange?.min) && Number.isFinite(rawRange?.max) &&
            rawRange.min <= 0 && rawRange.max >= 1023 && rawRange.max <= 1024;
      if (!verified) {
        if (format?.status === "unsupported-format" || metadata?.name || metadata?.symbol || rawRange || siRange) {
          this._portValues[port] = {
            ...this._portValues[port],
            ...(mode === 5 ? {rawColorStatus: "unsupported-mode-format"} : {}),
            colorModeMetadata: {
              ...(this._portValues[port]?.colorModeMetadata || {}),
              [mode]: metadata,
            },
          };
        }
        device.colorModes.verifiedModes[mode] = false;
        this._maybeConfigureColorNotifications(port, device);
        return;
      }
      this._portValues[port] = {
        ...this._portValues[port],
        ...(mode === 5 ? {rawColorStatus: "available"} : {}),
        colorModeMetadata: {
          ...(this._portValues[port]?.colorModeMetadata || {}),
          [mode]: metadata,
        },
      };
      device.colorModes.verifiedModes[mode] = true;
      this._maybeConfigureColorNotifications(port, device);
    }

    _maybeConfigureColorNotifications(port, device) {
      const state = device?.colorModes;
      if (!state || state.initialSetupStarted ||
          this._devices[port]?.attachmentId !== state.attachmentId ||
          !state.metadataSettledModes[0] || !state.portInformationSettled) return;
      if (!state.verifiedModes[0]) {
        state.switchState = "color-mode-unavailable";
        state.combinedStatus = "color-mode-unavailable";
        return;
      }
      const inputModes = device.portInformation?.status === "received"
        ? device.portInformation.inputModes
        : null;
      const supportsMode = mode => state.verifiedModes[mode] === true &&
        (inputModes === null || Boolean(inputModes & (1 << mode)));
      const combinations = device.possibleModeCombinations;
      const findCombination = modes => Array.isArray(combinations)
        ? combinations.findIndex(mask => modes.every(mode => mask & (1 << mode)))
        : -1;
      const candidates = [
        {modes: [0, 1, 5], metadata: [1, 5]},
        {modes: [0, 1], metadata: [1]},
      ].map(candidate => ({...candidate, comboIndex: findCombination(candidate.modes)}))
        .filter(candidate => candidate.comboIndex >= 0);
      const inputSupportsMode = mode => inputModes === null ||
        Boolean(inputModes & (1 << mode));
      const preferredCandidate = candidates[0];
      const preferredMetadataPending = preferredCandidate &&
        preferredCandidate.modes.every(inputSupportsMode) &&
        preferredCandidate.metadata.some(mode => !state.metadataSettledModes[mode]);
      if (preferredMetadataPending) return;
      const verifiedCandidates = candidates.filter(item =>
        item.metadata.every(mode => state.metadataSettledModes[mode]) &&
        item.modes.every(supportsMode));
      const waitingForCombinedMetadata = candidates.some(item =>
        item.metadata.some(mode => !state.metadataSettledModes[mode]));
      const candidate = verifiedCandidates.find(item =>
        !(state.combinedAttemptedCandidates || []).includes(
          `${item.comboIndex}:${item.modes.join(",")}`
        ));
      const modes = candidate?.modes || [];
      const comboIndex = candidate?.comboIndex ?? -1;
      if (!candidate && waitingForCombinedMetadata) return;
      state.initialSetupStarted = true;
      if (modes.length) {
        state.combinedStatus = "configuring";
        state.switchState = "configuring-combined-notifications";
        state.combinedModeIndex = comboIndex;
        state.combinedModes = modes;
        this._sensorModeGenerations[port] = (this._sensorModeGenerations[port] || 0) + 1;
        this._invalidatePortMeasurements(port);
        state.combinedSetup = {
          stage: "locking",
          comboIndex,
          modes,
          attemptKey: `${comboIndex}:${modes.join(",")}`,
          entries: modes.flatMap(mode => Array.from(
            {length: device.modeMetadata[mode].format.dataSets},
            (_, dataSet) => (mode << 4) | dataSet
          )),
          locked: false,
          ackWaiter: null,
          awaitingMode: null,
          singleModeWaiter: null,
        };
        this._configureCombinedColorMode(port, state, state.combinedSetup)
          .catch(error => this._failCombinedColorMode(port, state, state.combinedSetup, error));
        return;
      }
      state.activeModes = [0];
      state.activeMode = 0;
      state.switchState = "configuring-color-notification";
      state.combinedStatus = verifiedCandidates.length
        ? "all-advertised-combinations-failed"
        : Array.isArray(combinations)
          ? "no-supported-combination"
          : "combination-information-unavailable";
      this._setInputMode(port, 0, LWP3.PORT_VALUE_DELTA, {waitForAck: true})
        .then(() => {
          if (this._devices[port]?.attachmentId !== state.attachmentId) return;
          state.switchState = "awaiting-sample";
          this._portValues[port] = {
            ...this._portValues[port],
            colorMode: 0,
            colorModeStatus: state.switchState,
            combinedColorStatus: state.combinedStatus,
          };
        })
        .catch(error => {
          if (this._devices[port]?.attachmentId !== state.attachmentId) return;
          state.switchState = "setup-failed";
          state.combinedStatus = "single-mode-setup-failed";
          this._recordCommunicationError(error);
        });
    }

    async _configureCombinedColorMode(port, state, setup) {
      const portId = port === "A" ? 0 : 1;
      const isCurrent = () => this._devices[port]?.attachmentId === state.attachmentId &&
        state.combinedSetup === setup;
      const lockAck = this._waitForCombinedFormatAck(port, state, setup, "lock", pointer => pointer === 0);
      setup.locked = true;
      await this._send([5, 0, LWP3.PORT_INPUT_FORMAT_SETUP_COMBINED, portId, 0x02]);
      await lockAck;
      if (!isCurrent()) throw new Error("color sensor changed during combined setup");
      for (const mode of setup.modes) {
        await this._sendCombinedSingleMode(port, mode, state, setup);
        if (!isCurrent()) throw new Error("color sensor changed during combined setup");
      }
      setup.stage = "setting";
      const setMessage = [
        6 + setup.entries.length, 0, LWP3.PORT_INPUT_FORMAT_SETUP_COMBINED,
        portId, 0x01, setup.comboIndex, ...setup.entries,
      ];
      await this._send(setMessage);
      if (!isCurrent()) throw new Error("color sensor changed during combined setup");
      setup.stage = "unlocking";
      const expectedPointer = (1 << setup.entries.length) - 1;
      const unlockAck = this._waitForCombinedFormatAck(
        port, state, setup, "unlock",
        (pointer, index, multiUpdate) => pointer === expectedPointer &&
          index === setup.comboIndex && multiUpdate
      );
      await this._send([5, 0, LWP3.PORT_INPUT_FORMAT_SETUP_COMBINED, portId, 0x03]);
      setup.locked = false;
      await unlockAck;
      if (!isCurrent()) throw new Error("color sensor changed during combined setup");
      setup.stage = "ready";
      state.activeModes = [...setup.modes];
      state.activeMode = null;
      state.combinedStatus = "ready";
      state.switchState = "awaiting-sample";
      this._portModes[port] = null;
      this._beginNotificationStream(port, this._devices[port], [...setup.modes]);
      this._portValues[port] = {
        ...this._portValues[port],
        colorMode: null,
        colorModeStatus: state.switchState,
        combinedColorStatus: "ready",
      };
    }

    async _failCombinedColorMode(port, state, setup, error) {
      if (setup?.ackWaiter?.timer) clearTimeout(setup.ackWaiter.timer);
      if (setup?.singleModeWaiter?.timer) clearTimeout(setup.singleModeWaiter.timer);
      if (setup) {
        setup.ackWaiter = null;
        setup.singleModeWaiter = null;
      }
      let recoveryError = null;
      if ((setup?.locked || setup?.stage === "unlocking") &&
          this._devices[port]?.attachmentId === state.attachmentId) {
        try {
          await this._send([
            5, 0, LWP3.PORT_INPUT_FORMAT_SETUP_COMBINED,
            port === "A" ? 0 : 1, 0x04,
          ]);
          setup.locked = false;
        } catch (unlockError) {
          recoveryError = unlockError;
        }
      }
      if (this._devices[port]?.attachmentId !== state.attachmentId) return;
      if (recoveryError) {
        state.combinedStatus = "recovery-failed";
        state.switchState = "recovery-failed";
        state.combinedError = recoveryError.message || String(recoveryError);
        state.combinedSetup = null;
        this._portModes[port] = null;
        this._invalidatePortMeasurements(port);
        this._recordCommunicationError(error);
        this._recordCommunicationError(recoveryError);
        return;
      }
      state.combinedStatus = "combined-setup-failed";
      state.combinedError = error?.message || String(error);
      state.combinedAttemptedCandidates = [
        ...(state.combinedAttemptedCandidates || []),
        ...(setup?.attemptKey ? [setup.attemptKey] : []),
      ];
      state.combinedSetup = null;
      state.activeModes = [0];
      state.activeMode = 0;
      this._portModes[port] = null;
      await this._setInputMode(port, 0, LWP3.PORT_VALUE_DELTA, {waitForAck: true, force: true})
        .then(() => {
          if (this._devices[port]?.attachmentId === state.attachmentId) {
            state.switchState = "awaiting-sample";
            this._portValues[port] = {
              ...this._portValues[port],
              colorMode: 0,
              colorModeStatus: state.switchState,
              combinedColorStatus: state.combinedStatus,
            };
            state.initialSetupStarted = false;
            this._maybeConfigureColorNotifications(port, this._devices[port]);
          }
        })
        .catch(restoreError => {
          state.switchState = "recovery-failed";
          state.combinedStatus = "recovery-failed";
          state.combinedError = restoreError.message || String(restoreError);
          this._portModes[port] = null;
          this._invalidatePortMeasurements(port);
          this._recordCommunicationError(restoreError);
        });
      this._recordCommunicationError(error);
    }

    _discoverForceSensorMode(port, device) {
      if (!device || device.type !== "force") return;
      device.modeMetadata = device.modeMetadata || {};
      device.forceModeStatus = "reading-mode-metadata";
      for (const informationType of [0, 1, 2, 3, 4, 5, LWP3.MODE_VALUE_FORMAT]) {
        this._requestDistanceModeMetadata(port, 0, informationType, device)
          .catch((error) => this._recordCommunicationError(error));
      }
    }

    _maybeStartForceSensorMode(port, device) {
      if (device?.type !== "force" || device.attachmentId !== this._devices[port]?.attachmentId) return;
      const informationTypes = [0, 1, 2, 3, 4, 5, LWP3.MODE_VALUE_FORMAT];
      const requests = informationTypes.map(type => this._modeInfoRequests[port]?.[`0:${type}`]);
      if (!requests.every(request => request && request.attachmentId === device.attachmentId && request.status !== "pending")) return;
      const metadata = device.modeMetadata?.[0];
      const format = metadata?.format;
      if (metadata?.name !== "FORCE" || format?.status !== "verified" ||
          format.dataSets !== 1 || format.dataType !== 0 ||
          !Number.isFinite(metadata.rawRange?.min) || metadata.rawRange.min > 0 ||
          !Number.isFinite(metadata.rawRange?.max) || metadata.rawRange.max < 100 ||
          !Number.isFinite(metadata.pctRange?.min) || metadata.pctRange.min > 0 ||
          !Number.isFinite(metadata.pctRange?.max) || metadata.pctRange.max < 100 ||
          !Number.isFinite(metadata.siRange?.min) || metadata.siRange.min > 0 ||
          !Number.isFinite(metadata.siRange?.max) || metadata.siRange.max < 10 ||
          metadata.symbol !== "N") {
        device.forceModeStatus = "unsupported-mode-format";
        return;
      }
      if (device.forceModeSetupStarted) return;
      device.forceModeSetupStarted = true;
      device.forceModeStatus = "configuring";
      this._setInputMode(port, 0, LWP3.PORT_VALUE_DELTA, {waitForAck: true})
        .then(() => {
          if (this._devices[port]?.attachmentId === device.attachmentId) {
            device.forceModeStatus = "ready";
            device.forceModeRetryCount = 0;
            if (device.forceModeRetryTimer) clearTimeout(device.forceModeRetryTimer);
            device.forceModeRetryTimer = null;
          }
        })
        .catch(error => {
          if (this._devices[port]?.attachmentId !== device.attachmentId) return;
          device.forceModeSetupStarted = false;
          device.forceModeStatus = "setup-failed";
          const retries = Number(device.forceModeRetryCount) || 0;
          if (retries < 2 && !device.forceModeRetryTimer) {
            device.forceModeRetryCount = retries + 1;
            const delay = Math.min(2000, 250 * (2 ** retries));
            device.forceModeRetryTimer = setTimeout(() => {
              device.forceModeRetryTimer = null;
              if (this._devices[port]?.attachmentId === device.attachmentId) {
                this._maybeStartForceSensorMode(port, device);
              }
            }, delay);
          }
          this._recordCommunicationError(error);
        });
    }

    _requestDistanceModeMetadata(port, mode, informationType, device) {
      const key = `${mode}:${informationType}`;
      const attachmentId = device.attachmentId;
      if (!this._modeInfoRequests[port]) this._modeInfoRequests[port] = {};
      const existing = this._modeInfoRequests[port][key];
      if (existing && existing.attachmentId === attachmentId && existing.status === "pending") {
        return existing.responsePromise;
      }
      const metadata = (device.modeMetadata || (device.modeMetadata = {}))[mode] ||
        (device.modeMetadata[mode] = {});
      const cachedValue = informationType === 0 ? metadata.name :
        informationType === LWP3.MODE_VALUE_FORMAT ? metadata.format :
          informationType === 1 ? metadata.rawRange :
            informationType === 2 ? metadata.pctRange :
              informationType === 3 ? metadata.siRange :
                informationType === 4 ? metadata.symbol :
                  informationType === 5 ? metadata.mapping : null;
      if (cachedValue !== null && typeof cachedValue !== "undefined") return Promise.resolve(cachedValue);
      let resolveResponse;
      let rejectResponse;
      const request = {mode, informationType, attachmentId, requestedAt: Date.now(), status: "pending"};
      request.responsePromise = new Promise((resolve, reject) => {
        resolveResponse = resolve;
        rejectResponse = reject;
      });
      request.responsePromise.catch(() => {});
      request.resolveResponse = resolveResponse;
      request.rejectResponse = rejectResponse;
      this._modeInfoRequests[port][key] = request;
      request.timeout = setTimeout(() => {
        if (this._devices[port]?.attachmentId !== attachmentId || request.status !== "pending") return;
        request.status = "timeout";
        const current = this._devices[port];
        if (current?.attachmentId === attachmentId) {
          current.modeSetupStatus = `mode-info-${informationType}-timeout`;
          if (current.type === "distance") current.distanceModeStatus = current.modeSetupStatus;
          this._portValues[port] = {
            ...this._portValues[port],
            modeSetupStatus: current.modeSetupStatus,
            ...(current.type === "distance" ? {
              distanceModeStatus: current.distanceModeStatus,
              quality: "mode-metadata-timeout",
            } : {}),
          };
        }
        request.rejectResponse(new Error(`LWP3 sensor mode ${mode} metadata ${informationType} timed out on port ${port}`));
      }, 900);
      this._send([
        6,
        0,
        LWP3.PORT_MODE_INFORMATION_REQUEST,
        port === "A" ? 0 : 1,
        mode,
        informationType,
      ]).catch((error) => {
        if (this._modeInfoRequests[port]?.[key] === request) {
          request.status = "write-failed";
          request.rejectResponse(error);
          this._devices[port].modeSetupStatus = "mode-info-write-failed";
          if (this._devices[port].type === "distance") this._devices[port].distanceModeStatus = "mode-info-write-failed";
          this._portValues[port] = {
            ...this._portValues[port],
            modeSetupStatus: "mode-info-write-failed",
            ...(this._devices[port].type === "distance" ? {
              distanceModeStatus: "mode-info-write-failed",
              quality: "mode-metadata-write-failed",
            } : {}),
          };
        }
        this._recordCommunicationError(error);
      });
      return request.responsePromise;
    }

    _maybeStartDistanceSensorMode(port, device, mode) {
      if (!device || device.type !== "distance" || device.attachmentId !== this._devices[port]?.attachmentId) return;
      if (device.distanceModeConfiguring || this._portModes[port] === mode) return;
      const metadata = device.modeMetadata?.[mode];
      const requests = [0, LWP3.MODE_VALUE_FORMAT, 3, 4].map(type =>
        this._modeInfoRequests[port]?.[`${mode}:${type}`]
      );
      const metadataComplete = requests.every(request => request &&
        request.attachmentId === device.attachmentId && request.status !== "pending");
      if (!metadataComplete) {
        device.distanceModeStatus = "reading-mode-metadata";
        this._portValues[port] = {
          ...this._portValues[port],
          distanceModeStatus: device.distanceModeStatus,
          distanceModeMetadata: metadata || null,
          quality: "pending-mode-metadata",
        };
        return;
      }
      const format = metadata?.format;
      const supportedUnit = ["mm", "cm", "m"].includes(String(metadata?.symbol || "").toLowerCase());
      const expectedName = mode === 0 ? "DISTL" : mode === 1 ? "DISTS" : null;
      const rangeKnown = Number.isFinite(metadata?.siRange?.min) && Number.isFinite(metadata?.siRange?.max);
      const supportedFormat = format?.status === "verified" && format.dataSets === 1 &&
        [0, 1, 2, 3].includes(format.dataType) && supportedUnit && rangeKnown &&
        metadata?.name === expectedName;
      if (!supportedFormat) {
        if (format?.status === "unsupported-format" || (metadata?.symbol && !supportedUnit)) {
          device.distanceModeStatus = "unsupported-value-format-or-unit";
          this._portValues[port] = {
            ...this._portValues[port],
            distanceModeStatus: device.distanceModeStatus,
            distanceModeMetadata: metadata,
            quality: "unsupported-mode-format",
          };
        }
        return;
      }
      device.distanceModeConfiguring = true;
      device.distanceModeStatus = "configuring";
      this._portValues[port] = {
        ...this._portValues[port],
        distanceModeStatus: "configuring",
        distanceModeMetadata: metadata,
      };
      this._setInputMode(port, mode, LWP3.DISTANCE_DELTA).then(() => {
        if (this._devices[port]?.attachmentId !== device.attachmentId) return;
        device.distanceModeConfiguring = false;
        device.distanceModeStatus = "awaiting-input-format-ack";
        this._portValues[port] = {
          ...this._portValues[port],
          distanceModeStatus: device.distanceModeStatus,
          inputMode: mode,
          inputDelta: LWP3.DISTANCE_DELTA,
        };
      }).catch((error) => {
        device.distanceModeConfiguring = false;
        device.distanceModeStatus = "input-format-write-failed";
        this._portValues[port] = {
          ...this._portValues[port],
          distanceModeStatus: device.distanceModeStatus,
          quality: "input-format-write-failed",
        };
        this._recordCommunicationError(error);
      });
    }

    _discoverMotorPositionModes(port, attachedDevice) {
      const previous = this._motorPositionModes[port];
      if (previous && previous.timeout) clearTimeout(previous.timeout);
      const state = {
        attachmentId: attachedDevice.attachmentId,
        modeInfo: null,
        inputModes: 0,
        capabilities: 0,
        posSingleAcknowledged: false,
        modeMetadata: {},
        possibleModeCombinations: null,
        combinationInformationStatus: "not-requested",
        combinedRequested: false,
        combinedModes: [],
        combinedEntries: [],
        positionStreamMode: "apos-single",
        aposStatus: "checking-modes",
        combinedStatus: "checking-device-capabilities",
        combinedAttemptCount: 0,
        combinedRetryBlocked: false,
        combinedAttemptedCandidates: [],
        timeout: null,
      };
      this._motorPositionModes[port] = state;
      this._portInfoRequests[port] = {
        1: { status: "pending", attachmentId: attachedDevice.attachmentId },
      };
      state.timeout = setTimeout(() => {
        if (
          this._devices[port]?.attachmentId !== state.attachmentId ||
          this._motorPositionModes[port] !== state
        )
          return;
        const request = this._portInfoRequests[port]?.[1];
        if (request && request.status === "pending") {
          request.status = "timeout";
          state.aposStatus = "mode-info-timeout";
          this._updateMotorPositionDiagnostics(port, state);
        }
      }, 900);
      const portId = port === "A" ? 0 : 1;
      this._send([5, 0, LWP3.PORT_INFORMATION_REQUEST, portId, 0x01]).catch(
        (error) => {
          const request = this._portInfoRequests[port]?.[1];
          if (request && request.attachmentId === state.attachmentId) {
            request.status = "write-failed";
            state.aposStatus = "mode-info-write-failed";
            this._updateMotorPositionDiagnostics(port, state);
          }
          this._recordCommunicationError(error);
        }
      );
      this._updateMotorPositionDiagnostics(port, state);
    }

    _updateMotorPositionDiagnostics(port, state) {
      if (
        !this._portValues[port] ||
        this._devices[port]?.attachmentId !== state.attachmentId
      )
        return;
      const update = {
        motorModeInfoStatus: state.modeInfo ? "received" : "pending",
        supportedInputModes: state.modeInfo ? state.inputModes : null,
        inputCapabilities: state.modeInfo ? state.capabilities : null,
        positionStreamMode: state.positionStreamMode,
        absolutePositionStatus: state.aposStatus,
        combinedPositionStatus: state.combinedStatus,
        absolutePositionAvailable: Boolean(
          typeof this._portValues[port].absolutePosition === "number"
        ),
      };
      this._portValues[port] = { ...this._portValues[port], ...update };
      this._devices[port] = { ...this._devices[port], ...update };
    }

    _requestMotorModeMetadata(port, mode, informationType, state) {
      const attachmentId = state.attachmentId;
      const key = `${mode}:${informationType}`;
      if (!this._modeInfoRequests[port]) this._modeInfoRequests[port] = {};
      const request = {
        mode,
        informationType,
        status: "pending",
        attachmentId,
      };
      this._modeInfoRequests[port][key] = request;
      request.timeout = setTimeout(() => {
        if (
          this._devices[port]?.attachmentId !== attachmentId ||
          this._motorPositionModes[port] !== state
        )
          return;
        if (request.status === "pending") {
          request.status = "timeout";
          if (mode === 3 && state.aposStatus === "reading-mode-3-metadata") {
            state.aposStatus = `mode-${mode}-info-timeout`;
          }
          this._maybeConfigureCombinedPositionMode(port, state);
          this._updateMotorPositionDiagnostics(port, state);
        }
      }, 900);
      const portId = port === "A" ? 0 : 1;
      // The protocol defines variable-length mode names. Do not require their
      // padded maximum; only the format, SI range, and unit have fixed lengths.
      this._send([
        6,
        0,
        LWP3.PORT_MODE_INFORMATION_REQUEST,
        portId,
        mode,
        informationType,
      ]).catch((error) => {
        if (this._modeInfoRequests[port]?.[key] === request) {
          request.status = "write-failed";
          if (mode === 3) state.aposStatus = `mode-${mode}-info-write-failed`;
          else state.combinedStatus = `mode-${mode}-info-write-failed`;
          this._maybeConfigureCombinedPositionMode(port, state);
          this._updateMotorPositionDiagnostics(port, state);
        }
        this._recordCommunicationError(error);
      });
    }

    _handlePortInformation(message) {
      if (message.length < 5) return;
      const port = message[3] === 0 ? "A" : message[3] === 1 ? "B" : null;
      if (!port || !this._devices[port]) return;
      const informationType = message[4];
      const device = this._devices[port];
      const request = this._portInfoRequests[port]?.[informationType];
      if (
        !request ||
        request.status !== "pending" ||
        request.attachmentId !== device.attachmentId
      )
        return;
      if (informationType === 1) {
        if (message.length !== 11) {
          if (request.timeout) clearTimeout(request.timeout);
          request.status = "malformed-response";
          request.receivedAt = Date.now();
          if (device.type === "color") {
            device.portInformation = {
              status: request.status,
              requestedAt: request.requestedAt || null,
              receivedAt: request.receivedAt,
              rawLength: message.length,
            };
            this._portValues[port] = {
              ...this._portValues[port],
              portInformation: {...device.portInformation},
            };
            for (const mode of [0, 1, 5]) {
              this._maybeStartColorSensorMode(port, device, mode);
            }
          }
          this._recordCommunicationError(
            `LWP3 port mode information response length ${message.length} on port ${port}`
          );
          return;
        }
        if (device.type === "color") {
          if (request.timeout) clearTimeout(request.timeout);
          request.status = "received";
          request.receivedAt = Date.now();
          const portInformation = {
            status: "received",
            requestedAt: request.requestedAt || null,
            receivedAt: request.receivedAt,
            informationType,
            capabilities: message[5],
            modeCount: message[6],
            inputModes: message[7] | (message[8] << 8),
            outputModes: message[9] | (message[10] << 8),
          };
          device.portInformation = portInformation;
          this._portValues[port] = {
            ...this._portValues[port],
            portInformation: {...portInformation},
          };
          for (const mode of [0, 1, 5]) {
            this._maybeStartColorSensorMode(port, device, mode);
          }
          return;
        }
        const state = this._motorPositionModes[port];
        if (!state || state.attachmentId !== device.attachmentId)
          return;
        clearTimeout(state.timeout);
        state.timeout = null;
        request.status = "received";
        state.capabilities = message[5];
        state.modeCount = message[6];
        state.inputModes = message[7] | (message[8] << 8);
        state.outputModes = message[9] | (message[10] << 8);
        state.modeInfo = {
          capabilities: state.capabilities,
          modeCount: state.modeCount,
          inputModes: state.inputModes,
          outputModes: state.outputModes,
          receivedAt: Date.now(),
        };
        this._updateMotorPositionDiagnostics(port, state);
        if ((state.inputModes & (1 << 3)) === 0) {
          state.aposStatus = "mode-3-unavailable";
          this._updateMotorPositionDiagnostics(port, state);
          return;
        }
        state.aposStatus = "reading-mode-3-metadata";
        state.combinedRequested = (state.capabilities & 0x04) !== 0;
        state.combinedStatus = state.combinedRequested
          ? "reading-combination-metadata"
          : "not-combinable";
        const modesToInspect = state.combinedRequested ? [1, 2, 3] : [3];
        for (const mode of modesToInspect) {
          if ((state.inputModes & (1 << mode)) === 0) continue;
          for (const informationType of [0, LWP3.MODE_VALUE_FORMAT, 3, 4]) {
            this._requestMotorModeMetadata(port, mode, informationType, state);
          }
        }
        if (state.combinedRequested) this._requestMotorModeCombinations(port, state);
        else this._updateMotorPositionDiagnostics(port, state);
        return;
      }
      if (informationType === 2) {
        if (
          message.length < 7 ||
          message.length > 21 ||
          (message.length - 5) % 2 !== 0
        ) {
          if (request.timeout) clearTimeout(request.timeout);
          request.status = "malformed-response";
          const motorState = this._motorPositionModes[port];
          if (motorState?.attachmentId === device.attachmentId) {
            motorState.combinationInformationStatus = "malformed-response";
            this._maybeConfigureCombinedPositionMode(port, motorState);
          }
          this._recordCommunicationError(
            `LWP3 mode-combination response length ${message.length} on port ${port}`
          );
          return;
        }
        if (request.timeout) clearTimeout(request.timeout);
        request.status = "received";
        request.receivedAt = Date.now();
        const combinations = [];
        for (let offset = 5; offset + 1 < message.length; offset += 2) {
          const mask = message[offset] | (message[offset + 1] << 8);
          if (mask === 0) break;
          combinations.push(mask);
        }
        if (device.type === "color") {
          device.possibleModeCombinations = combinations;
          device.colorModes.portInformationSettled = true;
          device.colorModes.combinationInformation = {
            status: "received",
            combinations: [...combinations],
            receivedAt: Date.now(),
          };
          this._maybeConfigureColorNotifications(port, device);
          return;
        }
        const state = this._motorPositionModes[port];
        if (!state || state.attachmentId !== this._devices[port].attachmentId)
          return;
        if (state.comboTimeout) clearTimeout(state.comboTimeout);
        state.comboTimeout = null;
        state.possibleModeCombinations = combinations;
        state.combinedStatus = "combinations-received";
        state.combinationInformationStatus = "received";
        this._updateMotorPositionDiagnostics(port, state);
        this._maybeConfigureCombinedPositionMode(port, state);
      }
    }

    _requestMotorModeCombinations(port, state) {
      if (!state || !state.combinedRequested || state.attachmentId !== this._devices[port]?.attachmentId) return;
      if (!this._portInfoRequests[port]) this._portInfoRequests[port] = {};
      const request = {
        informationType: 2,
        attachmentId: state.attachmentId,
        requestedAt: Date.now(),
        status: "pending",
      };
      this._portInfoRequests[port][2] = request;
      state.combinationInformationStatus = "pending";
      request.timeout = setTimeout(() => {
        if (this._devices[port]?.attachmentId !== request.attachmentId || request.status !== "pending") return;
        request.status = "timeout";
        state.combinationInformationStatus = "timeout";
        state.possibleModeCombinations = null;
        this._maybeConfigureCombinedPositionMode(port, state);
      }, 900);
      const portId = port === "A" ? 0 : 1;
      this._send([5, 0, LWP3.PORT_INFORMATION_REQUEST, portId, 2]).catch(error => {
        if (this._devices[port]?.attachmentId !== request.attachmentId || request.status !== "pending") return;
        clearTimeout(request.timeout);
        request.status = "write-failed";
        request.error = error?.message || String(error);
        state.combinationInformationStatus = "write-failed";
        this._maybeConfigureCombinedPositionMode(port, state);
        this._recordCommunicationError(error);
      });
    }

    _handlePortModeInformation(message) {
      if (message.length < 6) {
        this._recordCommunicationError(
          "truncated LWP3 Port Mode Information response"
        );
        return;
      }
      const port = message[3] === 0 ? "A" : message[3] === 1 ? "B" : null;
      if (!port || !this._devices[port]) return;
      const mode = message[4];
      const informationType = message[5];
      const request =
        this._modeInfoRequests[port]?.[`${mode}:${informationType}`];
      if (
        !request ||
        request.status !== "pending" ||
        request.attachmentId !== this._devices[port].attachmentId
      )
        return;
      if (request.timeout) clearTimeout(request.timeout);
      request.receivedAt = Date.now();
      const state = this._motorPositionModes[port];
      const device = this._devices[port];
      const metadata =
        state && state.attachmentId === this._devices[port].attachmentId
          ? state.modeMetadata[mode] || (state.modeMetadata[mode] = {})
          : device.type === "distance" || device.type === "color" || device.type === "force"
            ? (device.modeMetadata || (device.modeMetadata = {}))[mode] ||
              (device.modeMetadata[mode] = {})
          : null;
      if (informationType === 0) {
        request.status = "received";
        const name = String.fromCharCode(...message.slice(6)).replace(
          /\0+$/,
          ""
        );
        if (metadata) metadata.name = name;
        request.resolveResponse?.(name);
        if (device.type === "distance") {
          device.distanceModeName = name;
          this._portValues[port] = {
            ...this._portValues[port],
            distanceModeName: name,
            distanceModeMetadata: metadata,
          };
          this._maybeStartDistanceSensorMode(port, device, mode);
          return;
        }
        if (device.type === "color") {
          this._maybeStartColorSensorMode(port, device, mode);
          return;
        }
        if (device.type === "force") {
          this._maybeStartForceSensorMode(port, device);
          return;
        }
        if (state && mode === 3 && name !== "APOS") {
          state.aposStatus = "mode-3-not-apos";
          this._updateMotorPositionDiagnostics(port, state);
          return;
        }
        this._maybeStartAposMode(port, state);
        this._maybeConfigureCombinedPositionMode(port, state);
        return;
      }
      if ([LWP3.MODE_RAW_RANGE, LWP3.MODE_PCT_RANGE, LWP3.MODE_SI_RANGE].includes(informationType)) {
        if (message.length !== 14) {
          request.status = "malformed-response";
          request.rejectResponse?.(new Error(`Malformed LWP3 mode range response on port ${port}`));
          if (device.type === "distance") this._maybeStartDistanceSensorMode(port, device, mode);
          else if (device.type === "color") this._maybeStartColorSensorMode(port, device, mode);
          else if (device.type === "force") this._maybeStartForceSensorMode(port, device);
          return;
        }
        const view = new DataView(message.buffer, message.byteOffset + 6, 8);
        const range = {
          min: view.getFloat32(0, true),
          max: view.getFloat32(4, true),
        };
        const field = informationType === LWP3.MODE_RAW_RANGE ? "rawRange" :
          informationType === LWP3.MODE_PCT_RANGE ? "pctRange" : "siRange";
        request.status =
          Number.isFinite(range.min) && Number.isFinite(range.max)
            ? "received"
            : "malformed-response";
        if (metadata && request.status === "received") metadata[field] = range;
        if (request.status === "received") request.resolveResponse?.(range);
        else request.rejectResponse?.(new Error(`Malformed LWP3 mode range response on port ${port}`));
        if (device.type === "distance") {
          this._portValues[port] = {
            ...this._portValues[port],
            distanceModeMetadata: metadata,
          };
          this._maybeStartDistanceSensorMode(port, device, mode);
          return;
        }
        if (device.type === "color") {
          this._maybeStartColorSensorMode(port, device, mode);
          return;
        }
        if (device.type === "force") {
          this._maybeStartForceSensorMode(port, device);
          return;
        }
        this._maybeStartAposMode(port, state);
        this._maybeConfigureCombinedPositionMode(port, state);
        return;
      }
      if (informationType === 4) {
        if (message.length < 7 || message.length > 11) {
          request.status = "malformed-response";
          request.rejectResponse?.(new Error(`Malformed LWP3 mode symbol response on port ${port}`));
          if (device.type === "distance") this._maybeStartDistanceSensorMode(port, device, mode);
          else if (device.type === "color") this._maybeStartColorSensorMode(port, device, mode);
          else if (device.type === "force") this._maybeStartForceSensorMode(port, device);
          return;
        }
        request.status = "received";
        const symbol = String.fromCharCode(...message.slice(6)).replace(/\0+$/, "");
        if (metadata) metadata.symbol = symbol;
        request.resolveResponse?.(symbol);
        if (device.type === "distance") {
          this._portValues[port] = {
            ...this._portValues[port],
            distanceModeMetadata: metadata,
          };
          this._maybeStartDistanceSensorMode(port, device, mode);
          return;
        }
        if (device.type === "color") {
          this._maybeStartColorSensorMode(port, device, mode);
          return;
        }
        if (device.type === "force") {
          this._maybeStartForceSensorMode(port, device);
          return;
        }
        this._maybeStartAposMode(port, state);
        this._maybeConfigureCombinedPositionMode(port, state);
        return;
      }
      if (informationType === LWP3.MODE_MAPPING) {
        if (message.length !== 8) {
          request.status = "malformed-response";
          request.rejectResponse?.(new Error(`Malformed LWP3 mode mapping response on port ${port}`));
          if (device.type === "color") this._maybeStartColorSensorMode(port, device, mode);
          else if (device.type === "force") this._maybeStartForceSensorMode(port, device);
          return;
        }
        const inputMapping = message[6];
        const outputMapping = message[7];
        const mapping = {
          input: inputMapping,
          output: outputMapping,
          supportsNull: Boolean(inputMapping & 0x80),
          supportsFunctional: Boolean(inputMapping & 0x40),
          absolute: Boolean(inputMapping & 0x10),
          relative: Boolean(inputMapping & 0x08),
          discrete: Boolean(inputMapping & 0x04),
          receivedAt: Date.now(),
          status: "received",
        };
        if (metadata) metadata.mapping = mapping;
        request.status = "received";
        request.resolveResponse?.(mapping);
        if (device.type === "color") this._maybeStartColorSensorMode(port, device, mode);
        else if (device.type === "force") this._maybeStartForceSensorMode(port, device);
        return;
      }
      if (informationType !== LWP3.MODE_VALUE_FORMAT || message.length !== 10) {
        request.status = "malformed-response";
        request.rejectResponse?.(new Error(`Malformed LWP3 mode ${mode} VALUE FORMAT response on port ${port}`));
        return;
      }
      const format = {
        mode,
        dataSets: message[6],
        dataType: message[7],
        figures: message[8],
        decimals: message[9],
        receivedAt: Date.now(),
      };
      const isSingleNumericFormat =
        format.dataSets === 1 && format.dataType >= 0 && format.dataType <= 3;
      const isColorRawFormat = device.type === "color" && mode === 5 &&
        format.dataSets === 4 && format.dataType === 1 && format.decimals === 0;
      const isColorScalarFormat = device.type === "color" && [0, 1].includes(mode) &&
        format.dataSets === 1 && format.dataType === 0 && format.decimals === 0;
      const isForceFormat = device.type === "force" && mode === 0 &&
        format.dataSets === 1 && [0, 1].includes(format.dataType);
      const isSupportedFormat = isColorRawFormat || isColorScalarFormat || isForceFormat || (
        isSingleNumericFormat &&
        (mode !== 2 || (format.dataSets === 1 && format.dataType === 2))
      );
      format.status = isSupportedFormat ? "verified" : "unsupported-format";
      if (metadata) metadata.format = format;
      if (mode === 2) this._modeValueFormats[port] = format;
      request.status = format.status;
      request.resolveResponse?.(format);
      if (mode === 2) {
        this._portValues[port] = {
          ...this._portValues[port],
          modeValueFormat: { ...format },
          modeValueFormatStatus: format.status,
          inputFormatStatus: isSingleNumericFormat
            ? "pending"
            : "unsupported-value-format",
        };
        this._devices[port] = {
          ...this._devices[port],
          modeValueFormat: { ...format },
          modeValueFormatStatus: format.status,
          inputFormatStatus: this._portValues[port].inputFormatStatus,
        };
      }
      if (mode === 2 && !isSingleNumericFormat) {
        const current = this._portValues[port];
        this._portValues[port] = {
          ...current,
          relativePosition: null,
          relativePositionReceivedAt: null,
          degreesCounted: null,
          speed: null,
          speedDerived: null,
          speedUnit: null,
          speedSource: null,
        };
      }
      if (state && mode === 3 && !isSingleNumericFormat) {
        state.aposStatus = "unsupported-mode-3-format";
        this._updateMotorPositionDiagnostics(port, state);
      }
      if (device.type === "distance") {
        device.modeValueFormat = {...format};
        device.distanceModeStatus = format.status === "verified"
          ? "mode-metadata-verified"
          : "unsupported-value-format";
        this._portValues[port] = {
          ...this._portValues[port],
          modeValueFormat: {...format},
          modeValueFormatStatus: format.status,
          distanceModeStatus: device.distanceModeStatus,
          distanceModeMetadata: metadata,
        };
        this._maybeStartDistanceSensorMode(port, device, mode);
        return;
      }
      if (device.type === "color") {
        this._portValues[port] = {
          ...this._portValues[port],
          colorModeMetadata: metadata,
          rawColorModeStatus: format.status,
        };
        this._maybeStartColorSensorMode(port, device, mode);
        return;
      }
      if (device.type === "force") {
        device.modeValueFormat = {...format};
        this._maybeStartForceSensorMode(port, device);
        return;
      }
      this._maybeStartAposMode(port, state);
      this._maybeConfigureCombinedPositionMode(port, state);
    }

    _maybeStartAposMode(port, state) {
      if (
        !state ||
        state.attachmentId !== this._devices[port].attachmentId ||
        // An on-demand POS operation deliberately pauses APOS. Late metadata
        // replies must not silently switch the same physical input back to
        // mode 3 while a POS read or reset is in progress.
        state.aposStatus === "paused-for-pos" ||
        state.aposStatus === "subscribing" ||
        state.aposStatus === "awaiting-sample" ||
        state.aposStatus === "ready"
      )
        return;
      const metadata = state.modeMetadata[3] || {};
      const format = metadata.format;
      const mode3Advertised = (state.inputModes & (1 << 3)) !== 0;
      const knownAngularMotor = [
        LWP3.DEVICE_SPIKE_MEDIUM_MOTOR,
        LWP3.DEVICE_SPIKE_LARGE_MOTOR,
        LWP3.DEVICE_SPIKE_SMALL_MOTOR,
      ].includes(this._devices[port]?.deviceType);
      const verified =
        knownAngularMotor &&
        mode3Advertised &&
        (!metadata.name || metadata.name === "APOS") &&
        (!metadata.symbol || metadata.symbol === "DEG") &&
        (!metadata.siRange ||
          (metadata.siRange.min < 0 && metadata.siRange.max > 0)) &&
        format &&
        format.status === "verified" &&
        format.dataSets === 1 &&
        format.dataType >= 0 &&
        format.dataType <= 3;
      if (!verified) {
        if (mode3Advertised && metadata.name && metadata.name !== "APOS")
          state.aposStatus = "mode-3-not-apos";
        else if (
          mode3Advertised &&
          metadata.symbol &&
          metadata.symbol !== "DEG"
        )
          state.aposStatus = "mode-3-unit-mismatch";
        else if (
          mode3Advertised &&
          metadata.siRange &&
          (metadata.siRange.min >= 0 || metadata.siRange.max <= 0)
        )
          state.aposStatus = "mode-3-range-mismatch";
        else if (mode3Advertised && format && format.status !== "verified") {
          state.aposStatus = "unsupported-mode-3-format";
        }
        this._updateMotorPositionDiagnostics(port, state);
        return;
      }
      state.aposStatus = "subscribing";
      state.positionStreamMode = "apos-single";
      this._portValues[port] = {
        ...this._portValues[port],
        position: null,
        relativePosition: null,
        relativePositionReceivedAt: null,
        degreesCounted: null,
        speed: null,
        speedDerived: null,
        speedUnit: null,
        speedSource: null,
        positionMode: "APOS",
      };
      this._updateMotorPositionDiagnostics(port, state);
      this._setInputMode(port, 3).catch((error) => {
        state.aposStatus = "subscription-write-failed";
        this._updateMotorPositionDiagnostics(port, state);
        this._recordCommunicationError(error);
      });
    }

    async _setInputMode(port, mode, requestedDelta = null, options = {}) {
      this._requirePort(port);
      const notificationEnabled = options.notificationEnabled !== false;
      if (!options.force &&
        this._portModes[port] === mode &&
        this._inputFormats[port]?.mode === mode &&
        this._inputFormats[port]?.status === "acknowledged" &&
        this._inputFormats[port]?.notificationEnabled === notificationEnabled
      ) return this._inputFormats[port].response;
      const portId = port === "A" ? 0 : 1;
      const delta = Number.isInteger(requestedDelta)
        ? requestedDelta
        : LWP3.PORT_VALUE_DELTA;
      // LWP3 §3.17: Delta=0 requests notifications at the fastest rate the
      // attached device makes available. Scratch and UI share this stream.
      const previousMode = this._portModes[port];
      const previousInputFormat = this._inputFormats[port]?.status === "acknowledged"
        ? this._inputFormats[port]
        : null;
      if (previousMode !== mode || previousInputFormat?.notificationEnabled !== notificationEnabled) {
        this._sensorModeGenerations[port] = (this._sensorModeGenerations[port] || 0) + 1;
        this._invalidatePortMeasurements(port);
        const stream = this._notificationStreams[port];
        if (stream && stream.attachmentId === this._devices[port]?.attachmentId) {
          stream.modeGeneration = this._sensorModeGenerations[port];
        }
      }
      const request = {
        mode,
        delta,
        notificationEnabled,
        previousMode,
        previousInputFormat,
        requestedAt: Date.now(),
        status: "pending",
      };
      let ackWaiter = null;
      let ackPromise = null;
      if (options.waitForAck) {
        ackPromise = new Promise((resolve, reject) => {
          ackWaiter = {
            request,
            resolve,
            reject,
            timer: setTimeout(() => {
              if (this._inputFormatWaiters[port] === ackWaiter) {
                delete this._inputFormatWaiters[port];
                if (this._inputFormats[port] === request) {
                  request.status = "timeout";
                  if (previousInputFormat) this._inputFormats[port] = previousInputFormat;
                  else delete this._inputFormats[port];
                  if (this._portValues[port]) {
                    this._portValues[port] = {
                      ...this._portValues[port],
                      requestedInputMode: null,
                      inputMode: previousInputFormat?.mode ?? null,
                      inputDelta: previousInputFormat?.delta ?? null,
                      notificationsEnabled: previousInputFormat?.notificationEnabled ?? null,
                      inputFormatResponse: previousInputFormat?.response || null,
                      inputFormatStatus: "timeout",
                    };
                  }
                  const stream = this._notificationStreams[port];
                  if (stream && previousMode !== undefined && stream.attachmentId === this._devices[port]?.attachmentId) {
                    stream.mode = previousMode;
                  }
                }
                reject(new Error(`LWP3 mode ${mode} acknowledgement timed out on port ${port}`));
              }
            }, 1200)
          };
          this._inputFormatWaiters[port] = ackWaiter;
        });
        ackPromise.catch(() => {});
      }
      // Keep the previous ACK-confirmed mode until 0x47 confirms this request.
      // Port Value 0x45 carries no mode number, so values are ignored while the
      // request is pending; unsolicited notifications resume after the ACK.
      this._inputFormats[port] = request;
      if (this._devices[port]?.type === "motor") {
        const positionState = this._motorPositionModes[port];
        if (positionState?.attachmentId === this._devices[port].attachmentId && !positionState.combinedSetup) {
          positionState.positionStreamMode = mode === 3 ? "apos-configuring" : "pos-configuring";
          if (mode === 3) positionState.aposStatus = "subscribing";
          this._updateMotorPositionDiagnostics(port, positionState);
        }
        this._portValues[port] = {
          ...this._portValues[port],
          receivedAt: null,
          absolutePosition: null,
          absolutePositionRaw: null,
          absolutePositionReceivedAt: null,
          absolutePositionAvailable: false,
          position: null,
          relativePosition: null,
          relativePositionReceivedAt: null,
          degreesCounted: null,
          speed: null,
          positionMode: mode === 3 ? "APOS" : "POS",
          requestedInputMode: mode,
          inputMode: Number.isInteger(previousMode) ? previousMode : null,
          inputFormatStatus: "pending"
        };
      }
      if (this._portValues[port]) {
        this._portValues[port] = {
          ...this._portValues[port],
          requestedInputMode: mode,
          inputMode: Number.isInteger(previousMode) ? previousMode : null,
          inputFormatStatus: "pending",
        };
      }
      try {
        await this._send([
          10,
          0,
          LWP3.PORT_INPUT_FORMAT_SETUP_SINGLE,
          portId,
          mode,
          delta,
          0,
          0,
          0,
          notificationEnabled ? 1 : 0,
        ]);
        if (ackPromise) return await ackPromise;
      } catch (error) {
        if (ackWaiter?.timer) clearTimeout(ackWaiter.timer);
        if (this._inputFormatWaiters[port] === ackWaiter) delete this._inputFormatWaiters[port];
        ackWaiter?.reject(error);
        if (this._inputFormats[port] === request) {
          request.status = "write-failed";
          if (previousInputFormat) this._inputFormats[port] = previousInputFormat;
          else delete this._inputFormats[port];
          if (this._portValues[port]) {
            this._portValues[port] = {
              ...this._portValues[port],
              requestedInputMode: null,
              inputMode: previousInputFormat?.mode ?? null,
              inputDelta: previousInputFormat?.delta ?? null,
              notificationsEnabled: previousInputFormat?.notificationEnabled ?? null,
              inputFormatResponse: previousInputFormat?.response || null,
              inputFormatStatus: request.status,
            };
          }
        }
        throw error;
      }
    }

    _handlePortInputFormat(message) {
      // LWP3 §3.23: 0x47 echoes port, mode, uint32 LE delta, and notify flag.
      if (message.length !== 10) {
        this._recordCommunicationError(
          "malformed LWP3 Port Input Format (Single) response"
        );
        return;
      }
      const port = message[3] === 0 ? "A" : message[3] === 1 ? "B" : null;
      if (!port || !this._devices[port]) return;
      const mode = message[4];
      const delta =
        message[5] |
        (message[6] << 8) |
        (message[7] << 16) |
        (message[8] << 24);
      const notificationEnabled = message[9] === 1;
      const request = this._inputFormats[port];
      if (!request || request.status !== "pending") return;
      const matchesRequest =
        request.mode === mode &&
        request.delta === delta &&
        request.notificationEnabled === notificationEnabled;
      const requestInitialValue = false;
      const status = matchesRequest ? "acknowledged" : "rejected-or-mismatched";
      if (!matchesRequest) {
        // A nonmatching response can be a delayed ACK for the prior setup. Keep
        // the last confirmed configuration and do not attribute values to the
        // unconfirmed request.
        if (request.previousInputFormat) this._inputFormats[port] = request.previousInputFormat;
        else delete this._inputFormats[port];
        if (this._portValues[port]) {
          this._portValues[port] = {
            ...this._portValues[port],
            requestedInputMode: null,
            inputMode: request.previousInputFormat?.mode ?? null,
            inputDelta: request.previousInputFormat?.delta ?? null,
            notificationsEnabled: request.previousInputFormat?.notificationEnabled ?? null,
            inputFormatResponse: request.previousInputFormat?.response || null,
            inputFormatStatus: status,
          };
        }
        this._recordCommunicationError(
          `LWP3 input format acknowledgement did not match the request on port ${port}`
        );
        const inputWaiter = this._inputFormatWaiters[port];
        if (inputWaiter?.request === request) {
          if (inputWaiter.timer) clearTimeout(inputWaiter.timer);
          delete this._inputFormatWaiters[port];
          inputWaiter.reject(new Error(`LWP3 rejected mode ${mode} on port ${port}`));
        }
        return;
      }
      const response = {
        mode,
        delta,
        notificationEnabled,
        receivedAt: Date.now(),
      };
      this._inputFormats[port] = {
        ...request,
        status,
        response,
        acknowledgedAt: response.receivedAt,
      };
      this._portModes[port] = mode;
      const stream = this._notificationStreams[port];
      if (matchesRequest && stream?.attachmentId === this._devices[port].attachmentId) {
        stream.connectionGeneration = this._connectionGeneration;
        stream.mode = mode;
        stream.modeGeneration = this._sensorModeGenerations[port] || 0;
      }
      this._portValues[port] = {
        ...(this._portValues[port] || {}),
        requestedInputMode: null,
        inputMode: request.mode,
        inputDelta: request.delta,
        notificationsEnabled: request.notificationEnabled,
        inputFormatResponse: response,
        inputFormatStatus: status,
      };
      if (this._devices[port]) {
        this._devices[port] = {
          ...this._devices[port],
          inputMode: request.mode,
          inputDelta: request.delta,
          notificationsEnabled: request.notificationEnabled,
          inputFormatResponse: response,
          inputFormatStatus: status,
        };
        if (this._devices[port].type === "distance") {
          this._devices[port].distanceModeStatus = matchesRequest
            ? "ready"
            : "input-format-rejected";
          this._portValues[port] = {
            ...this._portValues[port],
            distanceModeStatus: this._devices[port].distanceModeStatus,
          };
          if (matchesRequest) {
            this._beginNotificationStream(port, this._devices[port], mode);
          }
        } else if (matchesRequest && this._devices[port].type !== "motor") {
          this._beginNotificationStream(port, this._devices[port], mode);
        }
      }
      if (matchesRequest && this._devices[port]?.type === "motor") {
        const positionState = this._motorPositionModes[port];
        if (positionState?.attachmentId === this._devices[port].attachmentId && !positionState.combinedSetup) {
          if (mode === 3) {
            positionState.positionStreamMode = "apos-single";
            positionState.aposStatus = "awaiting-sample";
            if (this._notificationStreams[port]) this._notificationStreams[port].mode = 3;
          } else if (mode === 2) {
            positionState.positionStreamMode = "pos-single";
            positionState.posSingleAcknowledged = true;
            positionState.aposStatus = "paused-for-pos";
            if (this._notificationStreams[port]) this._notificationStreams[port].mode = 2;
          }
        }
      }
      if (matchesRequest && mode === 3 && this._devices[port]?.type === "motor") {
        const state = this._motorPositionModes[port];
        if (state?.attachmentId === this._devices[port].attachmentId) {
          state.aposStatus = "awaiting-sample";
          state.positionStreamMode = "apos-single";
          this._updateMotorPositionDiagnostics(port, state);
        }
      }
      const state = this._motorPositionModes[port];
      if (
        matchesRequest &&
        state &&
        state.attachmentId === this._devices[port].attachmentId
      ) {
        if (mode === 2 && !state.combinedSetup)
          state.posSingleAcknowledged = true;
        if (state.combinedSetup?.awaitingMode === mode) {
          const waiter = state.combinedSetup.singleModeWaiter;
          state.combinedSetup.singleModeWaiter = null;
          state.combinedSetup.awaitingMode = null;
          if (waiter) waiter.resolve(response);
        }
        if (mode === 2 && state.combinedRequested && !state.combinedSetup)
          this._maybeConfigureCombinedPositionMode(port, state);
        if (mode === 3 && requestInitialValue && state.combinedRequested && !state.combinedSetup)
          this._maybeConfigureCombinedPositionMode(port, state);
      }
      const colorState = this._devices[port]?.colorModes;
      if (matchesRequest && colorState?.attachmentId === this._devices[port]?.attachmentId &&
          colorState.combinedSetup?.awaitingMode === mode) {
        const waiter = colorState.combinedSetup.singleModeWaiter;
        colorState.combinedSetup.singleModeWaiter = null;
        colorState.combinedSetup.awaitingMode = null;
        if (waiter) waiter.resolve(response);
      }
      const inputWaiter = this._inputFormatWaiters[port];
      if (inputWaiter?.request === request) {
        if (inputWaiter.timer) clearTimeout(inputWaiter.timer);
        delete this._inputFormatWaiters[port];
        if (matchesRequest) inputWaiter.resolve(response);
        else inputWaiter.reject(new Error(`LWP3 rejected mode ${mode} on port ${port}`));
      }
    }

    _maybeConfigureCombinedPositionMode(port, state) {
      if (
        !state ||
        state.combinedSetup ||
        !state.combinedRequested ||
        state.combinedRetryBlocked ||
        state.attachmentId !== this._devices[port]?.attachmentId ||
        !["awaiting-sample", "ready"].includes(state.aposStatus) ||
        state.combinationInformationStatus === "pending" ||
        state.combinationInformationStatus !== "received"
      )
        return;
      const pendingMetadata = [1, 2, 3].some(mode =>
        [0, LWP3.MODE_VALUE_FORMAT, LWP3.MODE_SI_RANGE, 4].some(informationType =>
          this._modeInfoRequests[port]?.[`${mode}:${informationType}`]?.status === "pending"
        )
      );
      if (pendingMetadata) return;

      const metadata = state.modeMetadata || {};
      const apos = metadata[3];
      const pos = metadata[2];
      const speed = metadata[1];
      const aposVerified = apos?.name === "APOS" && apos.symbol === "DEG" &&
        apos.format?.status === "verified" && apos.format.dataSets === 1 &&
        apos.siRange?.min < 0 && apos.siRange?.max > 0;
      const posVerified = pos?.name === "POS" && pos.symbol === "DEG" &&
        pos.format?.status === "verified" && pos.format.dataSets === 1 &&
        pos.format.dataType === 2 && pos.format.decimals === 0 &&
        Number.isFinite(pos.siRange?.min) && Number.isFinite(pos.siRange?.max);
      const speedVerified = speed?.name === "SPEED" && speed.symbol === "PCT" &&
        speed.format?.status === "verified" && speed.format.dataSets === 1 &&
        speed.format.dataType === 0 && speed.format.decimals === 0 &&
        Number.isFinite(speed.siRange?.min) && Number.isFinite(speed.siRange?.max) &&
        speed.siRange.min <= -100 && speed.siRange.max >= 100;
      if (!aposVerified) {
        state.combinedStatus = "apos-metadata-unverified";
        this._updateMotorPositionDiagnostics(port, state);
        return;
      }
      const candidates = [
        {modes: [3, 2, 1], mask: 0x0e, verified: aposVerified && posVerified && speedVerified},
        {modes: [3, 2], mask: 0x0c, verified: aposVerified && posVerified},
        {modes: [3, 1], mask: 0x0a, verified: aposVerified && speedVerified},
      ];
      const advertisedCandidates = candidates.flatMap(candidate => {
        if (!candidate.verified) return [];
        const comboIndex = state.possibleModeCombinations.findIndex(mask =>
          (mask & candidate.mask) === candidate.mask
        );
        return comboIndex >= 0 ? [{...candidate, comboIndex}] : [];
      });
      const selected = advertisedCandidates.find(candidate =>
        !(state.combinedAttemptedCandidates || []).includes(
          `${candidate.comboIndex}:${candidate.modes.join(",")}`
        ));
      if (!selected) {
        state.combinedRetryBlocked = true;
        state.combinedStatus = advertisedCandidates.length
          ? "all-advertised-combinations-failed"
          : "no-verified-apos-combination";
        state.combinedModes = [];
        state.combinedEntries = [];
        this._updateMotorPositionDiagnostics(port, state);
        return;
      }
      const setup = {
        stage: "locking",
        comboIndex: selected.comboIndex,
        modes: selected.modes,
        attemptKey: `${selected.comboIndex}:${selected.modes.join(",")}`,
        entries: selected.modes.map(mode => mode << 4),
        locked: false,
        ackWaiter: null,
        awaitingMode: null,
        singleModeWaiter: null,
      };
      this._sensorModeGenerations[port] = (this._sensorModeGenerations[port] || 0) + 1;
      this._invalidatePortMeasurements(port);
      state.combinedModes = [...setup.modes];
      state.combinedEntries = [...setup.entries];
      state.combinedAttemptCount += 1;
      state.combinedSetup = setup;
      state.combinedStatus = "locking-device";
      this._updateMotorPositionDiagnostics(port, state);
      this._configureCombinedPositionMode(port, state, setup).catch((error) => {
        this._failCombinedPositionMode(port, state, setup, error);
      });
    }

    _waitForCombinedFormatAck(port, state, setup, phase, predicate) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          if (state.combinedSetup !== setup || setup.ackWaiter?.phase !== phase)
            return;
          setup.ackWaiter = null;
          reject(new Error(`LWP3 combined ${phase} acknowledgement timed out`));
        }, 1200);
        setup.ackWaiter = {
          phase,
          predicate,
          timer,
          resolve: (value) => {
            clearTimeout(timer);
            setup.ackWaiter = null;
            resolve(value);
          },
        };
      });
    }

    _waitForCombinedSingleModeAck(state, setup, mode) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          if (state.combinedSetup !== setup || setup.awaitingMode !== mode)
            return;
          setup.singleModeWaiter = null;
          setup.awaitingMode = null;
          reject(new Error(`LWP3 mode ${mode} acknowledgement timed out`));
        }, 1200);
        setup.awaitingMode = mode;
        setup.singleModeWaiter = {
          timer,
          resolve: (value) => {
            clearTimeout(timer);
            setup.singleModeWaiter = null;
            setup.awaitingMode = null;
            resolve(value);
          },
        };
      });
    }

    async _sendCombinedSingleMode(port, mode, state, setup) {
      if (
        this._devices[port]?.attachmentId !== state.attachmentId ||
        state.combinedSetup !== setup
      ) {
        throw new Error("motor attachment changed during combined setup");
      }
      const portId = port === "A" ? 0 : 1;
      const request = {
        mode,
        delta: LWP3.PORT_VALUE_DELTA,
        notificationEnabled: true,
        requestedAt: Date.now(),
        status: "pending",
        combinedSetup: true,
      };
      this._portModes[port] = mode;
      this._inputFormats[port] = request;
      const ack = this._waitForCombinedSingleModeAck(state, setup, mode);
      await this._send([
        10,
        0,
        LWP3.PORT_INPUT_FORMAT_SETUP_SINGLE,
        portId,
        mode,
        request.delta,
        0,
        0,
        0,
        1,
      ]);
      if (
        this._devices[port]?.attachmentId !== state.attachmentId ||
        state.combinedSetup !== setup
      ) {
        throw new Error("motor attachment changed during combined setup");
      }
      await ack;
    }

    async _configureCombinedPositionMode(port, state, setup) {
      const portId = port === "A" ? 0 : 1;
      const lockAck = this._waitForCombinedFormatAck(
        port,
        state,
        setup,
        "lock",
        (pointer) => pointer === 0
      );
      setup.locked = true;
      await this._send([
        5,
        0,
        LWP3.PORT_INPUT_FORMAT_SETUP_COMBINED,
        portId,
        0x02,
      ]);
      await lockAck;
      if (this._devices[port]?.attachmentId !== state.attachmentId)
        throw new Error("motor detached during combined setup");
      setup.locked = true;

      for (const mode of setup.modes) {
        await this._sendCombinedSingleMode(port, mode, state, setup);
        if (this._devices[port]?.attachmentId !== state.attachmentId)
          throw new Error("motor detached during combined setup");
      }

      setup.stage = "setting";
      state.combinedStatus = `setting-${setup.modes.join("-")}-combination`;
      this._updateMotorPositionDiagnostics(port, state);
      if (this._devices[port]?.attachmentId !== state.attachmentId)
        throw new Error("motor detached during combined setup");
      await this._send([
        6 + setup.entries.length,
        0,
        LWP3.PORT_INPUT_FORMAT_SETUP_COMBINED,
        portId,
        0x01,
        setup.comboIndex,
        ...setup.entries,
      ]);
      if (this._devices[port]?.attachmentId !== state.attachmentId)
        throw new Error("motor detached during combined setup");

      setup.stage = "unlocking";
      state.combinedStatus = `starting-${setup.modes.join("-")}-notifications`;
      this._updateMotorPositionDiagnostics(port, state);
      const unlockAck = this._waitForCombinedFormatAck(
        port,
        state,
        setup,
        "unlock",
        (pointer, index, multiUpdate) =>
          pointer === ((1 << setup.entries.length) - 1) &&
          index === setup.comboIndex && multiUpdate
      );
      if (this._devices[port]?.attachmentId !== state.attachmentId)
        throw new Error("motor detached during combined setup");
      await this._send([
        5,
        0,
        LWP3.PORT_INPUT_FORMAT_SETUP_COMBINED,
        portId,
        0x03,
      ]);
      setup.locked = false;
      await unlockAck;
      if (this._devices[port]?.attachmentId !== state.attachmentId)
        throw new Error("motor detached during combined setup");

      setup.stage = "ready";
      state.positionStreamMode = setup.modes.includes(2)
        ? "apos-pos-combined"
        : "apos-speed-combined";
      state.combinedModes = [...setup.modes];
      state.combinedEntries = [...setup.entries];
      state.aposStatus = "awaiting-sample";
      state.combinedStatus = "ready";
      this._portModes[port] = null;
      const stream = this._notificationStreams[port];
      if (stream?.attachmentId === state.attachmentId) {
        stream.mode = [...setup.modes];
        stream.modeGeneration = this._sensorModeGenerations[port] || 0;
      }
      this._updateMotorPositionDiagnostics(port, state);
      // The configured 0x42 stream sends the initial/changed values itself.
    }

    async _failCombinedPositionMode(port, state, setup, error) {
      if (setup.ackWaiter?.timer) clearTimeout(setup.ackWaiter.timer);
      if (setup.singleModeWaiter?.timer)
        clearTimeout(setup.singleModeWaiter.timer);
      setup.ackWaiter = null;
      setup.singleModeWaiter = null;
      let recoveryError = null;
      if (
        (setup.locked || setup.stage === "unlocking") &&
        this._devices[port]?.attachmentId === state.attachmentId
      ) {
        try {
          await this._send([
            5,
            0,
            LWP3.PORT_INPUT_FORMAT_SETUP_COMBINED,
            port === "A" ? 0 : 1,
            0x04,
          ]);
          setup.locked = false;
        } catch (unlockError) {
          recoveryError = unlockError;
        }
      }
      if (this._motorPositionModes[port] !== state) return;
      setup.stage = recoveryError ? "recovery-failed" : "failed";
      state.combinedStatus = recoveryError ? "recovery-failed" : "combined-setup-failed";
      state.combinedFailure = error?.message || String(error);
      state.combinedAttemptedCandidates = [
        ...(state.combinedAttemptedCandidates || []),
        ...(setup?.attemptKey ? [setup.attemptKey] : []),
      ];
      state.combinedSetup = null;
      if (recoveryError) {
        state.combinedRetryBlocked = true;
        state.aposStatus = "recovery-failed";
        this._portModes[port] = null;
        this._invalidatePortMeasurements(port);
        this._recordCommunicationError(error);
        this._recordCommunicationError(recoveryError);
        this._updateMotorPositionDiagnostics(port, state);
        return;
      }
      if (this._devices[port]?.attachmentId === state.attachmentId) {
        // Combined mode setup can change the device's active stream while the
        // cached single-mode value still says 3. Force a fresh APOS request
        // after a failed negotiation instead of trusting that stale cache.
        this._portModes[port] = null;
        await this._setInputMode(port, 3).then(() => {
          if (this._devices[port]?.attachmentId === state.attachmentId) {
            state.combinedRetryBlocked = false;
            this._maybeConfigureCombinedPositionMode(port, state);
          }
        }).catch((restoreError) => {
          state.aposStatus = "recovery-failed";
          state.combinedStatus = "recovery-failed";
          state.combinedFailure = restoreError.message || String(restoreError);
          this._invalidatePortMeasurements(port);
          this._recordCommunicationError(restoreError);
        });
      }
      this._updateMotorPositionDiagnostics(port, state);
    }

    _handlePortInputFormatCombined(message) {
      if (message.length !== 7) return;
      const port = message[3] === 0 ? "A" : message[3] === 1 ? "B" : null;
      const device = port && this._devices[port];
      const motorState = port && this._motorPositionModes[port];
      const state = device?.type === "color" ? device.colorModes : motorState;
      if (!state || state.attachmentId !== device?.attachmentId)
        return;
      const control = message[4];
      const index = control & 0x0f;
      const multiUpdate = Boolean(control & 0x80);
      const pointer = message[5] | (message[6] << 8);
      const waiter = state.combinedSetup?.ackWaiter;
      if (!waiter || !waiter.predicate(pointer, index, multiUpdate)) return;
      const receivedAt = Date.now();
      state.lastCombinedAck = {
        phase: waiter.phase,
        pointer,
        index,
        multiUpdate,
        receivedAt,
      };
      waiter.resolve({ pointer, index, multiUpdate, receivedAt });
    }

    _handlePortValueCombined(message) {
      if (message.length < 7) return;
      const port = message[3] === 0 ? "A" : message[3] === 1 ? "B" : null;
      const device = port && this._devices[port];
      if (device?.type === "color") {
        this._handleColorValueCombined(message, port, device);
        return;
      }
      const state = port && this._motorPositionModes[port];
      if (
        !state ||
        !device ||
        state.attachmentId !== device.attachmentId ||
        !Array.isArray(state.combinedModes) ||
        !Array.isArray(state.combinedEntries) ||
        !state.combinedModes.includes(3) ||
        state.combinedStatus !== "ready"
      )
        return;
      const pointer = message[4] | (message[5] << 8);
      const entries = state.combinedEntries;
      const validPointer = entries.length ? (1 << entries.length) - 1 : 0;
      if (!pointer || !validPointer || (pointer & ~validPointer) !== 0) return;
      const view = new DataView(
        message.buffer,
        message.byteOffset,
        message.byteLength
      );
      let offset = 6;
      const now = Date.now();
      const previous = this._portValues[port] || {};
      const next = {
        ...previous,
        connected: true,
        type: "motor",
        motorType: device.deviceType,
      };
      let changed = false;
      const updatedMeasurements = new Set();
      for (let bit = 0; bit < entries.length; bit++) {
        if ((pointer & (1 << bit)) === 0) continue;
        const entry = entries[bit];
        const mode = entry >> 4;
        const dataSet = entry & 0x0f;
        if (dataSet !== 0 || ![1, 2, 3].includes(mode)) return;
        const metadata = state.modeMetadata[mode];
        const format = metadata?.format;
        if (
          !format ||
          format.status !== "verified" ||
          dataSet >= format.dataSets ||
          format.dataType < 0 ||
          format.dataType > 3
        )
          return;
        const size = format.dataType === 0 ? 1 : format.dataType === 1 ? 2 : 4;
        if (offset + size > message.length) return;
        let value;
        if (format.dataType === 0) value = view.getInt8(offset);
        else if (format.dataType === 1) value = view.getInt16(offset, true);
        else if (format.dataType === 2) value = view.getInt32(offset, true);
        else value = view.getFloat32(offset, true);
        offset += size;
        if (!Number.isFinite(value)) return;
        if (mode === 3 && dataSet === 0) {
          if (
            metadata.name !== "APOS" || metadata.symbol !== "DEG" ||
            value < metadata.siRange.min || value > metadata.siRange.max
          )
            return;
          next.absolutePosition = value;
          next.absolutePositionRaw = value;
          next.absolutePositionDecimals = format.decimals;
          next.absolutePositionReceivedAt = now;
          next.absolutePositionAvailable = true;
          next.position = ((value % 360) + 360) % 360;
          next.positionMode = state.combinedModes.includes(2)
            ? state.combinedModes.includes(1) ? "APOS+POS+SPEED" : "APOS+POS"
            : "APOS+SPEED";
          next.positionSemantics = "absolute-angle-degrees";
          state.aposStatus = "ready";
          state.lastAposReceivedAt = now;
          state.lastAposSource = "port-value-combined-mode-3";
          updatedMeasurements.add("absolutePosition");
        } else if (mode === 2 && dataSet === 0) {
          if (metadata.name !== "POS" || metadata.symbol !== "DEG" ||
              format.dataType !== 2 || format.decimals !== 0) return;
          next.relativePosition = value;
          next.relativePositionReceivedAt = now;
          next.degreesCounted = value;
          next.positionResetPending = previous.positionResetPending === true;
          next.positionResetStatus = previous.positionResetPending === true
            ? "pending"
            : previous.positionResetStatus;
          updatedMeasurements.add("relativePosition");
        } else if (mode === 1 && dataSet === 0) {
          const speedPercent = value * Math.pow(10, -format.decimals);
          if (metadata.name !== "SPEED" || metadata.symbol !== "PCT" ||
              speedPercent < metadata.siRange.min || speedPercent > metadata.siRange.max ||
              speedPercent < -100 || speedPercent > 100) return;
          next.speed = speedPercent;
          next.speedPercent = speedPercent;
          next.speedReceivedAt = now;
          next.speedDerived = false;
          next.speedUnit = "percent-of-max";
          next.speedSource = "lwp3-spontaneous-speed-mode";
          updatedMeasurements.add("speed");
        }
        changed = true;
      }
      if (!changed || offset !== message.length) return;
      next.sampleSource = "lwp3-spontaneous-combined-notification";
      next.connectionGeneration = this._connectionGeneration;
      next.attachmentId = device.attachmentId;
      next.modeGeneration = this._sensorModeGenerations[port] || 0;
      next.measurementModeGenerations = {
        ...(next.measurementModeGenerations || {}),
        ...Object.fromEntries([...updatedMeasurements].map((key) => [key, next.modeGeneration])),
      };
      next.receivedAt = now;
      this._portValues[port] = next;
      if ((pointer & entries.reduce((mask, entry, index) =>
        (entry >> 4) === 3 ? mask | (1 << index) : mask, 0)) !== 0 &&
        Number.isFinite(next.absolutePosition)) {
        this._recordAposSample(
          port,
          next.absolutePosition,
          "apos-combined",
          next.absolutePositionReceivedAt
        );
      }
      if ((pointer & entries.reduce((mask, entry, index) =>
        (entry >> 4) === 2 ? mask | (1 << index) : mask, 0)) !== 0 &&
        Number.isFinite(next.relativePosition)) {
        this._recordRelativePositionSample(
          port,
          next.relativePosition,
          "pos-combined",
          next.relativePositionReceivedAt
        );
      }
      this._updateMotorPositionDiagnostics(port, state);
    }

    _handleColorValueCombined(message, port, device) {
      const state = device.colorModes;
      const setup = state?.combinedSetup;
      if (!state || state.attachmentId !== device.attachmentId ||
          state.combinedStatus !== "ready" || !Array.isArray(state.combinedModes) ||
          !setup || setup.stage !== "ready") return;
      const pointer = message[4] | (message[5] << 8);
      const entries = setup.entries;
      if (!pointer || !entries?.length || pointer >= (1 << entries.length)) return;
      const view = new DataView(message.buffer, message.byteOffset, message.byteLength);
      const now = Date.now();
      const previous = this._portValues[port] || {};
      const next = {...previous, connected: true, type: "color"};
      let offset = 6;
      let colorChanged = false;
      let changed = false;
      const updatedMeasurements = new Set();
      for (let entryIndex = 0; entryIndex < entries.length; entryIndex++) {
        if ((pointer & (1 << entryIndex)) === 0) continue;
        const entry = entries[entryIndex];
        const mode = entry >> 4;
        const dataSet = entry & 0x0f;
        const format = device.modeMetadata?.[mode]?.format;
        const size = format?.dataType === 0 ? 1 : format?.dataType === 1 ? 2 :
          format?.dataType === 2 || format?.dataType === 3 ? 4 : 0;
        if (!size || format?.status !== "verified" || dataSet >= format.dataSets ||
            offset + size > message.length) return;
        const raw = format.dataType === 0 ? view.getInt8(offset) :
          format.dataType === 1 ? view.getInt16(offset, true) :
            format.dataType === 2 ? view.getInt32(offset, true) : view.getFloat32(offset, true);
        offset += size;
        if (!Number.isFinite(raw)) return;
        const metadata = device.modeMetadata[mode];
        const value = raw * Math.pow(10, -format.decimals);
        if (mode === 0 && dataSet === 0) {
          const color = normalizeEssentialLwp3ColorId(raw);
          if (color === null || (color === 0 && raw !== 0) ||
              (raw !== -1 && (raw < metadata.rawRange.min || raw > metadata.rawRange.max))) return;
          next.color = color;
          next.colorRawValue = raw;
          next.colorStatus = "valid";
          next.colorMode = 0;
          next.colorModeStatus = "ready";
          next.colorReceivedAt = now;
          colorChanged = true;
          updatedMeasurements.add("color");
        } else if (mode === 1 && dataSet === 0) {
          if ((Number.isFinite(metadata.rawRange?.min) && raw < metadata.rawRange.min) ||
              (Number.isFinite(metadata.rawRange?.max) && raw > metadata.rawRange.max)) continue;
          if (metadata.name !== "REFLT" || metadata.symbol !== "PCT" ||
              !Number.isFinite(metadata.siRange?.min) || !Number.isFinite(metadata.siRange?.max) ||
              value < metadata.siRange.min || value > metadata.siRange.max || value < 0 || value > 100) continue;
          next.reflection = value;
          next.reflectionPercent = value;
          next.reflectionRawValue = raw;
          next.reflectionUnit = "%";
          next.reflectionReceivedAt = now;
          next.reflectionMode = 1;
          updatedMeasurements.add("reflection");
        } else if (mode === 5 && dataSet >= 0 && dataSet < 4) {
          if (metadata.name !== "RGB I" || metadata.symbol !== "RAW") return;
          const channels = ["red", "green", "blue", "intensity"];
          const channel = channels[dataSet];
          if ((Number.isFinite(metadata.rawRange?.min) && raw < Math.max(0, metadata.rawRange.min)) ||
              raw > Math.min(1024, metadata.rawRange?.max ?? 1024)) continue;
          next[channel] = raw;
          const channelReceivedAt = {...(next.colorChannelReceivedAt || {})};
          channelReceivedAt[channel] = now;
          next.colorChannelReceivedAt = channelReceivedAt;
          next.colorDataMode = "RGB I";
          const rgbReady = ["red", "green", "blue"].every(name =>
            Number.isFinite(channelReceivedAt[name]) && Number.isFinite(next[name])
          );
          next.colorRawReceivedAt = rgbReady
            ? Math.max(channelReceivedAt.red, channelReceivedAt.green, channelReceivedAt.blue)
            : null;
          next.rawColorStatus = rgbReady ? "ready" : "partial";
          updatedMeasurements.add("colorRaw");
        } else {
          return;
        }
        changed = true;
      }
      if (!changed || offset !== message.length) return;
      next.sampleSource = "lwp3-spontaneous-combined-notification";
      next.connectionGeneration = this._connectionGeneration;
      next.attachmentId = device.attachmentId;
      next.modeGeneration = this._sensorModeGenerations[port] || 0;
      next.measurementModeGenerations = {
        ...(next.measurementModeGenerations || {}),
        ...Object.fromEntries([...updatedMeasurements].map((key) => [key, next.modeGeneration])),
      };
      next.combinedPointer = pointer;
      next.combinedReceivedAt = now;
      next.combinedColorStatus = "ready";
      const sensorTelemetry = this._recordNotificationSample(port, next, now);
      this._portValues[port] = {...next, ...(sensorTelemetry ? {sensorTelemetry} : {}), receivedAt: now};
      state.lastSampleAt = this._monotonicNow();
      state.switchState = "ready";
      if (colorChanged) this._recordColorEdge(port, previous.color, next.color, state);
    }

    _handlePortValue(message) {
      const diagnostic = {
        receivedAt: Date.now(),
        rawHex: Array.from(message || [], byte => byte.toString(16).padStart(2, "0")).join(" "),
        status: "rejected",
        reason: null,
        records: [],
      };
      this._lastPortValueDiagnostic = diagnostic;
      if (!message || message.length < 5 || message[0] !== message.length ||
          message[1] !== 0 || message[2] !== LWP3.PORT_VALUE) {
        diagnostic.reason = "invalid-frame-header-or-length";
        return;
      }
      const staged = [];
      const seenPorts = new Set();
      let offset = 3;
      while (offset < message.length) {
        const portId = message[offset++];
        const port = portId === 0 ? "A" : portId === 1 ? "B" : null;
        if (!port) {
          diagnostic.reason = `unsupported-port-id-${portId}`;
          return;
        }
        if (seenPorts.has(port)) {
          diagnostic.reason = `duplicate-port-id-${portId}`;
          return;
        }
        seenPorts.add(port);
        const device = this._devices[port];
        const mode = this._portModes[port];
        const inputFormat = this._inputFormats[port];
        if (!device || !Number.isInteger(mode) || inputFormat?.status !== "acknowledged" ||
            inputFormat.mode !== mode) {
          diagnostic.reason = `port-${port}-has-no-acknowledged-mode`;
          return;
        }
        if (device.type === "motor" && this._motorPositionModes[port]?.combinedSetup) {
          diagnostic.reason = `port-${port}-uses-combined-mode`;
          return;
        }
        const descriptor = this._getPortValueFormat(port, device, mode);
        const valueLength = lwp3FormatByteWidth(descriptor);
        if (!valueLength || offset + valueLength > message.length) {
          diagnostic.reason = `port-${port}-mode-${mode}-format-unverified-or-truncated`;
          return;
        }
        const record = {
          port,
          portId,
          deviceType: device.deviceType,
          attachmentId: device.attachmentId,
          mode,
          format: {...descriptor},
          valueHex: Array.from(message.slice(offset, offset + valueLength), byte => byte.toString(16).padStart(2, "0")).join(" "),
          offset,
          valueLength,
        };
        staged.push(record);
        offset += valueLength;
      }
      if (offset !== message.length || !staged.length) {
        diagnostic.reason = "unparsed-trailing-bytes-or-empty-records";
        return;
      }
      // Validate the entire message before publishing any sample: a malformed
      // second port must not leave the first port half-updated.
      diagnostic.status = "decoded-frame-structure";
      diagnostic.records = staged.map(record => ({...record}));
      // Validate every typed record against an isolated snapshot before any
      // live measurement, notification statistic, edge, or sensor state is changed.
      // A syntactically valid first record must not leak through when a later
      // record has a malformed or unsupported measurement format.
      const validationHub = Object.create(Object.getPrototypeOf(this));
      Object.assign(validationHub, this, {
        _portValues: {...this._portValues},
        _devices: Object.fromEntries(Object.entries(this._devices).map(([key, value]) => [
          key,
          value ? {
            ...value,
            colorModes: value.colorModes ? {...value.colorModes} : value.colorModes,
          } : value,
        ])),
        _motorPositionModes: Object.fromEntries(Object.entries(this._motorPositionModes).map(([key, value]) => [
          key,
          value ? {...value} : value,
        ])),
        _notificationStreams: {...this._notificationStreams},
        _sensorEdges: new Set(),
        _recordNotificationSample: () => null,
        _recordColorEdge: () => {},
        _recordAposSample: () => {},
        _recordRelativePositionSample: () => {},
        _updateMotorPositionDiagnostics: () => {},
      });
      for (const record of staged) {
        const synthetic = Uint8Array.from([
          4 + record.valueLength, 0, LWP3.PORT_VALUE, record.portId,
          ...message.slice(record.offset, record.offset + record.valueLength),
        ]);
        const before = validationHub._portValues[record.port];
        validationHub._handlePortValueRecord(synthetic, record.mode);
        if (validationHub._portValues[record.port] === before) {
          diagnostic.reason = `invalid-measurement-record-port-${record.portId}-mode-${record.mode}`;
          diagnostic.status = "rejected";
          return;
        }
      }
      for (const record of staged) {
        const previousValue = this._portValues[record.port];
        const synthetic = Uint8Array.from([
          4 + record.valueLength, 0, LWP3.PORT_VALUE, record.portId,
          ...message.slice(record.offset, record.offset + record.valueLength),
        ]);
        this._handlePortValueRecord(synthetic, record.mode);
        record.measurementStatus = this._portValues[record.port] !== previousValue
          ? "processed"
          : "rejected-by-measurement-decoder";
      }
      diagnostic.records = staged.map(record => ({...record}));
      diagnostic.status = staged.every(record => record.measurementStatus === "processed")
        ? "processed"
        : "partially-processed";
      diagnostic.processedAt = Date.now();
    }

    _getPortValueFormat(port, device, mode) {
      if (device.type === "motor") {
        if (mode === 2) return this._modeValueFormats[port] || null;
        return this._motorPositionModes[port]?.modeMetadata?.[mode]?.format || null;
      }
      if (device.type === "matrix3" && mode === 0) {
        // The Essential 3x3 matrix's established LWP3 value is nine byte
        // levels. Keep this device-specific framing separate from generic
        // sensor formats, which must be confirmed by 0x44 VALUE FORMAT.
        return {mode, status: "verified", dataSets: 9, dataType: 0, decimals: 0, source: "LWP3-3x3-matrix"};
      }
      return device.modeMetadata?.[mode]?.format || null;
    }

    _handlePortValueRecord(message, confirmedMode = null) {
      if (message.length < 5) return;
      const port = message[3] === 0 ? "A" : message[3] === 1 ? "B" : null;
      if (!port || !this._devices[port]) return;
      const device = this._devices[port];
      const mode = Number.isInteger(confirmedMode) ? confirmedMode : this._portModes[port];
      if (Number.isInteger(confirmedMode) && this._portModes[port] !== confirmedMode &&
          !(device.type === "color" && device.colorModes?.combinedStatus === "ready")) return;
      if (this._inputFormats[port]?.status === "pending") return;
      if (
        device.type === "motor" &&
        this._motorPositionModes[port]?.combinedSetup
      )
        return;
      const now = Date.now();
      const previous = this._portValues[port] || {};
      let next = { ...previous, connected: true };
      const modeValueFormat = this._modeValueFormats[port];
      const knownAngularMotor = [
        LWP3.DEVICE_SPIKE_MEDIUM_MOTOR,
        LWP3.DEVICE_SPIKE_LARGE_MOTOR,
        LWP3.DEVICE_SPIKE_SMALL_MOTOR,
      ].includes(device.deviceType);
      const positionFormatVerified = Boolean(
        modeValueFormat?.status === "verified" &&
          modeValueFormat.mode === 2 &&
          modeValueFormat.dataSets === 1 &&
          modeValueFormat.dataType === 2
      );
      const canUseKnownPositionFormat = !modeValueFormat && knownAngularMotor;
      if (
        device.type === "motor" &&
        mode === 2 &&
        (positionFormatVerified || canUseKnownPositionFormat) &&
        message.length === 8
      ) {
        const position = new DataView(
          message.buffer,
          message.byteOffset + 4,
          4
        ).getInt32(0, true);
        next = {
          ...next,
          type: "motor",
          motorType: device.deviceType,
          positionMode: "POS",
          positionSemantics: "relative-cumulative-degrees",
          relativePosition: position,
          relativePositionReceivedAt: now,
          position: Number.isFinite(previous.position)
            ? previous.position
            : null,
          degreesCounted: position,
          speed: null,
          speedDerived: false,
          speedUnit: null,
          speedSource: null,
          modeValueFormatStatus: positionFormatVerified
            ? "verified"
            : "known-device-format-fallback",
          positionResetPending: previous.positionResetPending === true,
          positionResetStatus: previous.positionResetPending === true
            ? "pending"
            : previous.positionResetStatus,
        };
      } else if (device.type === "motor" && mode === 3 && message.length >= 5) {
        const state = this._motorPositionModes[port];
        const metadata = state && state.modeMetadata[3];
        const format = metadata && metadata.format;
        if (
          !state ||
          state.attachmentId !== device.attachmentId ||
          !["awaiting-sample", "ready"].includes(state.aposStatus) ||
          !format ||
          format.status !== "verified" ||
          format.dataSets !== 1 ||
          (metadata.symbol && metadata.symbol !== "DEG") ||
          (metadata.siRange &&
            (metadata.siRange.min >= 0 || metadata.siRange.max <= 0))
        )
          return;
        const size =
          format.dataType === 0
            ? 1
            : format.dataType === 1
              ? 2
              : format.dataType >= 2 && format.dataType <= 3
                ? 4
                : 0;
        if (!size || message.length !== 4 + size) return;
        const view = new DataView(message.buffer, message.byteOffset + 4, size);
        const raw =
          format.dataType === 0
            ? view.getInt8(0)
            : format.dataType === 1
              ? view.getInt16(0, true)
              : format.dataType === 2
                ? view.getInt32(0, true)
                : view.getFloat32(0, true);
        if (
          !Number.isFinite(raw) ||
          (metadata.siRange &&
            (raw < metadata.siRange.min || raw > metadata.siRange.max))
        )
          return;
        const normalizedPosition = ((raw % 360) + 360) % 360;
        next = {
          ...next,
          type: "motor",
          motorType: device.deviceType,
          positionMode: "APOS",
          positionSemantics: "absolute-angle-degrees",
          absolutePosition: raw,
          absolutePositionRaw: raw,
          absolutePositionDecimals: format.decimals,
          absolutePositionReceivedAt: now,
          absolutePositionAvailable: true,
          position: normalizedPosition,
          relativePosition: Number.isFinite(previous.relativePosition)
            ? previous.relativePosition
            : null,
          relativePositionReceivedAt: Number.isFinite(previous.relativePosition)
            ? previous.relativePositionReceivedAt
            : null,
          speed: Number.isFinite(previous.speed) ? previous.speed : null,
        };
        state.aposStatus = "ready";
        state.lastAposReceivedAt = now;
        state.lastAposSource = "port-value-mode-3";
      } else if (device.type === "color" && mode === 5) {
        const state = device.colorModes;
        const metadata = device.modeMetadata?.[5];
        const format = metadata?.format;
        const range = metadata?.siRange;
        if (!state || state.attachmentId !== device.attachmentId ||
            (state.activeMode !== 5 && state.combinedStatus !== "ready") ||
            !["awaiting-sample", "ready"].includes(state.switchState) ||
            format?.status !== "verified" || format.dataSets !== 4 || format.dataType !== 1 ||
            format.decimals !== 0 || metadata?.name !== "RGB I" || metadata?.symbol !== "RAW" ||
            message.length !== 12) return;
        const view = new DataView(message.buffer, message.byteOffset + 4, 8);
        const channels = [view.getInt16(0, true), view.getInt16(2, true),
          view.getInt16(4, true), view.getInt16(6, true)];
        const rawMax = Math.min(1024, range?.max ?? 1024);
        if (!channels.every((value) => Number.isInteger(value) &&
            value >= Math.max(0, range?.min ?? 0) && value <= rawMax)) return;
        next = {
          ...next,
          type: "color",
          red: channels[0],
          green: channels[1],
          blue: channels[2],
          intensity: channels[3],
          colorChannelReceivedAt: {
            red: now,
            green: now,
            blue: now,
            intensity: now,
          },
          colorDataMode: "RGB I",
          colorRawReceivedAt: now,
          colorReceivedAt: null,
          colorModeStatus: "ready",
          rawColorStatus: "ready",
        };
        state.lastSampleAt = this._monotonicNow();
        state.switchState = "ready";
      } else if (device.type === "color" && mode === 0) {
        const state = device.colorModes;
        if (state && state.activeMode !== 0 && state.combinedStatus !== "ready") return;
        const metadata = device.modeMetadata?.[0];
        const format = metadata?.format;
        if (metadata?.name !== "COLOR" || format?.status !== "verified" ||
            format.dataSets !== 1 || format.dataType !== 0 || format.decimals !== 0 ||
            metadata.symbol !== "IDX" ||
            metadata.mapping?.status !== "received" || metadata.mapping.supportsNull !== true ||
            !Number.isFinite(metadata.rawRange?.min) || !Number.isFinite(metadata.rawRange?.max)) return;
        const rawColor = new DataView(message.buffer, message.byteOffset + 4, 1).getInt8(0);
        const color = normalizeEssentialLwp3ColorId(rawColor);
        if (color === null ||
            ((rawColor < metadata.rawRange.min || rawColor > metadata.rawRange.max) && rawColor !== -1)) {
          // Preserve the invalid byte for diagnosis, without refreshing the
          // valid color sample timestamp or producing a sensor edge.
          this._portValues[port] = {
            ...previous,
            type: "color",
            color: null,
            colorRawValue: rawColor,
            colorStatus: "invalid",
            colorReceivedAt: null,
            colorMode: 0,
            colorModeStatus: "invalid",
          };
          if (state) {
            state.lastSampleAt = this._monotonicNow();
            state.switchState = "ready";
          }
          return;
        }
        next = {
          ...next,
          type: "color",
          color,
          colorRawValue: rawColor,
          colorStatus: "valid",
          colorMode: 0,
          colorRawReceivedAt: null,
          colorModeStatus: state?.switchState || "ready",
          colorReceivedAt: now,
        };
        if (state) {
          state.lastSampleAt = this._monotonicNow();
          state.switchState = "ready";
          this._recordColorEdge(port, previous.color, color, state);
        } else {
          this._recordColorEdge(port, previous.color, color, null);
        }
      } else if (device.type === "color" && mode === 1) {
        const state = device.colorModes;
        const metadata = device.modeMetadata?.[1];
        const format = metadata?.format;
        if (state && state.activeMode !== 1 && state.combinedStatus !== "ready") return;
        if (metadata?.name !== "REFLT" || format?.status !== "verified" ||
            format.dataSets !== 1 || format.dataType !== 0 || metadata.symbol !== "PCT" ||
            !Number.isFinite(metadata.siRange?.min) || !Number.isFinite(metadata.siRange?.max)) return;
        const rawValue = new DataView(message.buffer, message.byteOffset + 4, 1).getInt8(0);
        const reflectedPercent = rawValue * Math.pow(10, -format.decimals);
        if (!Number.isFinite(reflectedPercent) || rawValue < metadata.rawRange?.min ||
            rawValue > metadata.rawRange?.max || reflectedPercent < metadata.siRange.min ||
            reflectedPercent > metadata.siRange.max || reflectedPercent < 0 || reflectedPercent > 100) return;
        next = {
          ...next,
          type: "color",
          reflection: reflectedPercent,
          reflectionPercent: reflectedPercent,
          reflectionRawValue: rawValue,
          reflectionUnit: "%",
          reflectionReceivedAt: now,
          colorMode: 1,
          colorModeStatus: "ready",
        };
        if (state) {
          state.lastSampleAt = this._monotonicNow();
          state.switchState = "ready";
        }
      } else if (
        device.type === "distance" &&
        mode === device.distanceMode &&
        ["awaiting-input-format-ack", "awaiting-sample", "ready"].includes(device.distanceModeStatus)
      ) {
        const metadata = device.modeMetadata?.[mode];
        const format = metadata?.format;
        const size = format?.dataType === 0 ? 1 : format?.dataType === 1 ? 2 :
          format?.dataType === 2 || format?.dataType === 3 ? 4 : 0;
        if (!size || format.status !== "verified" || format.dataSets !== 1 || message.length !== 4 + size) return;
        const view = new DataView(message.buffer, message.byteOffset + 4, size);
        const rawValue = format.dataType === 0 ? view.getInt8(0) :
          format.dataType === 1 ? view.getInt16(0, true) :
            format.dataType === 2 ? view.getInt32(0, true) : view.getFloat32(0, true);
        if (!Number.isFinite(rawValue)) return;
        const scale = Math.pow(10, -format.decimals);
        const value = rawValue * scale;
        const unit = String(metadata.symbol || "").toLowerCase();
        const millimeters = value * (unit === "m" ? 1000 : unit === "cm" ? 10 : unit === "mm" ? 1 : NaN);
        const inMetadataRange = Number.isFinite(value) && value >= metadata.siRange.min && value <= metadata.siRange.max;
        const millimeterLimit = mode === 0 ? 2000 : 300;
        const inPublicRange = Number.isFinite(millimeters) && millimeters >= 50 && millimeters <= millimeterLimit;
        const quality = rawValue < 0 ? "measurement-unavailable" :
          !inMetadataRange || !inPublicRange ? "out-of-range" : "valid";
        next = {
          ...next,
          type: "distance",
          rawValue,
          rawUnit: unit,
          value,
          unit,
          distanceMM: quality === "valid" && Number.isFinite(millimeters) ? millimeters : null,
          distance: quality === "valid" && Number.isFinite(millimeters) ? millimeters / 10 : null,
          distanceQuality: quality,
          quality,
          distanceModeMetadata: metadata,
          distanceModeStatus: "ready",
          distanceReceivedAt: now,
        };
        device.distanceModeStatus = "ready";
      } else if (device.type === "force" && mode === 0) {
        const metadata = device.modeMetadata?.[0];
        const format = metadata?.format;
        if (metadata?.name !== "FORCE" || format?.status !== "verified" ||
            format.dataSets !== 1 || format.dataType !== 0 || metadata.symbol !== "N") return;
        const force = new DataView(message.buffer, message.byteOffset + 4, 1).getInt8(0);
        const forceNewtons = force * Math.pow(10, -format.decimals);
        if (!Number.isFinite(forceNewtons) || force < metadata.rawRange?.min ||
            force > metadata.rawRange?.max || forceNewtons < metadata.siRange?.min ||
            forceNewtons > metadata.siRange?.max) return;
        next = {
          ...next,
          type: "force",
          force,
          forcePercent: force,
          forceNewtons,
          forceUnit: "N",
          pressed: forceNewtons > 0,
          forceReceivedAt: now,
        };
        if (Boolean(previous.pressed) !== Boolean(next.pressed)) {
          this._sensorEdges.add(
            `force:${port}:${next.pressed ? "pressed" : "released"}`
          );
        }
        if (
          !(previous.type === "force" && Number(previous.forceNewtons) > 5) &&
          forceNewtons > 5
        ) {
          this._sensorEdges.add(`force:${port}:hard pressed`);
        }
      } else if (device.type === "matrix3" && message.length >= 13) {
        next = {
          ...next,
          type: "matrix3",
          pixels: Array.from(message.slice(4, 13)),
          matrixReceivedAt: now,
        };
      } else {
        // Do not advance the sample timestamp for malformed or unexpected
        // values; attached-device metadata remains available independently.
        return;
      }
      next.sampleSource = "lwp3-spontaneous-notification";
      next.connectionGeneration = this._connectionGeneration;
      next.attachmentId = device.attachmentId;
      next.modeGeneration = this._sensorModeGenerations[port] || 0;
      const measurementKey = device.type === "motor"
        ? mode === 2 ? "relativePosition" : mode === 3 ? "absolutePosition" : "speed"
        : device.type === "color"
          ? mode === 0 ? "color" : mode === 1 ? "reflection" : "colorRaw"
          : device.type === "distance" ? "distance"
            : device.type === "force" ? "force" : device.type === "matrix3" ? "matrix" : null;
      next.measurementModeGenerations = {
        ...(next.measurementModeGenerations || {}),
        ...(measurementKey ? {[measurementKey]: next.modeGeneration} : {}),
        ...(device.type === "force" ? {pressed: next.modeGeneration} : {}),
      };
      const sensorTelemetry = this._recordNotificationSample(port, next, now);
      this._portValues[port] = {
        ...next,
        ...(sensorTelemetry ? {sensorTelemetry} : {}),
        receivedAt: now,
      };
      if (device.type === "motor" && mode === 3) {
        if (Number.isFinite(next.absolutePosition)) {
          this._recordAposSample(
            port,
            next.absolutePosition,
            "apos-single",
            next.absolutePositionReceivedAt
          );
        }
        const state = this._motorPositionModes[port];
        if (state) {
          this._updateMotorPositionDiagnostics(port, state);
          if (state.positionStreamMode === "apos-single") {
            if (state.combinedRequested) this._maybeConfigureCombinedPositionMode(port, state);
          }
        }
      }
      if (
        device.type === "motor" &&
        mode === 2 &&
        Number.isFinite(next.relativePosition)
      ) {
        this._recordRelativePositionSample(
          port,
          next.relativePosition,
          "pos-single",
          next.relativePositionReceivedAt
        );
      }
    }

    _recordColorEdge(port, previous, current, state = null) {
      const currentId = normalizeSpikeColorId(current);
      const previousId = normalizeSpikeColorId(previous);
      if (currentId === null) return;
      if (state && !state.colorBaselineSet) {
        state.colorBaselineSet = true;
        return;
      }
      if (currentId === previousId) return;
      this._sensorEdges.add(`color:${port}:${currentId}`);
    }

    _consumeSensorEdge(key) {
      if (!this._sensorEdges.has(key)) return false;
      this._sensorEdges.delete(key);
      return true;
    }
    _requirePort(value) {
      const port = String(value || "")
        .trim()
        .toUpperCase();
      if (port !== "A" && port !== "B") {
        throw this._unsupportedError(
          `port ${port || "(empty)"}; only ports A and B exist`
        );
      }
      return port;
    }

    _requireModel() {
      if (this._systemType !== 0x83) {
        throw this._unsupportedError(
          this._systemType === null
            ? "commands until a trusted LWP3 System Type response is received"
            : `hub System Type 0x${this._systemType.toString(16)}; this LWP3 backend requires SPIKE Essential (0x83)`
        );
      }
      if (!this.isConnected())
        throw new Error("SPIKE Essential is not connected");
    }

    _motorAngleOperationGuard(port, attachmentId, generation) {
      return () => this.isConnected() &&
        this._devices[port]?.type === "motor" &&
        this._devices[port]?.attachmentId === attachmentId &&
        generation === (this._motorAngleGenerations[port] || 0);
    }

    _assertMotorAngleOperationCurrent(isValid, message) {
      if (typeof isValid === "function" && !isValid()) {
        throw this._motorAngleCancelledError(message);
      }
    }

    _output(port, subcommand, payload, feedback = true, options = {}) {
      const normalizedPort = this._requirePort(port);
      this._assertMotorAngleOperationCurrent(
        options.isValid,
        "Motor command was cancelled before transmission"
      );
      const portId = normalizedPort === "A" ? 0 : 1;
      const message = [
        6 + payload.length,
        0,
        LWP3.OUTPUT,
        portId,
        feedback ? 0x11 : 0x10,
        subcommand,
        ...payload,
      ];
      return this._send(message, {
        priority: this._devices[normalizedPort]?.type === "motor" ? 100 : 60,
        ...(typeof options.isValid === "function" ? {isValid: options.isValid} : {}),
      });
    }

    _int32(value) {
      const n = Math.trunc(Number(value) || 0) | 0;
      return [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];
    }

    _stopMode(value) {
      const mode = Number.isInteger(value)
        ? ["coast", "brake", "hold"][value]
        : String(value ?? "brake").toLowerCase();
      if (!["coast", "brake", "hold"].includes(mode)) {
        throw this._unsupportedError(`stop mode ${mode}`);
      }
      return mode;
    }

    _stopMotor(port, stopMode = "brake") {
      const mode = this._stopMode(stopMode);
      const attachmentId = this._devices[port]?.attachmentId ?? null;
      this._cancelMotorAnglePort(
        port,
        "Absolute angle move cancelled by motor stop"
      );
      const stop = mode === "hold"
        ? this._output(port, LWP3Output.START_SPEED, [0, 100, 0])
        : this._output(port, LWP3Output.WRITE_DIRECT_MODE_DATA, [
          0,
          mode === "brake" ? 127 : 0,
        ]);
      return stop.then((result) => {
        if (
          attachmentId !== null &&
          this._devices[port]?.attachmentId === attachmentId
        ) {
          this._motorOutputActive[port] = false;
        }
        return result;
      });
    }

    _motorAngleCancelledError(message) {
      return Object.assign(new Error(message), {
        code: "ERR_MOTOR_ANGLE_CANCELLED",
      });
    }

    _cancelMotorAnglePort(port, reason) {
      if (!SpikePorts.includes(port)) return;
      this._motorAngleGenerations[port] =
        (this._motorAngleGenerations[port] || 0) + 1;
      const error = this._motorAngleCancelledError(reason);
      this._absolutePositionWaiters[port]?.reject(error);
      this._relativePositionWaiters[port]?.reject(error);
      this._outputFeedbackWaiters[port]?.reject(error);
    }

    _cancelAllMotorAngleOperations(reason) {
      for (const port of ["A", "B"]) this._cancelMotorAnglePort(port, reason);
    }

    _queueMotorAngleOperation(port, operation) {
      const generation = this._motorAngleGenerations[port] || 0;
      const previous = this._motorAngleQueues[port] || Promise.resolve();
      const current = previous.catch(() => {}).then(() => {
        if (generation !== (this._motorAngleGenerations[port] || 0)) {
          throw this._motorAngleCancelledError(
            "Absolute angle move cancelled before it started"
          );
        }
        return operation(generation);
      });
      this._motorAngleQueues[port] = current.catch(() => {});
      return current;
    }

    _isCurrentPositionNotificationSample(port, attachmentId, mode, sample) {
      const stream = this._notificationStreams[port];
      const activeMode = Array.isArray(stream?.mode)
        ? stream.mode.includes(mode)
        : stream?.mode === mode;
      const currentModeGeneration = this._sensorModeGenerations[port] || 0;
      return Boolean(
        stream &&
        stream.connectionGeneration === this._connectionGeneration &&
        stream.attachmentId === attachmentId &&
        stream.modeGeneration === currentModeGeneration &&
        activeMode &&
        sample?.sampleSource?.startsWith("lwp3-spontaneous-") &&
        sample.connectionGeneration === this._connectionGeneration &&
        sample.attachmentId === attachmentId &&
        sample.modeGeneration === stream.modeGeneration
      );
    }

    async _requestFreshApos(port, attachmentId, generation, options = {}) {
      const device = this._devices[port];
      const state = this._motorPositionModes[port];
      if (!device || device.attachmentId !== attachmentId || !state ||
          state.attachmentId !== attachmentId) {
        throw this._motorAngleCancelledError(
          "Motor attachment changed before APOS read"
        );
      }
      let streamMode = null;
      if (
        state.positionStreamMode === "apos-single" &&
        this._portModes[port] === 3 &&
        this._inputFormats[port]?.mode === 3 &&
        this._inputFormats[port]?.status === "acknowledged"
      ) {
        streamMode = "apos-single";
      } else if (
        state.combinedStatus === "ready" &&
        state.combinedModes?.includes(3)
      ) {
        streamMode = "apos-combined";
      }
      if (!streamMode) {
        throw Object.assign(
          new Error(`APOS input mode is not ready on motor port ${port}`),
          { code: "ERR_APOS_MODE_UNAVAILABLE" }
        );
      }
      if (generation !== (this._motorAngleGenerations[port] || 0)) {
        throw this._motorAngleCancelledError(
          "Absolute angle move cancelled before APOS read"
        );
      }

      const currentSequence = this._absolutePositionSequences[port] || 0;
      const baselineSequence = Number.isInteger(options.afterSequence)
        ? options.afterSequence
        : currentSequence;
      const requestedAt = Number.isFinite(options.afterReceivedAt)
        ? options.afterReceivedAt
        : Date.now();
      const cached = this._portValues[port];
      const cachedSequence = Number(cached?.absolutePositionSequence);
      const cachedSourceMatches =
        (streamMode === "apos-single" && cached?.absolutePositionSampleSource === "apos-single") ||
        (streamMode === "apos-combined" && cached?.absolutePositionSampleSource === "apos-combined");
      const cachedAfterBaseline = Number.isInteger(options.afterSequence)
        ? Number.isFinite(cachedSequence) && cachedSequence > baselineSequence &&
          cached.absolutePositionReceivedAt >= requestedAt
        : !options.requireFresh;
      const matchesExpectedValue = (value) => {
        if (typeof options.matchesValue === "function") {
          return options.matchesValue(value);
        }
        return !Number.isFinite(options.expectedValue) ||
          value === options.expectedValue;
      };
      if (
        cachedAfterBaseline && cachedSourceMatches &&
        this._isCurrentPositionNotificationSample(port, attachmentId, 3, cached) &&
        Number.isFinite(cached?.absolutePosition) &&
        Number.isFinite(cached.absolutePositionReceivedAt) &&
        matchesExpectedValue(cached.absolutePosition)
      ) {
        return {
          value: cached.absolutePosition,
          receivedAt: cached.absolutePositionReceivedAt,
          sequence: cachedSequence,
          cached: true,
        };
      }
      let waiter;
      const samplePromise = new Promise((resolve, reject) => {
        waiter = {
          attachmentId,
          baselineSequence,
          generation,
          requestedAt,
          streamMode,
          expectedValue: options.expectedValue,
          matchesValue: options.matchesValue,
          lastObservedValue: null,
          resolve: (sample) => {
            if (waiter.timer) clearTimeout(waiter.timer);
            if (this._absolutePositionWaiters[port] === waiter) {
              delete this._absolutePositionWaiters[port];
            }
            resolve(sample);
          },
          reject: (error) => {
            if (waiter.timer) clearTimeout(waiter.timer);
            if (this._absolutePositionWaiters[port] === waiter) {
              delete this._absolutePositionWaiters[port];
            }
            reject(error);
          },
          timer: null,
        };
        waiter.timer = setTimeout(() => {
          waiter.reject(
            Object.assign(
              new Error(`Fresh APOS reading timed out on motor port ${port}`),
              { code: "ERR_APOS_READ_TIMEOUT", lastObservedValue: waiter.lastObservedValue }
            )
          );
        }, 1000);
        this._absolutePositionWaiters[port] = waiter;
      });
      samplePromise.catch(() => {});

      // Wait for the next spontaneous APOS notification. LWP3 has no value
      // request ID, and the host never requests a sensor sample directly.
      return samplePromise;
    }

    async _requestFreshRelativePosition(port, attachmentId, generation, options = {}) {
      const device = this._devices[port];
      const state = this._motorPositionModes[port];
      if (
        !device ||
        device.attachmentId !== attachmentId ||
        !state ||
        state.attachmentId !== attachmentId
      ) {
        throw this._motorAngleCancelledError(
          "Motor attachment changed before POS read"
        );
      }
      let streamMode = null;
      if (
        state.positionStreamMode === "pos-single" &&
        this._portModes[port] === 2 &&
        this._inputFormats[port]?.mode === 2 &&
        this._inputFormats[port]?.status === "acknowledged"
      ) {
        streamMode = "pos-single";
      } else if (
        state.combinedStatus === "ready" &&
        state.combinedModes?.includes(2)
      ) {
        streamMode = "pos-combined";
      }
      if (!streamMode) {
        throw Object.assign(
          new Error(`POS input mode is not ready on motor port ${port}`),
          {code: "ERR_POS_MODE_UNAVAILABLE"}
        );
      }
      if (generation !== (this._motorAngleGenerations[port] || 0)) {
        throw this._motorAngleCancelledError(
          "Relative position move cancelled before POS read"
        );
      }

      const currentSequence = this._relativePositionSequences[port] || 0;
      const baselineSequence = Number.isInteger(options.afterSequence)
        ? options.afterSequence
        : currentSequence;
      const requestedAt = Number.isFinite(options.afterReceivedAt)
        ? options.afterReceivedAt
        : Date.now();
      const cached = this._portValues[port];
      const cachedSequence = Number(cached?.relativePositionSequence);
      const cachedSourceMatches =
        (streamMode === "pos-single" && cached?.relativePositionSampleSource === "pos-single") ||
        (streamMode === "pos-combined" && cached?.relativePositionSampleSource === "pos-combined");
      const cachedAfterBaseline = Number.isInteger(options.afterSequence)
        ? Number.isFinite(cachedSequence) && cachedSequence > baselineSequence &&
          cached.relativePositionReceivedAt >= requestedAt
        : !options.requireFresh;
      const matchesExpectedValue = (value) => {
        if (typeof options.matchesValue === "function") {
          return options.matchesValue(value);
        }
        return !Number.isFinite(options.expectedValue) ||
          value === options.expectedValue;
      };
      if (
        cachedAfterBaseline && cachedSourceMatches &&
        this._isCurrentPositionNotificationSample(port, attachmentId, 2, cached) &&
        Number.isFinite(cached?.relativePosition) &&
        Number.isFinite(cached.relativePositionReceivedAt) &&
        matchesExpectedValue(cached.relativePosition)
      ) {
        return {
          value: cached.relativePosition,
          receivedAt: cached.relativePositionReceivedAt,
          sequence: cachedSequence,
          cached: true,
        };
      }
      let waiter;
      const samplePromise = new Promise((resolve, reject) => {
        waiter = {
          attachmentId,
          baselineSequence,
          generation,
          requestedAt,
          streamMode,
          expectedValue: options.expectedValue,
          matchesValue: options.matchesValue,
          lastObservedValue: null,
          resolve: (sample) => {
            if (waiter.timer) clearTimeout(waiter.timer);
            if (this._relativePositionWaiters[port] === waiter) {
              delete this._relativePositionWaiters[port];
            }
            resolve(sample);
          },
          reject: (error) => {
            if (waiter.timer) clearTimeout(waiter.timer);
            if (this._relativePositionWaiters[port] === waiter) {
              delete this._relativePositionWaiters[port];
            }
            reject(error);
          },
          timer: null,
        };
        waiter.timer = setTimeout(() => {
          waiter.reject(
            Object.assign(
              new Error(`Fresh POS reading timed out on motor port ${port}`),
              {
                code: Number.isFinite(options.expectedValue)
                  ? "ERR_MOTOR_POSITION_RESET_UNCONFIRMED"
                  : "ERR_POS_READ_TIMEOUT",
                lastObservedValue: waiter.lastObservedValue,
                expectedValue: options.expectedValue,
              }
            )
          );
        }, 1000);
        this._relativePositionWaiters[port] = waiter;
      });
      samplePromise.catch(() => {});

      // Wait for the next spontaneous POS notification. No host-side value
      // read is sent; the cached stream is shared with UI and Scratch.
      return samplePromise;
    }

    _recordAposSample(port, value, source, receivedAt) {
      const sequence = (this._absolutePositionSequences[port] || 0) + 1;
      this._absolutePositionSequences[port] = sequence;
      this._portValues[port] = {
        ...(this._portValues[port] || {}),
        absolutePositionSequence: sequence,
        absolutePositionSampleSource: source,
      };
      const waiter = this._absolutePositionWaiters[port];
      if (
        !waiter ||
        waiter.attachmentId !== this._devices[port]?.attachmentId ||
        waiter.generation !== (this._motorAngleGenerations[port] || 0) ||
        waiter.baselineSequence >= sequence ||
        receivedAt < waiter.requestedAt ||
        !Number.isFinite(value)
      ) return;
      const sourceMatches =
        (waiter.streamMode === "apos-single" && source === "apos-single") ||
        (waiter.streamMode === "apos-combined" &&
          source === "apos-combined");
      const expectedMatches = typeof waiter.matchesValue === "function"
        ? waiter.matchesValue(value)
        : !Number.isFinite(waiter.expectedValue) || value === waiter.expectedValue;
      if (sourceMatches && expectedMatches) {
        waiter.resolve({ value, receivedAt, sequence });
      } else if (Number.isFinite(value)) {
        waiter.lastObservedValue = value;
      }
    }

    _recordRelativePositionSample(port, value, source, receivedAt) {
      const sequence = (this._relativePositionSequences[port] || 0) + 1;
      this._relativePositionSequences[port] = sequence;
      this._portValues[port] = {
        ...(this._portValues[port] || {}),
        relativePositionSequence: sequence,
        relativePositionSampleSource: source,
      };
      const waiter = this._relativePositionWaiters[port];
      if (
        !waiter ||
        waiter.attachmentId !== this._devices[port]?.attachmentId ||
        waiter.generation !== (this._motorAngleGenerations[port] || 0) ||
        waiter.baselineSequence >= sequence ||
        receivedAt < waiter.requestedAt ||
        !Number.isFinite(value)
      ) return;
      const sourceMatches =
        (waiter.streamMode === "pos-single" && source === "pos-single") ||
        (waiter.streamMode === "pos-combined" && source === "pos-combined");
      const expectedMatches = typeof waiter.matchesValue === "function"
        ? waiter.matchesValue(value)
        : !Number.isFinite(waiter.expectedValue) || value === waiter.expectedValue;
      if (sourceMatches && expectedMatches) {
        waiter.resolve({value, receivedAt, sequence});
      } else if (Number.isFinite(value)) {
        waiter.lastObservedValue = value;
      }
    }

    _waitForMotorOutputFeedback(
      port,
      attachmentId,
      generation,
      timeoutMs,
      positionMode = null
    ) {
      if (this._outputFeedbackWaiters[port]) {
        return Promise.reject(
          new Error(`A motor command is already awaiting feedback on port ${port}`)
        );
      }
      return new Promise((resolve, reject) => {
        let waiter;
        const settle = (fn, value) => {
          if (waiter.timer) clearTimeout(waiter.timer);
          if (this._outputFeedbackWaiters[port] === waiter) {
            delete this._outputFeedbackWaiters[port];
          }
          fn(value);
        };
        waiter = {
          attachmentId,
          generation,
          requestedAtMonotonic: this._monotonicNow(),
          sawProgress: false,
          positionMode,
          positionSequenceAtProgress: null,
          progressAt: null,
          resolve: (value) => settle(resolve, value),
          reject: (error) => settle(reject, error),
          timer: setTimeout(() => {
            waiter.reject(
              Object.assign(
                new Error(`Motor command feedback timed out on port ${port}`),
                { code: "ERR_MOTOR_COMMAND_FEEDBACK_TIMEOUT" }
              )
            );
          }, timeoutMs),
        };
        this._outputFeedbackWaiters[port] = waiter;
      });
    }

    _handleOutputCommandFeedback(message) {
      if (message.length < 5 || (message.length - 3) % 2 !== 0) {
        this._recordCommunicationError(
          "malformed LWP3 Port Output Command Feedback"
        );
        return;
      }
      for (let offset = 3; offset < message.length; offset += 2) {
        const port = message[offset] === 0
          ? "A"
          : message[offset] === 1
            ? "B"
            : null;
        if (!port) continue;
        const status = message[offset + 1];
        const waiter = this._outputFeedbackWaiters[port];
        const device = this._devices[port];
        if (!waiter) continue;
        if (
          !device ||
          device.type !== "motor" ||
          waiter.attachmentId !== device.attachmentId ||
          waiter.generation !== (this._motorAngleGenerations[port] || 0)
        ) {
          waiter.reject(
            this._motorAngleCancelledError(
              "Motor changed before output feedback arrived"
            )
          );
          continue;
        }
        if (status & 0x04) {
          waiter.reject(
            Object.assign(
              new Error(`Motor command was discarded on port ${port}`),
              { code: "ERR_MOTOR_COMMAND_DISCARDED" }
            )
          );
          continue;
        }
        if (status & 0x10) {
          waiter.reject(
            Object.assign(
              new Error(`Motor command buffer is busy on port ${port}`),
              { code: "ERR_MOTOR_COMMAND_BUSY" }
            )
          );
          continue;
        }
        if (status & 0x01 && !waiter.sawProgress) {
          waiter.sawProgress = true;
          waiter.progressAt = Date.now();
          if (waiter.positionMode === 3) {
            waiter.positionSequenceAtProgress =
              this._absolutePositionSequences[port] || 0;
          } else if (waiter.positionMode === 2) {
            waiter.positionSequenceAtProgress =
              this._relativePositionSequences[port] || 0;
          }
        }
        if (waiter.sawProgress && status & 0x01) {
          this._motorOutputActive[port] = true;
        }
        // 0x82 carries only port/status, not a command ID. Require evidence
        // that this waiter's own output entered progress before accepting a
        // completion bit; otherwise a delayed completion from a cancelled
        // command could settle a newer move on the same port.
        if ((status & 0x02) && waiter.sawProgress) {
          this._motorOutputActive[port] = false;
          const latencyMs = Math.max(0, this._monotonicNow() - waiter.requestedAtMonotonic);
          this._recordMotorCommandLatency(port, latencyMs);
          waiter.resolve({
            status,
            receivedAt: Date.now(),
            latencyMs,
            positionMode: waiter.positionMode,
            positionSequenceAtProgress: waiter.positionSequenceAtProgress,
            progressAt: waiter.progressAt,
          });
        }
        // 0x08 (idle) alone is not proof that this requested command completed.
      }
    }

    // LWP3 GotoAbsolutePosition targets a cumulative encoder position and
    // has NO direction parameter. Using it for magnetic APOS (0-359 degrees)
    // causes wrong/long moves. A fresh APOS reading plus StartSpeedForDegrees
    // reproduces the three SPIKE app path choices without a position reset.
    async _runMotorToAbsoluteAngle(port, params, speed, stopMode) {
      this._requireMotor(port);
      return this._queueMotorAngleOperation(port, (generation) =>
        this._runMotorToAbsoluteAngleNow(
          port,
          params,
          speed,
          stopMode,
          generation
        )
      );
    }

    async _runMotorToAbsoluteAngleNow(
      port,
      params,
      speed,
      stopMode,
      generation
    ) {
      this._requireModel();
      this._requireMotor(port);
      const attachmentId = this._devices[port]?.attachmentId;
      const speedPercent = Math.trunc(Math.abs(Number(speed)));
      if (!Number.isFinite(speedPercent) || speedPercent === 0) {
        throw Object.assign(
          new Error("Motor speed must be greater than zero for an angle move"),
          { code: "ERR_MOTOR_SPEED_ZERO" }
        );
      }
      const requestedPosition = Number(params.position);
      if (!Number.isFinite(requestedPosition)) {
        throw this._unsupportedError("motor target position must be numeric");
      }
      const target = ((Math.trunc(requestedPosition) % 360) + 360) % 360;
      const initial = await this._requestFreshApos(
        port,
        attachmentId,
        generation
      );
      this._requireModel();
      this._requireMotor(port);
      if (
        this._devices[port]?.attachmentId !== attachmentId ||
        generation !== (this._motorAngleGenerations[port] || 0)
      ) {
        throw this._motorAngleCancelledError(
          "Motor changed while reading its absolute angle"
        );
      }
      const path = params.path ?? "shortest";
      const delta = motorAngleDelta(initial.value, target, path);
      const degrees = Math.round(Math.abs(delta));
      if (degrees === 0) return;

      const acceleration = this._rampPreset(
        params.acceleration_profile ?? this._motorSettings[port]?.acceleration
      );
      const deceleration = this._rampPreset(
        params.deceleration_profile ?? acceleration
      );
      const isValid = this._motorAngleOperationGuard(
        port,
        attachmentId,
        generation
      );
      await this._configureRampProfile(port, acceleration, deceleration, {isValid});
      this._assertMotorAngleOperationCurrent(
        isValid,
        "Absolute angle move cancelled while setting its ramp profile"
      );
      const directedSpeed = Math.min(100, speedPercent) * (delta > 0 ? 1 : -1);
      const estimatedMotionMs =
        (degrees / (Math.max(1, speedPercent) * 3.6)) * 1000;
      const completionTimeoutMs = Math.min(
        120000,
        Math.max(5000, Math.ceil(estimatedMotionMs * 4 + 5000))
      );
      const feedback = this._waitForMotorOutputFeedback(
        port,
        attachmentId,
        generation,
        completionTimeoutMs,
        3
      );
      feedback.catch(() => {});
      let feedbackResult;
      try {
        const results = await Promise.all([
          this._output(port, LWP3Output.START_SPEED_FOR_DEGREES, [
            ...this._int32(degrees),
            directedSpeed & 0xff,
            100,
            stopMode === "coast" ? 0 : stopMode === "hold" ? 126 : 127,
            0x11,
          ], true, {isValid}).then((result) => {
            this._motorOutputActive[port] = true;
            return result;
          }),
          feedback,
        ]);
        feedbackResult = results[1];
      } catch (error) {
        this._outputFeedbackWaiters[port]?.reject(error);
        throw error;
      }
      if (
        this._devices[port]?.attachmentId !== attachmentId ||
        generation !== (this._motorAngleGenerations[port] || 0)
      ) {
        throw this._motorAngleCancelledError(
          "Motor changed before absolute angle verification"
        );
      }
      const final = await this._requestFreshApos(
        port,
        attachmentId,
        generation,
        {
          requireFresh: true,
          afterSequence: feedbackResult.positionSequenceAtProgress,
          afterReceivedAt: feedbackResult.progressAt,
          matchesValue: (value) => {
            const normalized = ((value % 360) + 360) % 360;
            const error = Math.min(
              (normalized - target + 360) % 360,
              (target - normalized + 360) % 360
            );
            return error <= 5;
          },
        }
      );
      const actual = ((final.value % 360) + 360) % 360;
      const error = Math.min(
        (actual - target + 360) % 360,
        (target - actual + 360) % 360
      );
      if (error > 5) {
        throw Object.assign(
          new Error(
            `Motor stopped ${error.toFixed(1)} degrees from target on port ${port}`
          ),
          { code: "ERR_MOTOR_ANGLE_NOT_REACHED" }
        );
      }
    }

    _rampPreset(value, fallback = "medium") {
      const preset = String(value ?? fallback).trim().toLowerCase();
      if (!Object.prototype.hasOwnProperty.call(ESSENTIAL_PROFILE_MS, preset)) {
        throw this._unsupportedError(`motor ramp preset ${preset}`);
      }
      return preset;
    }

    async _configureRampProfile(
      port,
      acceleration,
      deceleration = acceleration,
      options = {}
    ) {
      this._requireMotor(port);
      this._assertMotorAngleOperationCurrent(
        options.isValid,
        "Motor command cancelled before ramp configuration"
      );
      const device = this._devices[port];
      const attachmentId = device.attachmentId;
      const accelerationPreset = this._rampPreset(acceleration);
      const decelerationPreset = this._rampPreset(deceleration);
      const accelerationMs = ESSENTIAL_PROFILE_MS[accelerationPreset];
      const decelerationMs = ESSENTIAL_PROFILE_MS[decelerationPreset];
      const cached = this._rampProfiles[port];
      if (
        cached?.attachmentId === attachmentId &&
        cached.accelerationMs === accelerationMs &&
        cached.decelerationMs === decelerationMs
      ) return 0x11;

      const profileNo = 1;
      const encodeTime = (time) => [time & 0xff, (time >> 8) & 0xff, profileNo];
      // LWP3 output subcommands 0x05/0x06 configure acceleration/deceleration
      // time profiles. UseProfile 0x11 below selects profile 1 for both ramps.
      await this._output(
        port,
        LWP3Output.SET_ACCELERATION_TIME,
        encodeTime(accelerationMs),
        false,
        {isValid: options.isValid}
      );
      this._assertMotorAngleOperationCurrent(
        options.isValid,
        "Motor command cancelled during acceleration setup"
      );
      await this._output(
        port,
        LWP3Output.SET_DECELERATION_TIME,
        encodeTime(decelerationMs),
        false,
        {isValid: options.isValid}
      );
      if (this._devices[port]?.attachmentId !== attachmentId ||
          (options.isValid && !options.isValid())) {
        throw this._motorAngleCancelledError(
          "Motor operation changed while setting its ramp profile"
        );
      }
      this._rampProfiles[port] = {
        attachmentId,
        accelerationMs,
        decelerationMs,
        profileNo,
      };
      return 0x11;
    }

    async _configureRampProfiles(ports, acceleration, deceleration = acceleration) {
      const uniquePorts = [...new Set(ports)].filter(
        (port) => this._devices[port]?.type === "motor"
      );
      await Promise.all(
        uniquePorts.map((port) =>
          this._configureRampProfile(port, acceleration, deceleration)
        )
      );
    }

    async _runMotorToRelativePosition(port, params, speed, stopMode) {
      this._requireMotor(port);
      return this._queueMotorAngleOperation(port, (generation) =>
        this._runMotorToRelativePositionNow(
          port,
          params,
          speed,
          stopMode,
          generation
        )
      );
    }

    async _runMotorToRelativePositionNow(
      port,
      params,
      speed,
      stopMode,
      generation
    ) {
      this._requireModel();
      this._requireMotor(port);
      const attachmentId = this._devices[port]?.attachmentId;
      const speedPercent = Math.trunc(Math.abs(Number(speed)));
      const target = Number(params.position);
      if (!Number.isFinite(speedPercent) || speedPercent === 0) {
        throw Object.assign(
          new Error("Motor speed must be greater than zero for a position move"),
          {code: "ERR_MOTOR_SPEED_ZERO"}
        );
      }
      if (!Number.isFinite(target) || Math.abs(target) > 2147483647) {
        throw this._unsupportedError("relative target position must be a 32-bit number");
      }
      const isValid = this._motorAngleOperationGuard(
        port,
        attachmentId,
        generation
      );
      await this._ensureMotorPositionMode(port, 2);
      this._assertMotorAngleOperationCurrent(
        isValid,
        "Relative angle move cancelled while selecting POS"
      );
      try {
      const initial = await this._requestFreshRelativePosition(
        port,
        attachmentId,
        generation
      );
      if (
        this._devices[port]?.attachmentId !== attachmentId ||
        generation !== (this._motorAngleGenerations[port] || 0)
      ) {
        throw this._motorAngleCancelledError(
          "Motor changed while reading its relative position"
        );
      }
      const delta = Math.trunc(target) - Math.trunc(initial.value);
      if (delta === 0) return;
      const degrees = Math.abs(delta);
      const acceleration = this._rampPreset(
        params.acceleration_profile ?? this._motorSettings[port]?.acceleration
      );
      const deceleration = this._rampPreset(
        params.deceleration_profile ?? acceleration
      );
      const useProfile = await this._configureRampProfile(
        port,
        acceleration,
        deceleration,
        {isValid}
      );
      this._assertMotorAngleOperationCurrent(
        isValid,
        "Relative angle move cancelled while setting its ramp profile"
      );
      const estimatedMotionMs =
        (degrees / (Math.max(1, speedPercent) * 3.6)) * 1000;
      const completionTimeoutMs = Math.min(
        120000,
        Math.max(5000, Math.ceil(estimatedMotionMs * 4 + 5000))
      );
      const feedback = this._waitForMotorOutputFeedback(
        port,
        attachmentId,
        generation,
        completionTimeoutMs,
        2
      );
      feedback.catch(() => {});
      let feedbackResult;
      try {
        const results = await Promise.all([
          this._output(port, LWP3Output.START_SPEED_FOR_DEGREES, [
            ...this._int32(degrees),
            (Math.min(100, speedPercent) * (delta > 0 ? 1 : -1)) & 0xff,
            100,
            stopMode === "coast" ? 0 : stopMode === "hold" ? 126 : 127,
            useProfile,
          ], true, {isValid}).then((result) => {
            this._motorOutputActive[port] = true;
            return result;
          }),
          feedback,
        ]);
        feedbackResult = results[1];
      } catch (error) {
        this._outputFeedbackWaiters[port]?.reject(error);
        throw error;
      }
      if (
        this._devices[port]?.attachmentId !== attachmentId ||
        generation !== (this._motorAngleGenerations[port] || 0)
      ) {
        throw this._motorAngleCancelledError(
          "Motor changed before relative target verification"
        );
      }
      const final = await this._requestFreshRelativePosition(
        port,
        attachmentId,
        generation,
        {
          requireFresh: true,
          afterSequence: feedbackResult.positionSequenceAtProgress,
          afterReceivedAt: feedbackResult.progressAt,
          matchesValue: (value) => Math.abs(value - target) <= 5,
        }
      );
      if (Math.abs(final.value - target) > 5) {
        throw Object.assign(
          new Error(
            `Motor stopped ${Math.abs(final.value - target).toFixed(1)} degrees from relative target on port ${port}`
          ),
          {code: "ERR_MOTOR_RELATIVE_TARGET_NOT_REACHED"}
        );
      }
      } finally {
        if (this._devices[port]?.attachmentId === attachmentId && this.isConnected()) {
          await this._ensureMotorPositionMode(port, 3);
        }
      }
    }

    async _resetMotorPosition(port, position) {
      this._requireMotor(port);
      const target = Number(position);
      if (!Number.isInteger(target) || target < -2147483648 || target > 2147483647) {
        throw this._unsupportedError("reset position must be a signed 32-bit integer");
      }
      return this._queueMotorAngleOperation(port, generation =>
        this._resetMotorPositionNow(port, target, generation)
      );
    }

    async _resetMotorPositionNow(port, position, generation) {
      this._requireMotor(port);
      const device = this._devices[port];
      const attachmentId = device.attachmentId;
      const isValid = this._motorAngleOperationGuard(
        port,
        attachmentId,
        generation
      );
      await this._ensureMotorPositionMode(port, 2);
      this._assertMotorAngleOperationCurrent(
        isValid,
        "Motor changed during POS reset setup"
      );
      const previous = this._portValues[port] || {};
      if (this._devices[port]?.attachmentId !== attachmentId) {
        throw this._motorAngleCancelledError("Motor changed during POS reset setup");
      }
      const resetState = {
        ...previous,
        connected: true,
        positionMode: "POS",
        relativePosition: null,
        relativePositionReceivedAt: null,
        degreesCounted: null,
        speed: null,
        receivedAt: null,
        positionResetPending: true,
        positionResetStatus: "pending",
        positionResetTarget: position,
        positionResetReadRequestedAt: null,
      };
      this._portValues[port] = resetState;
      try {
        const feedback = this._waitForMotorOutputFeedback(
          port,
          attachmentId,
          generation,
          1500,
          2
        );
        feedback.catch(() => {});
        const [, feedbackResult] = await Promise.all([
          this._output(port, LWP3Output.WRITE_DIRECT_MODE_DATA, [
            2,
            ...this._int32(position),
          ], true, {isValid}),
          feedback,
        ]);
        this._assertMotorAngleOperationCurrent(
          isValid,
          "Motor changed before POS reset confirmation"
        );
        if (!Number.isFinite(feedbackResult.positionSequenceAtProgress) ||
            !Number.isFinite(feedbackResult.progressAt)) {
          throw this._motorAngleCancelledError("Motor changed during POS reset");
        }
        const sample = await this._requestFreshRelativePosition(
          port,
          attachmentId,
          generation,
          {
            requireFresh: true,
            afterSequence: feedbackResult.positionSequenceAtProgress,
            afterReceivedAt: feedbackResult.progressAt,
            expectedValue: position,
          }
        );
        this._assertMotorAngleOperationCurrent(
          isValid,
          "Motor changed after POS reset"
        );
        this._portValues[port] = {
          ...this._portValues[port],
          positionResetPending: false,
          positionResetStatus: "confirmed-by-pos-sample",
          positionResetReadRequestedAt: sample.receivedAt,
        };
      } catch (error) {
        if (this._devices[port]?.attachmentId === attachmentId &&
            this._portValues[port]?.positionResetTarget === position &&
            this._portValues[port]?.positionResetPending === true) {
          this._portValues[port] = {
            ...resetState,
            positionResetPending: false,
            positionResetStatus: "unconfirmed",
            positionResetLastObservedValue: Number.isFinite(error?.lastObservedValue)
              ? error.lastObservedValue
              : null,
            relativePosition: null,
            relativePositionReceivedAt: null,
            degreesCounted: null,
            receivedAt: null,
          };
        }
        throw error;
      } finally {
        if (isValid() && this._devices[port]?.attachmentId === attachmentId) {
          await this._ensureMotorPositionMode(port, 3);
        }
      }
    }

    sendCommand(method, params = {}) {
      try {
        this._requireModel();
        const p = params || {};
        const port = p.port ? this._requirePort(p.port) : "";
        const speed = Math.max(
          -100,
          Math.min(100, Math.round(Number(p.speed) || 0))
        );
        const stopMode = this._stopMode(
          p.stop_mode ??
            p.stop ??
            (port ? this._motorSettings[port].stopMode : "brake")
        );
        switch (method) {
          case "scratch.motor_start":
          case "scratch.motor_set_speed": {
            this._requireMotor(port);
            const acceleration = this._rampPreset(
              p.acceleration_profile ?? this._motorSettings[port].acceleration
            );
            return this._configureRampProfile(port, acceleration).then((profile) =>
              this._output(port, LWP3Output.START_SPEED, [
                speed & 0xff,
                100,
                profile,
              ]).then((result) => {
                this._motorOutputActive[port] = speed !== 0;
                return result;
              })
            );
          }
          case "scratch.motor_power":
            this._requireMotor(port);
            {
              const power = Math.max(-100, Math.min(100, Math.round(Number(p.power) || 0)));
              return this._output(port, LWP3Output.WRITE_DIRECT_MODE_DATA, [
                0,
                power & 0xff,
              ]).then((result) => {
                this._motorOutputActive[port] = power !== 0;
                return result;
              });
            }
          case "scratch.motor_stop":
            this._requireMotor(port);
            return this._stopMotor(port, stopMode);
          case "scratch.motor_run_for_degrees": {
            this._requireMotor(port);
            const degrees = Math.max(
              -36000,
              Math.min(36000, Math.trunc(Number(p.degrees) || 0))
            );
            const direction = Math.sign(degrees) || 1;
            const acceleration = this._rampPreset(
              p.acceleration_profile ?? this._motorSettings[port].acceleration
            );
            const deceleration = this._rampPreset(
              p.deceleration_profile ?? acceleration
            );
            return this._configureRampProfile(port, acceleration, deceleration).then((profile) =>
              this._output(port, LWP3Output.START_SPEED_FOR_DEGREES, [
                ...this._int32(Math.abs(degrees)),
                (Math.abs(speed) * direction) & 0xff,
                100,
                stopMode === "coast" ? 0 : stopMode === "hold" ? 126 : 127,
                profile,
              ]).then((result) => {
                this._motorOutputActive[port] = degrees !== 0;
                return result;
              })
            );
          }
          case "scratch.motor_run_timed": {
            this._requireMotor(port);
            const ms = Math.max(
              10,
              Math.min(60000, Math.trunc(Number(p.time) || 10))
            );
            const units = Math.ceil(ms / 10);
            const acceleration = this._rampPreset(
              p.acceleration_profile ?? this._motorSettings[port].acceleration
            );
            const deceleration = this._rampPreset(
              p.deceleration_profile ?? acceleration
            );
            return this._configureRampProfile(port, acceleration, deceleration).then((profile) =>
              this._output(port, LWP3Output.START_SPEED_FOR_TIME, [
                units & 0xff,
                (units >> 8) & 0xff,
                speed & 0xff,
                100,
                stopMode === "coast" ? 0 : stopMode === "hold" ? 126 : 127,
                profile,
              ]).then((result) => {
                this._motorOutputActive[port] = speed !== 0;
                return result;
              })
            );
          }
          case "scratch.motor_run_to_position":
            return this._runMotorToAbsoluteAngle(port, p, speed, stopMode);
          case "scratch.motor_run_relative_position":
            return this._runMotorToRelativePosition(port, p, speed, stopMode);
          case "scratch.motor_reset_position":
            this._requireMotor(port);
            return this._resetMotorPosition(port, p.position);
          case "scratch.motor_set_stop_action":
            this._requireMotor(port);
            this._motorSettings[port].stopMode = {
              coast: 0,
              brake: 1,
              hold: 2,
            }[stopMode];
            return Promise.resolve();
          case "scratch.motor_set_acceleration": {
            const preset = this._rampPreset(p.acceleration_profile);
            if (port) this._motorSettings[port].acceleration = preset;
            if (port && this._devices[port]?.type === "motor") {
              return this._configureRampProfile(port, preset, preset);
            }
            return Promise.resolve();
          }
          case "scratch.motor_pair_configure": {
            const left = this._requirePort(p.left_port);
            const right = this._requirePort(p.right_port);
            if (left === right)
              throw this._unsupportedError(
                "a motor pair using the same port twice"
              );
            this._movementMotors = [left, right];
            return Promise.resolve();
          }
          case "scratch.motor_pair_stop":
            return Promise.all(
              this._movementMotors.map((motorPort) =>
                this._stopMotor(motorPort, stopMode)
              )
            );
          case "scratch.motor_pair_move":
            return this._pairSpeeds(
              Math.round(
                (Number(p.speed) || 0) * (1 - Number(p.steering || 0) / 100)
              ),
              Math.round(
                (Number(p.speed) || 0) * (1 + Number(p.steering || 0) / 100)
              ),
              p.acceleration_profile ?? this._movementAcceleration
            );
          case "scratch.motor_pair_move_tank":
            return this._pairSpeeds(
              Number(p.left_speed) || 0,
              Number(p.right_speed) || 0,
              p.acceleration_profile ?? this._movementAcceleration
            );
          case "scratch.motor_pair_move_degrees":
            return this._pairDegrees(p, stopMode);
          case "scratch.motor_pair_move_time":
            return this._pairTime(p, stopMode);
          case "scratch.motor_pair_move_tank_degrees":
            return this._pairDegrees(
              {
                ...p,
                steering: 0,
                left_speed: p.left_speed,
                right_speed: p.right_speed,
                tank: true,
              },
              stopMode
            );
          case "scratch.motor_pair_move_tank_time":
            return this._pairTime(
              {
                ...p,
                steering: 0,
                left_speed: p.left_speed,
                right_speed: p.right_speed,
                tank: true,
              },
              stopMode
            );
          case "scratch.motor_pair_set_acceleration": {
            const preset = this._rampPreset(p.acceleration_profile);
            this._movementAcceleration = preset;
            return this._configureRampProfiles(
              this._movementMotors,
              preset,
              preset
            );
          }
          case "scratch.matrix3_show":
            return this._matrixWrite(port, p.pixels);
          case "scratch.matrix3_clear":
            return this._matrixWrite(
              port,
              Array.from({ length: 9 }, () => [0, 0])
            );
          case "scratch.matrix3_pixel": {
            const current =
              this._portValues[port]?.pixels?.slice() || Array(9).fill(0);
            const x = Math.trunc(Number(p.x));
            const y = Math.trunc(Number(p.y));
            if (x < 0 || x > 2 || y < 0 || y > 2)
              throw this._unsupportedError(
                "pixel coordinates outside the 3x3 matrix"
              );
            const index = y * 3 + x;
            const color = current[index] & 0x0f;
            const brightness = Math.max(
              0,
              Math.min(10, Math.trunc(Number(p.intensity) || 0))
            );
            current[index] = brightness * 16 + color;
            return this._matrixWrite(
              port,
              current.map((pixel) => [pixel & 0x0f, pixel >> 4])
            );
          }
          default:
            return Promise.reject(this._unsupportedError(`command ${method}`));
        }
      } catch (error) {
        this._recordOperationError(error);
        return Promise.reject(error);
      }
    }

    _requireMotor(port) {
      const device = this._devices[port];
      if (!device) throw this._deviceNotConnectedError(port, "Motor");
      if (lwp3DeviceType(device.deviceType)?.type !== "motor")
        throw this._deviceUnsupportedError(port, device);
    }

    async _pairSpeeds(leftSpeed, rightSpeed, acceleration = this._movementAcceleration) {
      const [left, right] = this._movementMotors;
      this._requireMotor(left);
      this._requireMotor(right);
      await this._configureRampProfiles([left, right], acceleration, acceleration);
      const leftPower = Math.max(-100, Math.min(100, Math.round(leftSpeed)));
      const rightPower = Math.max(-100, Math.min(100, Math.round(rightSpeed)));
      return Promise.all([
        this._output(left, LWP3Output.START_SPEED, [
          leftPower & 0xff,
          100,
          0x11,
        ]).then((result) => {
          this._motorOutputActive[left] = leftPower !== 0;
          return result;
        }),
        this._output(right, LWP3Output.START_SPEED, [
          rightPower & 0xff,
          100,
          0x11,
        ]).then((result) => {
          this._motorOutputActive[right] = rightPower !== 0;
          return result;
        }),
      ]);
    }

    async _pairDegrees(p, stopMode) {
      const [left, right] = this._movementMotors;
      this._requireMotor(left);
      this._requireMotor(right);
      const degrees = Math.trunc(Number(p.degrees) || 0);
      const steering = Math.max(-100, Math.min(100, Number(p.steering) || 0));
      const base = Number(p.speed) || 0;
      const leftSpeed = p.tank
        ? Number(p.left_speed) || 0
        : base * (1 - steering / 100);
      const rightSpeed = p.tank
        ? Number(p.right_speed) || 0
        : base * (1 + steering / 100);
      const acceleration = this._rampPreset(
        p.acceleration_profile ?? this._movementAcceleration
      );
      const deceleration = this._rampPreset(
        p.deceleration_profile ?? acceleration
      );
      await this._configureRampProfiles([left, right], acceleration, deceleration);
      const endState =
        stopMode === "coast" ? 0 : stopMode === "hold" ? 126 : 127;
      return Promise.all([
        this._output(left, LWP3Output.START_SPEED_FOR_DEGREES, [
          ...this._int32(Math.abs(degrees)),
          (Math.sign(degrees || 1) *
            Math.sign(leftSpeed || 1) *
            Math.abs(leftSpeed)) &
            0xff,
          100,
          endState,
          0x11,
        ]),
        this._output(right, LWP3Output.START_SPEED_FOR_DEGREES, [
          ...this._int32(Math.abs(degrees)),
          (Math.sign(degrees || 1) *
            Math.sign(rightSpeed || 1) *
            Math.abs(rightSpeed)) &
            0xff,
          100,
          endState,
          0x11,
        ]),
      ]);
    }

    async _pairTime(p, stopMode) {
      const duration = Math.max(
        10,
        Math.min(60000, Math.trunc(Number(p.duration_ms) || 10))
      );
      const units = Math.ceil(duration / 10);
      const [left, right] = this._movementMotors;
      this._requireMotor(left);
      this._requireMotor(right);
      const steering = Math.max(-100, Math.min(100, Number(p.steering) || 0));
      const base = Number(p.speed) || 0;
      const leftSpeed = p.tank
        ? Number(p.left_speed) || 0
        : base * (1 - steering / 100);
      const rightSpeed = p.tank
        ? Number(p.right_speed) || 0
        : base * (1 + steering / 100);
      const acceleration = this._rampPreset(
        p.acceleration_profile ?? this._movementAcceleration
      );
      const deceleration = this._rampPreset(
        p.deceleration_profile ?? acceleration
      );
      await this._configureRampProfiles([left, right], acceleration, deceleration);
      const endState =
        stopMode === "coast" ? 0 : stopMode === "hold" ? 126 : 127;
      const command = (speed) => [
        units & 0xff,
        (units >> 8) & 0xff,
        Math.round(speed) & 0xff,
        100,
        endState,
        0x11,
      ];
      return Promise.all([
        this._output(left, LWP3Output.START_SPEED_FOR_TIME, command(leftSpeed)),
        this._output(
          right,
          LWP3Output.START_SPEED_FOR_TIME,
          command(rightSpeed)
        ),
      ]);
    }

    _matrixWrite(port, pixels) {
      port = this._requirePort(port);
      const device = this._devices[port];
      if (!device)
        throw this._deviceNotConnectedError(port, "SPIKE Essential 3x3 matrix");
      if (device.type !== "matrix3")
        throw this._deviceUnsupportedError(port, device);
      if (!Array.isArray(pixels) || pixels.length !== 9) {
        throw this._unsupportedError(
          "a 3x3 matrix pattern containing exactly nine pixels"
        );
      }
      const packed = pixels.map((pixel) => {
        if (Array.isArray(pixel)) {
          const color = Math.max(
            0,
            Math.min(10, Math.trunc(Number(pixel[0]) || 0))
          );
          const brightness = Math.max(
            0,
            Math.min(10, Math.trunc(Number(pixel[1]) || 0))
          );
          return (brightness << 4) | color;
        }
        return Math.max(0, Math.min(255, Math.trunc(Number(pixel) || 0)));
      });
      return this._output(
        port,
        LWP3Output.WRITE_DIRECT_MODE_DATA,
        [0, ...packed],
        false
      );
    }

    sendPythonCommand() {
      return Promise.reject(
        this._unsupportedError(
          "Python-over-BLE; Essential uses LWP3 hardware commands"
        )
      );
    }
    sendRaw() {
      return Promise.reject(this._unsupportedError("REPL commands"));
    }
    sendReplCommand() {
      return Promise.reject(this._unsupportedError("REPL commands"));
    }
    stopSound() {
      return Promise.resolve();
    }
    stopAll() {
      return this.stopAllMotors();
    }
    stopAllMotors() {
      if (!this.isConnected()) {
        this._cancelAllMotorAngleOperations(
          "SPIKE Essential disconnected during absolute angle move"
        );
        return Promise.resolve();
      }
      const ports = Object.entries(this._devices)
        .filter(
          ([, device]) => lwp3DeviceType(device.deviceType)?.type === "motor"
        )
        .map(([port]) => port);
      return Promise.all(ports.map((port) => this._stopMotor(port, "brake")));
    }

    reset({ origin = "user-requested", error = null } = {}) {
      this._connectionGeneration += 1;
      this._cancelAllMotorAngleOperations(
        "SPIKE Essential disconnected during absolute angle move"
      );
      if (error) this._recordCommunicationError(error);
      this._frame = [];
      this._sensorModeGenerations = {};
      this._notificationStreams = {};
      this._motorCommandTelemetry = {};
      this._devices = {};
      this._portModes = {};
      this._modeInfoRequests = {};
      this._modeValueFormats = {};
      this._inputFormats = {};
      this._portValues = {};
      this._absolutePositionSequences = {};
      this._absolutePositionWaiters = {};
      this._outputFeedbackWaiters = {};
      this._motorAngleQueues = {};
      this._sensorEdges.clear();
      this._lastUnsupportedOperation = null;
      this._lastDeviceError = null;
      this._systemType = null;
      this._detectedHubModel = null;
      this._firmware = null;
      this._battery = null;
      if (this._systemTypeWaiter) this._systemTypeWaiter(null);
      this._systemTypeWaiter = null;
      if (origin !== "user-requested" && !error) {
        this._recordCommunicationError(
          "SPIKE Essential disconnected unexpectedly"
        );
      }
    }

    async disconnect() {
      if (this.isConnected())
        await this.stopAllMotors().catch((error) =>
          this._recordCommunicationError(error)
        );
      if (this._link) this._link.disconnect();
      this.reset();
      this._link = null;
    }
  }

  // ============================================================================
  // HUB ROUTER — one extension and one shared physical connection
  //
  // This is what replaces the five separate extension ids. It holds both hubs
  // (the 2.x REPL one and the 3.x binary one), picks a transport, and is the
  // single object scratch-vm registers as this extension's peripheral. Every
  // block reaches its hub through `active`.
  //
  // WHAT CAN AND CANNOT BE DISCOVERED
  // ---------------------------------
  // Honest about a real limit: a browser cannot silently scan for Bluetooth
  // devices. Web Bluetooth needs a user gesture and shows its own chooser, and
  // Bluetooth Classic is not reachable from a page at all. So "auto" does not
  // mean the hub is found without the user doing anything. It means:
  //
  //   1. TRANSPORT — which routes exist on this machine is detected, not
  //      configured. Scratch Link is probed, Web Bluetooth is a capability
  //      check, the bridge is a connect attempt. The first that answers wins,
  //      in the order below, and the user is never asked to choose a plumbing.
  //
  //   2. PROTOCOL — which firmware answered follows from the route and is then
  //      CONFIRMED by the hub itself: SPIKE 3 says so in its InfoResponse, a
  //      2.x hub says so through `hub.info()`. Neither is guessed from a name.
  //
  //   3. DEVICES — what is plugged into which port is reported by the hub in
  //      both protocols, so the port map is discovered rather than declared.
  //
  // The order tries Scratch Link first because it reaches both firmware
  // generations and needs no per-connection gesture; Web Bluetooth second
  // because it needs no install; the bridge last because it needs a helper
  // running. A user who wants a particular route sets it with the connection
  // mode block, and then nothing is probed.
  // ============================================================================
  const HubMode = {
    AUTO: "auto",
    SCRATCH_LINK_BT: "scratchlink-bt",
    SCRATCH_LINK_BLE: "scratchlink-ble",
    WEB_BLE: "web-ble",
    BRIDGE: "bridge",
  };

  /** Which protocol each mode reaches, and therefore which hub it drives. */
  const ModeProtocol = {
    [HubMode.SCRATCH_LINK_BT]: "repl",
    [HubMode.BRIDGE]: "repl",
    [HubMode.SCRATCH_LINK_BLE]: "spike3",
    [HubMode.WEB_BLE]: "spike3",
  };

  const MODE_PREFERENCE = [
    HubMode.SCRATCH_LINK_BLE,
    HubMode.SCRATCH_LINK_BT,
    HubMode.WEB_BLE,
    HubMode.BRIDGE,
  ];

  /**
   * Firmware version to the name a learner recognises.
   *
   * SPIKE Prime (45678) and Robot Inventor (51515) are the same hub with
   * different boxes: same processor, same firmware line, same two protocols.
   * They are told apart by the hardware variant the hub reports, not by
   * guessing from the advertised Bluetooth name, which the user can change.
   */
  const describeHub = function (protocol, firmware, variant) {
    // The protocol does NOT name the hub: both hubs speak both protocols
    // depending on the firmware flashed to them. Only the hardware variant
    // separates a Robot Inventor from a SPIKE Prime, and only the 2.x REPL
    // reports it — so a 3.x hub is named "SPIKE Prime" for the family rather
    // than guessed at from the advertised Bluetooth name, which is editable.
    const named =
      variant && /invent/i.test(String(variant))
        ? "Robot Inventor"
        : "SPIKE Prime";
    if (!firmware) return named;
    return `${named} (firmware ${firmware})`;
  };

  class HubRouter {
    constructor(runtime, extensionId) {
      this._runtime =
        runtime ||
        (typeof globalThis.vm !== "undefined" ? globalThis.vm.runtime : null);
      this._extensionId = extensionId;
      this._mode = HubMode.AUTO;
      this._resolvedMode = null;
      this._instanceId = `spikeprime-router-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2)}`;
      this._controlCenterAPI = null;
      this._candidates = [];
      this._bridgeURL = "localhost:8081";
      this._selectedHubModel = "auto";
      this._movementSettings = {stopMode: "brake", acceleration: "medium"};

      this._repl = new SpikePrime(this._runtime, extensionId);
      this._spike3 = new Spike3Hub(this._runtime, extensionId);
      this._essential = new SpikeEssentialHub(this._runtime, extensionId);
      this._activeProtocol = "repl";

      // A runtime that cannot hold a peripheral (a headless one, a harness)
      // is not a reason for the extension to fail to load: the blocks that do
      // not need hardware still work.
      if (
        this._runtime &&
        typeof this._runtime.registerPeripheralExtension === "function"
      ) {
        this._runtime.registerPeripheralExtension(extensionId, this);
      }
      // The transports emit this themselves when discovery finds nothing; it
      // is the signal to try the next route rather than to give up.
      if (this._runtime && typeof this._runtime.on === "function") {
        const timeoutEvent =
          this._runtime.constructor &&
          this._runtime.constructor.PERIPHERAL_SCAN_TIMEOUT;
        if (timeoutEvent)
          this._runtime.on(timeoutEvent, () => this._onScanTimeout());
      }
    }

    // ------------------------------------------------------------- selection

    get mode() {
      return this._mode;
    }

    setMode(mode) {
      const wanted = String(mode || "").trim();
      const known = Object.keys(ModeProtocol).concat([HubMode.AUTO]);
      this._mode = known.indexOf(wanted) === -1 ? HubMode.AUTO : wanted;
      return this._mode;
    }

    get selectedHubModel() {
      return this._selectedHubModel;
    }

    setHubModel(model) {
      const wanted = String(model || "auto")
        .trim()
        .toLowerCase();
      this._selectedHubModel = ["auto", "prime", "essential"].includes(wanted)
        ? wanted
        : "auto";
      this._emitModelChange("hub-model-selected");
      return this._selectedHubModel;
    }

    _emitModelChange(reason) {
      if (!this._runtime || typeof this._runtime.emit !== "function") return;
      const supportedBlockOpcodes =
        this._controlCenterAPI?.getSupportedBlockOpcodes?.() || [];
      this._runtime.emit(HubRouter.MODEL_CHANGE_EVENT, {
        hubRouterId: this._instanceId,
        reason,
        effectiveHubModel: this.effectiveHubModel,
        selectedHubModel: this._selectedHubModel,
        supportedBlockOpcodes,
      });
    }

    get detectedHubModel() {
      if (this._activeProtocol === "essential")
        return this._essential.detectedHubModel;
      if (this._activeProtocol === "spike3")
        return this._spike3.detectedHubModel;
      return null;
    }

    get effectiveHubModel() {
      return this.detectedHubModel;
    }

    get availablePorts() {
      if (this.isConnected()) {
        if (this._activeProtocol === "essential") {
          if (this._essential.detectedHubModel === "essential")
            return ["A", "B"];
          if (this._essential.detectedHubModel === "prime")
            return [...SpikePorts];
          return [];
        }
        if (this._activeProtocol === "spike3") {
          return this._spike3.detectedHubModel === "prime"
            ? [...SpikePorts]
            : [];
        }
        return [...SpikePorts];
      }
      if (this._selectedHubModel === "essential") return ["A", "B"];
      if (this._selectedHubModel === "auto") return [...SpikePorts];
      return [...SpikePorts];
    }

    get resolvedMode() {
      return this._resolvedMode;
    }

    get instanceId() {
      return this._instanceId;
    }

    registerControlCenterAPI(api) {
      this._controlCenterAPI = api;
    }

    getControlCenterAPI() {
      return this._controlCenterAPI;
    }

    setBridgeURL(url) {
      this._bridgeURL = String(url || "").trim() || "localhost:8081";
    }

    /** The hub currently driving the blocks. */
    get active() {
      if (this._activeProtocol === "essential") return this._essential;
      return this._activeProtocol === "spike3" ? this._spike3 : this._repl;
    }

    get protocol() {
      // Essential is a distinct model with LWP3 hardware commands, but the
      // extension's existing block wrappers use "spike3" to select native
      // (non-REPL) command paths. Diagnostics retain the precise
      // `lwp3-essential` identifier separately.
      return this._activeProtocol === "essential"
        ? "spike3"
        : this._activeProtocol;
    }

    /**
     * What the hub said it is, once it has said anything. Null before that —
     * this reports a measurement, never an assumption.
     */
    get hubDescription() {
      if (!this.isConnected()) return "";
      if (this._activeProtocol === "essential") {
        return `SPIKE Essential (firmware ${this._essential.firmwareVersion || "unknown"})`;
      }
      return describeHub(
        this._activeProtocol,
        this.active.firmwareVersion,
        this._repl._hardwareVariant
      );
    }

    get firmwareVersion() {
      return this.active.firmwareVersion || "";
    }

    /** Whether a given route exists on this machine at all. */
    static transportAvailable(mode, runtime) {
      switch (mode) {
        case HubMode.SCRATCH_LINK_BT:
        case HubMode.SCRATCH_LINK_BLE:
          return Boolean(
            runtime && typeof runtime.getScratchLinkSocket === "function"
          );
        case HubMode.WEB_BLE:
          return WebBLELink.available();
        case HubMode.BRIDGE:
          return typeof WebSocket !== "undefined";
        default:
          return false;
      }
    }

    /** The routes this machine actually has, in preference order. */
    availableModes() {
      return MODE_PREFERENCE.filter((m) =>
        HubRouter.transportAvailable(m, this._runtime)
      );
    }

    // -------------------------------------------------------------- lifecycle

    /**
     * Try the routes this machine has, best first, moving on when one finds
     * nothing.
     *
     * The fallback is the point, not a nicety. Scratch Link reaches both
     * firmware generations through two different transports, and which one
     * finds a hub depends on the hub, not on the machine — so picking BLE
     * because Scratch Link exists and stopping there would leave every
     * firmware-2.x hub undiscoverable on a machine that can reach it
     * perfectly well. A scan that finds nothing advances to the next route.
     */
    scan() {
      this._candidates =
        this._mode === HubMode.AUTO
          ? this.availableModes()
          : [this._mode].filter((m) =>
              HubRouter.transportAvailable(m, this._runtime)
            );

      if (!this._candidates.length) {
        this._emitNoTransport();
        return Promise.resolve();
      }
      return this._scanNext();
    }

    /**
     * Returns the connect promise for the two routes that connect directly
     * (Web Bluetooth and the bridge), so the `connect to hub` block can be
     * waited on. The Scratch Link routes only START discovery here — the user
     * picks from Scratch's chooser and `connect(id)` follows — so there is
     * nothing to await and the promise resolves immediately.
     */
    _scanNext() {
      const mode = this._candidates.shift();
      if (!mode) {
        this._resolvedMode = null;
        return Promise.resolve();
      }
      return Promise.resolve(this._startScan(mode));
    }

    /**
     * A scan that timed out means "not on this route", not "not anywhere".
     * Returns whether another route was started, so the caller can decide
     * whether the timeout is still worth reporting.
     */
    _onScanTimeout() {
      if (this.isConnected()) return false;
      if (!this._candidates.length) return false;
      this._scanNext();
      return true;
    }

    _startScan(mode) {
      this._resolvedMode = mode;
      this._activeProtocol = ModeProtocol[mode];
      this._emitModelChange("connection-route-selected");

      switch (mode) {
        case HubMode.SCRATCH_LINK_BT:
          this._repl.attach(null);
          this._repl.scan();
          break;

        case HubMode.SCRATCH_LINK_BLE: {
          const link = new BLELink(
            this._runtime,
            this._extensionId,
            { filters: [{ services: [SPIKE3.SERVICE] }], optionalServices: [] },
            this._spike3._onConnect,
            this._spike3.reset
          );
          this._spike3.attach(link);
          break;
        }

        case HubMode.WEB_BLE: {
          let webBLELink = null;
          const link = new WebBLELink(
            this._runtime,
            this._extensionId,
            (connectedLink) => this._handleWebBLEConnect(connectedLink),
            (context) => this._handleWebBLEReset(webBLELink, context),
            (error, context) =>
              this._handleWebBLEError(webBLELink, error, context),
            this._selectedHubModel
          );
          webBLELink = link;
          // Web Bluetooth has no discovery step of its own: the browser's
          // chooser IS the discovery, and it must run from the gesture that
          // opened it. So this goes straight to connecting.
          return link.connectPeripheral().catch((error) => {
            this._handleWebBLEError(link, error);
            this._emitRequestError();
            throw error;
          });
        }

        case HubMode.BRIDGE: {
          const link = new BridgeLink(
            this._runtime,
            this._extensionId,
            this._repl._onConnect,
            this._repl.reset,
            this._repl._onMessage
          );
          link.setURL(this._bridgeURL);
          this._repl.attach(link);
          return link.connectPeripheral().catch(() => this._emitRequestError());
        }

        default:
          this._emitNoTransport();
          break;
      }
      return Promise.resolve();
    }

    async _handleWebBLEConnect(link) {
      if (link.protocol === "lwp3") {
        this._activeProtocol = "essential";
        this._essential.attach(link);
        const model = await this._essential._onConnect();
        this._emitModelChange("hub-model-detected");
        if (model !== "essential") {
          const error = new Error(
            model === "prime"
              ? "The selected LWP3 hub is SPIKE Prime; this LWP3 route currently supports SPIKE Essential only"
              : "The hub did not identify itself as SPIKE Essential over LWP3"
          );
          this._essential._recordCommunicationError(error);
          throw error;
        }
        if (
          this._selectedHubModel !== "auto" &&
          this._selectedHubModel !== model
        ) {
          throw new Error(
            `Selected hub model is ${this._selectedHubModel}, but LWP3 identified ${model}`
          );
        }
        return;
      }
      if (this._selectedHubModel === "essential") {
        throw new Error(
          "Selected hub model is SPIKE Essential, but the connected hub exposes the SPIKE service"
        );
      }
      this._activeProtocol = "spike3";
      this._spike3.attach(link);
      await this._spike3._onConnect();
      this._emitModelChange("hub-model-detected");
    }

    _handleWebBLEReset(link, context = {}) {
      if (link?.protocol === "lwp3") {
        if (this._essential._link !== link) return;
        this._essential.reset(context);
      } else {
        if (this._spike3._link !== link) {
          this._spike3._recordDiagnosticEvent("stale-webble-reset-ignored", {
            protocol: link?.protocol || "unknown",
          });
          return;
        }
        this._spike3.reset(context);
      }
      this._emitModelChange("hub-disconnected");
    }

    _handleWebBLEError(link, error, context) {
      if (link?.protocol === "lwp3") {
        if (this._essential._link !== link) return;
        this._essential._recordCommunicationError(error);
      } else {
        if (link?.protocol === "spike3" && this._spike3._link !== link) return;
        this._spike3._recordTransportError(error, context);
      }
    }

    connect(id) {
      if (
        this._activeProtocol === "spike3" ||
        this._activeProtocol === "essential"
      ) {
        const link = this.active._link;
        if (link && link.connectPeripheral) {
          const result = link.connectPeripheral(id);
          if (result && typeof result.catch === "function") {
            result.catch(() => this._emitRequestError());
          }
        }
        return;
      }
      this._repl.connect(id);
    }

    disconnect() {
      if (this._activeProtocol === "essential") this._essential.disconnect();
      else if (this._activeProtocol === "spike3") this._spike3.disconnect();
      else this._repl.disconnect();
      this._resolvedMode = null;
      this._emitModelChange("hub-disconnect-requested");
    }

    isConnected() {
      return (
        this._repl.isConnected() ||
        this._spike3.isConnected() ||
        this._essential.isConnected()
      );
    }

    isSensorReadingUsable(port, reading, measurement = null, receivedAt = null) {
      const normalizedPort = String(port || reading?.port || "").trim().toUpperCase();
      if (!this.isConnected() || !reading) return false;
      const timestampField = {
        absolutePosition: "absolutePositionReceivedAt", angle: "absolutePositionReceivedAt",
        relativePosition: "relativePositionReceivedAt", angleCount: "relativePositionReceivedAt",
        speed: "speedReceivedAt", power: "powerReceivedAt", color: "colorReceivedAt",
        reflection: "reflectionReceivedAt", colorRaw: "colorRawReceivedAt", rgb: "colorRawReceivedAt",
        force: "forceReceivedAt", pressed: "forceReceivedAt", distance: "distanceReceivedAt",
        matrix: "matrixReceivedAt",
      }[measurement] || null;
      // A measurement-specific timestamp is authoritative. In particular, an
      // explicit null means that measurement has no valid sample; a generic
      // port timestamp must not make it look fresh.
      const hasMeasurementTimestamp = timestampField &&
        Object.prototype.hasOwnProperty.call(reading, timestampField);
      const sampleAt = hasMeasurementTimestamp
        ? reading[timestampField]
        : Number.isFinite(receivedAt) ? receivedAt : reading.receivedAt;
      if (!Number.isFinite(sampleAt) || sampleAt <= 0 || sampleAt > Date.now()) return false;

      if (measurement === "imu") {
        if (this._activeProtocol !== "spike3") return false;
        const hub = this._spike3;
        const telemetry = hub._diagnostics.notificationTelemetry;
        return sampleAt === hub._diagnostics.lastImuReceivedAt &&
          telemetry.sessionId === hub._connectionSession &&
          Date.now() - sampleAt <= SPIKE3_DEVICE_NOTIFICATION_FRESH_MS;
      }

      if (!SpikePorts.includes(normalizedPort)) return false;

      if (this._activeProtocol === "essential") {
        const hub = this._essential;
        const device = hub._devices[normalizedPort];
        if (!device || reading.type !== device.type ||
            reading.connectionGeneration !== hub._connectionGeneration ||
            reading.attachmentId !== device.attachmentId) return false;
        const measurementKey = measurement === "angle" ? "absolutePosition" :
          measurement === "angleCount" ? "relativePosition" :
            measurement === "rgb" ? "colorRaw" : measurement;
        const currentGeneration = hub._sensorModeGenerations[normalizedPort] || 0;
        return Number.isInteger(reading.measurementModeGenerations?.[measurementKey]) &&
          reading.measurementModeGenerations[measurementKey] === currentGeneration &&
          reading.sampleSource?.startsWith("lwp3-spontaneous-") === true;
      }

      if (this._activeProtocol === "spike3") {
        const hub = this._spike3;
        const observation = hub._portObservations[normalizedPort];
        if (!observation || observation.sessionId !== hub._connectionSession ||
            observation.type !== reading.type || observation.deviceType !== reading.deviceType ||
            !Number.isFinite(observation.lastObservedAt) ||
            Date.now() - observation.lastObservedAt > SPIKE3.PORT_OBSERVATION_STALE_MS) return false;
        const source = measurement === "reflection"
          ? reading.reflectionSampleSource || reading.sampleSource : reading.sampleSource;
        if (source === "spike3-device-notification") {
          return reading.connectionSession === hub._connectionSession &&
            Date.now() - sampleAt <= SPIKE3_DEVICE_NOTIFICATION_FRESH_MS;
        }
        if (source === "spike3-controller-notification" && measurement === "reflection") {
          const telemetry = hub._diagnostics.reflectionTelemetry;
          return reading.reflectionStatus === "received" &&
            reading.reflectionConnectionSession === hub._connectionSession &&
            reading.reflectionConfigurationGeneration === hub._reflectionConfigurationGeneration &&
            reading.reflectionWorkerBootId === telemetry.workerBootId &&
            hub._controllerReady && Number.isFinite(telemetry.lastWorkerHeartbeatAt) &&
            Date.now() - telemetry.lastWorkerHeartbeatAt <= SPIKE3_CONTROLLER_SENSOR_FRESH_MS &&
            Date.now() - sampleAt <= SPIKE3_CONTROLLER_SENSOR_FRESH_MS;
        }
      }
      return false;
    }

    _emitNoTransport() {
      if (!this._runtime) return;
      this._runtime.emit(this._runtime.constructor.PERIPHERAL_REQUEST_ERROR, {
        message: "No way to reach a SPIKE hub from this browser",
        extensionId: this._extensionId,
      });
    }

    _emitRequestError() {
      if (!this._runtime) return;
      this._runtime.emit(this._runtime.constructor.PERIPHERAL_REQUEST_ERROR, {
        message: "Could not connect to the SPIKE hub",
        extensionId: this._extensionId,
      });
    }

    // ------------------------------------------------- peripheral delegation
    //
    // Everything below forwards to whichever hub is active. Written out rather
    // than proxied so that the surface a block may rely on is visible here and
    // changes to it are reviewable.

    get angle() {
      return this.active.angle;
    }
    get orientation() {
      return this.active.orientation;
    }
    get faceUp() {
      return this.active.faceUp ?? "";
    }
    get portValues() {
      return this.active.portValues;
    }
    get pixelBrightness() {
      return this.active.pixelBrightness;
    }
    set pixelBrightness(value) {
      this.active.pixelBrightness = value;
    }
    get motorSettings() {
      return this.active.motorSettings;
    }
    get movementSettings() {
      return this._movementSettings;
    }
    get acceleration() {
      return this.active.acceleration;
    }
    get accelerationFiltered() {
      return this.active.accelerationFiltered;
    }
    get gyro() {
      return this.active.gyro;
    }
    get gyroFiltered() {
      return this.active.gyroFiltered;
    }
    get battery() {
      return this.active.battery;
    }
    get temperature() {
      return this.active.temperature;
    }
    get hubTemp() {
      return this.active.hubTemp;
    }
    get power() {
      return this.active.power;
    }
    get gestures() {
      return this.active.gestures;
    }
    get movementMotors() {
      return this.active.movementMotors;
    }
    get timer() {
      return this.active.timer;
    }
    get volume() {
      return this.active.volume;
    }
    set volume(value) {
      this.active._volume = value;
    }
    get replOutput() {
      return this.active.replOutput;
    }
    get replHistory() {
      return this.active.replHistory;
    }
    get _sensors() {
      return this.active._sensors;
    }
    get _movementMotors() {
      return this.active._movementMotors;
    }
    set _movementMotors(value) {
      // The pair is the project's choice, not one hub's: both hubs hold it,
      // so a pair set before connecting survives whichever route AUTO settles
      // on, and movementMotors reads the same pair on either firmware.
      this._repl._movementMotors = value;
      this._spike3._movementMotors = value;
      this._essential._movementMotors = value;
    }
    get _timer() {
      return this.active._timer;
    }
    get _volume() {
      return this.active._volume;
    }
    set _volume(value) {
      this.active._volume = value;
    }
    get _replOutput() {
      return this.active._replOutput;
    }
    set _replOutput(value) {
      this.active._replOutput = value;
    }

    sendCommand(method, params, needsResponse = false) {
      return this.active.sendCommand(method, params, needsResponse);
    }
    setDistanceSensorMode(port, mode) {
      const normalized = String(port || "").trim().toUpperCase();
      if (this._activeProtocol !== "essential") {
        return Promise.reject(new Error("Distance sensor mode selection is only available on SPIKE Essential"));
      }
      return this._essential.setDistanceSensorMode(normalized, mode);
    }
    sendPythonCommand(code) {
      return this.active.sendPythonCommand(code);
    }
    sendReplCommand(code) {
      return this.active.sendReplCommand(code);
    }
    sendRaw(text, useLimiter = false, id = null) {
      return this.active.sendRaw(text, useLimiter, id);
    }
    stopSound() {
      return this.active.stopSound();
    }
    stopAll() {
      return this.active.stopAll();
    }
    stopAllMotors() {
      return this.active.stopAllMotors();
    }

    /**
     * Whether the active hub can do a named thing. Blocks that only ever
     * worked on one firmware ask this rather than pretending to succeed.
     */
    supports(capability) {
      const model = this.effectiveHubModel || this._selectedHubModel;
      const caps =
        model === "essential"
          ? HubRouter.ESSENTIAL_CAPABILITIES
          : model === "prime"
            ? HubRouter.SPIKE3_CAPABILITIES
            : this._activeProtocol === "spike3"
              ? HubRouter.SPIKE3_CAPABILITIES
              : this._activeProtocol === "essential"
                ? HubRouter.ESSENTIAL_CAPABILITIES
                : HubRouter.REPL_CAPABILITIES;
      return caps.indexOf(capability) !== -1;
    }

    getSupportedCapabilities() {
      const all = new Set([
        ...HubRouter.REPL_CAPABILITIES,
        ...HubRouter.SPIKE3_CAPABILITIES,
        ...HubRouter.ESSENTIAL_CAPABILITIES,
      ]);
      const model = this.effectiveHubModel || this._selectedHubModel;
      const supported =
        model === "essential"
          ? HubRouter.ESSENTIAL_CAPABILITIES
          : model === "prime"
            ? HubRouter.SPIKE3_CAPABILITIES
            : this._activeProtocol === "essential"
              ? HubRouter.ESSENTIAL_CAPABILITIES
              : this._activeProtocol === "spike3"
                ? HubRouter.SPIKE3_CAPABILITIES
                : HubRouter.REPL_CAPABILITIES;
      return {
        supported: [...supported],
        unsupported: [...all].filter(
          (capability) => !supported.includes(capability)
        ),
      };
    }

    getCommunicationDiagnostics() {
      const connectionMode = this._resolvedMode || this._mode;
      const sensorDemand = {acquisition: "spontaneous-notifications", hostReadRequests: 0};
      if (this._activeProtocol === "essential") {
        const detectedHubModel = this._essential.detectedHubModel;
        return {
          ...this._essential.getDiagnostics(connectionMode),
          sensorDemand,
          selectedHubModel: this._selectedHubModel,
          detectedHubModel,
          effectiveHubModel: this._essential.isConnected()
            ? detectedHubModel
            : null,
          availablePorts: this._essential.isConnected()
            ? detectedHubModel === "essential"
              ? ["A", "B"]
              : detectedHubModel === "prime"
                ? [...SpikePorts]
                : []
            : this._selectedHubModel === "essential"
              ? ["A", "B"]
              : [...SpikePorts],
        };
      }
      if (this._activeProtocol === "spike3") {
        return {
          ...this._spike3.getDiagnostics(connectionMode),
          sensorDemand,
          selectedHubModel: this._selectedHubModel,
          detectedHubModel: this._spike3.detectedHubModel,
          effectiveHubModel: this._spike3.detectedHubModel,
          availablePorts: this._spike3.isConnected()
            ? this._spike3.detectedHubModel === "prime"
              ? [...SpikePorts]
              : []
            : this._selectedHubModel === "essential"
              ? ["A", "B"]
              : [...SpikePorts],
          standaloneCapable: this._spike3.standaloneCapable,
        };
      }
      return {
        protocol: "repl",
        connected: this.isConnected(),
        connectionMode,
        firmwareVersion: this._repl.firmwareVersion || null,
        sensorNotifications: "not-applicable-to-repl-protocol",
        selectedHubModel: this._selectedHubModel,
        availablePorts:
          this._selectedHubModel === "essential" ? ["A", "B"] : [...SpikePorts],
      };
    }

    _consumeSensorEdge(key) {
      return this.active._consumeSensorEdge
        ? this.active._consumeSensorEdge(key)
        : false;
    }
  }

  // What each firmware can actually do, as opposed to what the block palette
  // offers. A block naming a capability its hub lacks reports that plainly
  // instead of returning a plausible zero — the palette does not reshuffle on
  // connect, because a block set that changes shape under a learner is worse
  // than one that explains itself.
  HubRouter.MODEL_CHANGE_EVENT = "brickwrightSpikePrimeModelChange";

  // Keep a registered opcode available in saved workspaces even if it is not
  // offered for a connected model. The editor filters the palette from this
  // allow-list; it never unregisters or rewrites a saved block.
  HubRouter.ESSENTIAL_SUPPORTED_BLOCK_OPCODES = new Set([
    "connectHub",
    "disconnectHub",
    "isConnected",
    "getHubType",
    "getFirmwareVersion",
    "getConnectionMode",
    "getCommunicationDiagnostics",
    "getCommunicationDiagnosticsSummary",
    "openCommunicationDiagnosticsLog",
    "setConnectionMode",
    "setMovementMotors",
    "moveForward",
    "steer",
    "motorPairMove",
    "startTank",
    "setMovementSpeed",
    "stopMovement",
    "motorRunFor",
    "motorRunToPosition",
    "motorStart",
    "motorStop",
    "startMotor",
    "stopMotor",
    "motorSetSpeed",
    "motorStartPower",
    "motorSetStopAction",
    "getPosition",
    "getRelativePosition",
    "getAbsolutePosition",
    "getSpeed",
    "resetMotorPosition",
    "setMatrix3x3ColorGrid",
    "setMatrix3x3Custom",
    "setMatrix3x3SolidColor",
    "clearMatrix3x3",
    "setLightMatrixPixel",
    "getBatteryLevel",
    "getTimer",
    "resetTimer",
    "getDistance",
    "getDistanceIn",
    "getRawColor255",
    "getColor",
    "getForce",
    "isForceSensorPressed",
    "whenColor",
    "isColor",
    "whenForceSensor",
  ]);

  HubRouter.REPL_CAPABILITIES = [
    "motor",
    "display",
    "display-pattern",
    "sound",
    "sound-file",
    "sound-waveform",
    "imu",
    "imu-gyro",
    "orientation-name",
    "gesture",
    "button",
    "color",
    "reflection",
    "ambient",
    "distance",
    "distance-lights",
    "force",
    "battery",
    "hub-power",
    "hub-temperature",
    "matrix3x3",
    "files",
    "repl",
    "python",
    "center-button",
    "rotate-display",
  ];

  HubRouter.SPIKE3_CAPABILITIES = [
    "motor",
    "motor-pair",
    "display",
    "display-image",
    "sound",
    "sound-waveform",
    "imu",
    "imu-gyro",
    "face-up",
    "orientation-name",
    "gesture",
    "button",
    "color",
    "reflection",
    "distance",
    "distance-lights",
    "force",
    "battery",
    "hub-temperature",
    "python",
    "files",
    "streaming",
    "matrix3x3",
    "center-button",
    "rotate-display",
  ];

  HubRouter.ESSENTIAL_CAPABILITIES = [
    "motor",
    "motor-pair",
    "color",
    "reflection",
    "distance",
    "force",
    "battery",
    "matrix3x3",
  ];

  // ============================================================================
  // TRANSPILER CLASS
  // ============================================================================
  class SpikeTranspiler {
    constructor() {
      this.pythonCode = "";
      this.indentLevel = 0;
      this.scriptCounter = 1;
      this.broadcastHandlers = [];
      this.mainScripts = [];
      this.soundFiles = [];
      this.usedMotors = new Set();
      this.usedSensors = new Set();
      this.debugLog = [];
    }

    log(message, data = null) {
      const timestamp = new Date().toISOString();
      const logEntry = `[${timestamp}] [TRANSPILER] ${message}`;
      if (data !== null) {
        console.log(logEntry, data);
      } else {
        console.log(logEntry);
      }
      this.debugLog.push({ timestamp, message, data });
    }

    indent() {
      return "    ".repeat(this.indentLevel);
    }

    addLine(code) {
      this.pythonCode += this.indent() + code + "\n";
    }

    isNumeric(value) {
      if (typeof value === "number") return true;
      if (typeof value === "string") {
        return !isNaN(value) && !isNaN(parseFloat(value));
      }
      return false;
    }

    sanitizeName(name) {
      if (!name) return "unnamed";
      return name.toLowerCase().replace(/[^a-z0-9]/g, "_");
    }

    transpileProject() {
      this.log("=== Starting SPIKE Prime Transpilation ===");
      this.pythonCode = "";
      this.indentLevel = 0;
      this.debugLog = [];
      this.broadcastHandlers = [];
      this.mainScripts = [];
      this.soundFiles = [];
      this.usedMotors = new Set();
      this.usedSensors = new Set();
      this.scriptCounter = 1;

      try {
        const runtime = Scratch.vm.runtime;
        const targets = runtime.targets;

        this.log("Found targets", { count: targets.length });

        // Generate Python code
        this.generateHeader();
        this.generateStopHandlers();
        this.generateHelperFunctions();

        // Collect broadcast handlers
        for (let i = 0; i < targets.length; i++) {
          const target = targets[i];
          const blocks = target.blocks;
          const blockArray = blocks._blocks;
          const blockKeys = Object.keys(blockArray);

          for (let j = 0; j < blockKeys.length; j++) {
            const block = blockArray[blockKeys[j]];
            if (block.opcode === "event_whenbroadcastreceived") {
              const broadcastName = this.getFieldValue(
                block,
                "BROADCAST_OPTION"
              );
              if (
                broadcastName &&
                !this.broadcastHandlers.includes(broadcastName)
              ) {
                this.broadcastHandlers.push(broadcastName);
              }
            }
          }
        }

        this.log("Broadcast handlers found", this.broadcastHandlers);

        // Initialize broadcast lists
        for (let i = 0; i < this.broadcastHandlers.length; i++) {
          this.addLine('broadcasts["' + this.broadcastHandlers[i] + '"] = []');
        }
        if (this.broadcastHandlers.length > 0) {
          this.addLine("");
        }

        // Process each target
        for (let i = 0; i < targets.length; i++) {
          const target = targets[i];
          const targetType = target.isStage ? "stage" : "sprite";
          this.log(`Processing ${targetType}`, { name: target.sprite.name });
          this.processTarget(target);
        }

        // Add helpers
        this.generateBroadcastHelper();
        this.generateBroadcastWaitHelper();
        this.generateMainExecution();

        this.log("=== Transpilation Complete ===", {
          codeLength: this.pythonCode.length,
          soundFiles: this.soundFiles,
          scripts: this.mainScripts.length,
          broadcasts: this.broadcastHandlers.length,
        });

        console.log("=== GENERATED SPIKE PYTHON CODE ===\n" + this.pythonCode);
      } catch (error) {
        this.log("ERROR during transpilation", {
          error: error.message,
          stack: error.stack,
        });
        console.error(error);
        throw error;
      }
    }

    generateHeader() {
      this.addLine("#!/usr/bin/env python3");
      this.addLine(
        "# Generated from Scratch by Brickwright SPIKE Prime Extension"
      );
      this.addLine(
        "# Uses the SPIKE 3 Python API; accessory APIs require matching hardware."
      );
      this.addLine("# Language: " + currentLang);
      this.addLine("");
      this.addLine("import hub");
      this.addLine("import motor");
      this.addLine("import motor_pair");
      this.addLine("import runloop");
      this.addLine("import device");
      this.addLine("import time");
      this.addLine("import math");
      this.addLine("import random");
      this.addLine("try:");
      this.indentLevel++;
      this.addLine("import os");
      this.indentLevel--;
      this.addLine("except ImportError:");
      this.indentLevel++;
      this.addLine("import uos as os");
      this.indentLevel--;
      this.addLine("import color");
      this.addLine("import orientation");
      this.addLine("import color_matrix");
      this.addLine("import color_sensor");
      this.addLine("import distance_sensor");
      this.addLine("import force_sensor");
      this.addLine(
        "from hub import port, light_matrix, sound, light, motion_sensor, button"
      );
      this.addLine("");
      this.addLine("# Global stop flag");
      this.addLine("stop_all = False");
      this.addLine("");
    }

    generateStopHandlers() {
      this.addLine("def check_stop():");
      this.indentLevel++;
      this.addLine('"""Check if program should stop"""');
      this.addLine("global stop_all");
      this.addLine("if stop_all:");
      this.indentLevel++;
      this.addLine("raise SystemExit");
      this.indentLevel--;
      this.indentLevel--;
      this.addLine("");
    }

    generateHelperFunctions() {
      this.addLine("# Helper functions");
      this.addLine("variables = {}");
      this.addLine("broadcasts = {}");
      this.addLine("movement_motors = ['A', 'B']  # Default movement motors");
      this.addLine("movement_pair_configured = False");
      this.addLine("movement_speed = 75  # Default speed");
      this.addLine("movement_wheel_circumference_cm = None");
      this.addLine("movement_stop_mode = motor.BRAKE");
      this.addLine("movement_acceleration = 1000");
      this.addLine("movement_deceleration = 1000");
      this.addLine("motor_stop_modes = {}");
      this.addLine("motor_speeds = {name: 75 for name in 'ABCDEF'}");
      this.addLine("motor_accelerations = {name: 1000 for name in 'ABCDEF'}");
      this.addLine("motor_decelerations = {name: 1000 for name in 'ABCDEF'}");
      this.addLine("timer_start = time.ticks_ms()  # Timer start time");
      this.addLine("");

      // Translate the block vocabulary to the SPIKE 3 modules. Do not call
      // the removed hub.port[*].motor API from generated programs.
      this.addLine("def port_ref(name):");
      this.indentLevel++;
      this.addLine("name = str(name).upper()");
      this.addLine("if name not in ('A', 'B', 'C', 'D', 'E', 'F'):");
      this.indentLevel++;
      this.addLine("raise ValueError('invalid SPIKE port: ' + name)");
      this.indentLevel--;
      this.addLine("return getattr(port, name)");
      this.indentLevel--;
      this.addLine("");

      this.addLine("def require_device(name):");
      this.indentLevel++;
      this.addLine("target = port_ref(name)");
      this.addLine("if not device.ready(target):");
      this.indentLevel++;
      this.addLine(
        "raise RuntimeError('No ready device on port ' + str(name))"
      );
      this.indentLevel--;
      this.addLine("return target");
      this.indentLevel--;
      this.addLine("");

      this.addLine("def motor_velocity(target, percent):");
      this.indentLevel++;
      this.addLine("percent = max(-100, min(100, int(percent)))");
      this.addLine("if percent == 0: return 0");
      this.addLine("device_id = device.id(target)");
      this.addLine("limits = {48: 1110, 49: 1050, 65: 660}");
      this.addLine("maximum = limits.get(device_id)");
      this.addLine("if maximum is None:");
      this.indentLevel++;
      this.addLine(
        "raise RuntimeError('Unknown motor type on this port: ' + str(device_id))"
      );
      this.indentLevel--;
      this.addLine("return int(maximum * percent / 100)");
      this.indentLevel--;
      this.addLine("");
      this.addLine("def pair_velocity(percent):");
      this.indentLevel++;
      this.addLine(
        "limits = [abs(motor_velocity(require_device(name), percent)) for name in movement_motors]"
      );
      this.addLine("return min(limits)");
      this.indentLevel--;
      this.addLine("");

      this.addLine("def ensure_movement_pair():");
      this.indentLevel++;
      this.addLine("global movement_pair_configured");
      this.addLine("if not movement_pair_configured:");
      this.indentLevel++;
      this.addLine(
        "motor_pair.pair(motor_pair.PAIR_1, require_device(movement_motors[0]), require_device(movement_motors[1]))"
      );
      this.addLine("movement_pair_configured = True");
      this.indentLevel--;
      this.indentLevel--;
      this.addLine("");

      this.addLine("class MotorHandle:");
      this.indentLevel++;
      this.addLine("def __init__(self, name):");
      this.indentLevel++;
      this.addLine("self.name = str(name).upper()");
      this.addLine("self.port = require_device(self.name)");
      this.indentLevel--;
      this.addLine("def start(self, percent=None):");
      this.indentLevel++;
      this.addLine("if percent is None: percent = motor_speeds[self.name]");
      this.addLine("motor.run(self.port, motor_velocity(self.port, percent), acceleration=motor_accelerations[self.name])");
      this.indentLevel--;
      this.addLine("async def run_for_degrees(self, degrees, percent=None):");
      this.indentLevel++;
      this.addLine("if percent is None: percent = motor_speeds[self.name]");
      this.addLine(
        "return await motor.run_for_degrees(self.port, int(degrees), motor_velocity(self.port, percent), stop=motor_stop_modes.get(self.name, motor.BRAKE), acceleration=motor_accelerations[self.name], deceleration=motor_decelerations[self.name])"
      );
      this.indentLevel--;
      this.addLine("async def run_for_time(self, duration, percent=None):");
      this.indentLevel++;
      this.addLine("if percent is None: percent = motor_speeds[self.name]");
      this.addLine(
        "return await motor.run_for_time(self.port, int(duration), motor_velocity(self.port, percent), stop=motor_stop_modes.get(self.name, motor.BRAKE), acceleration=motor_accelerations[self.name], deceleration=motor_decelerations[self.name])"
      );
      this.indentLevel--;
      this.addLine("async def run_to_position(self, position, percent=None, path='shortest'):");
      this.indentLevel++;
      this.addLine("if percent is None: percent = motor_speeds[self.name]");
      this.addLine("directions = {'shortest': motor.SHORTEST_PATH, 'clockwise': motor.CLOCKWISE, 'counterclockwise': motor.COUNTERCLOCKWISE}");
      this.addLine("if path not in directions: raise ValueError('unsupported motor angle path')");
      this.addLine(
        "return await motor.run_to_absolute_position(self.port, int(position), abs(motor_velocity(self.port, percent)), direction=directions[path], stop=motor_stop_modes.get(self.name, motor.BRAKE), acceleration=motor_accelerations[self.name], deceleration=motor_decelerations[self.name])"
      );
      this.indentLevel--;
      this.addLine("async def run_to_relative_position(self, position, percent=None):");
      this.indentLevel++;
      this.addLine("if percent is None: percent = motor_speeds[self.name]");
      this.addLine("if int(percent) == 0: raise ValueError('relative motor speed must not be zero')");
      this.addLine("return await motor.run_to_relative_position(self.port, int(position), abs(motor_velocity(self.port, percent)), stop=motor_stop_modes.get(self.name, motor.BRAKE), acceleration=motor_accelerations[self.name], deceleration=motor_decelerations[self.name])");
      this.indentLevel--;
      this.addLine("def pwm(self, percent):");
      this.indentLevel++;
      this.addLine(
        "motor.set_duty_cycle(self.port, max(-10000, min(10000, int(percent) * 100)))"
      );
      this.indentLevel--;
      this.addLine("def stop(self):");
      this.indentLevel++;
      this.addLine(
        "motor.stop(self.port, stop=motor_stop_modes.get(self.name, motor.BRAKE))"
      );
      this.indentLevel--;
      this.addLine("def preset(self, position):");
      this.indentLevel++;
      this.addLine("motor.reset_relative_position(self.port, int(position))");
      this.indentLevel--;
      this.addLine("def get(self):");
      this.indentLevel++;
      this.addLine(
        "return (motor.velocity(self.port), motor.relative_position(self.port), motor.absolute_position(self.port))"
      );
      this.indentLevel--;
      this.indentLevel--;
      this.addLine("");

      this.addLine("def get_motor(name):");
      this.indentLevel++;
      this.addLine("return MotorHandle(name)");
      this.indentLevel--;
      this.addLine("");

      this.addLine("def set_motor_stop_action(name, action):");
      this.indentLevel++;
      this.addLine(
        "modes = {'coast': motor.COAST, 'brake': motor.BRAKE, 'hold': motor.HOLD}"
      );
      this.addLine(
        "if action not in modes: raise ValueError('invalid motor stop action')"
      );
      this.addLine("motor_stop_modes[str(name).upper()] = modes[action]");
      this.indentLevel--;
      this.addLine("");

      this.addLine("def set_motor_acceleration(name, preset):");
      this.indentLevel++;
      this.addLine("preset = str(preset).lower()");
      this.addLine("values = {'low': 300, 'medium': 1000, 'high': 3000}");
      this.addLine("if preset not in values: raise ValueError('invalid motor acceleration preset')");
      this.addLine("motor_accelerations[str(name).upper()] = values[preset]");
      this.addLine("motor_decelerations[str(name).upper()] = values[preset]");
      this.indentLevel--;
      this.addLine("");

      this.addLine("def set_movement_stop_action(action):");
      this.indentLevel++;
      this.addLine("global movement_stop_mode");
      this.addLine("modes = {'coast': motor.COAST, 'brake': motor.BRAKE, 'hold': motor.HOLD}");
      this.addLine("if action not in modes: raise ValueError('invalid movement stop action')");
      this.addLine("movement_stop_mode = modes[action]");
      this.indentLevel--;
      this.addLine("");

      this.addLine("def set_movement_acceleration(preset):");
      this.indentLevel++;
      this.addLine("global movement_acceleration, movement_deceleration");
      this.addLine("values = {'low': 300, 'medium': 1000, 'high': 3000}");
      this.addLine("if preset not in values: raise ValueError('invalid movement acceleration preset')");
      this.addLine("movement_acceleration = values[preset]");
      this.addLine("movement_deceleration = values[preset]");
      this.indentLevel--;
      this.addLine("");

      this.addLine("def sound_waveform(name):");
      this.indentLevel++;
      this.addLine("value = getattr(sound, name, None)");
      this.addLine(
        "if value is None: raise NotImplementedError('sound waveform is unavailable: ' + str(name))"
      );
      this.addLine("return value");
      this.indentLevel--;
      this.addLine("");

      this.addLine("def spike_color(index):");
      this.indentLevel++;
      this.addLine(
        "names = ('BLACK', 'MAGENTA', 'PURPLE', 'BLUE', 'AZURE', 'TURQUOISE', 'GREEN', 'YELLOW', 'ORANGE', 'RED', 'WHITE')"
      );
      this.addLine("index = int(index)");
      this.addLine(
        "if index < 0 or index >= len(names): raise ValueError('SPIKE color index must be 0..10')"
      );
      this.addLine("value = getattr(color, names[index], None)");
      this.addLine(
        "if value is None: raise RuntimeError('SPIKE color constant unavailable: ' + names[index])"
      );
      this.addLine("return value");
      this.indentLevel--;
      this.addLine("");

      this.addLine("def spike_color_index(value):");
      this.indentLevel++;
      this.addLine("names = ('BLACK', 'MAGENTA', 'PURPLE', 'BLUE', 'AZURE', 'TURQUOISE', 'GREEN', 'YELLOW', 'ORANGE', 'RED', 'WHITE')");
      this.indentLevel++;
      this.addLine(
        "for index, name in enumerate(names):"
      );
      this.indentLevel++;
      this.addLine("if getattr(color, name, object()) == value: return index");
      this.indentLevel--;
      this.addLine("if getattr(color, 'UNKNOWN', object()) == value: return -1");
      this.indentLevel--;
      this.addLine("raise ValueError('unknown SPIKE color value: ' + str(value))");
      this.indentLevel--;
      this.addLine("");

      this.addLine("def require_reading(value, name):");
      this.indentLevel++;
      this.addLine(
        "if value is None: raise RuntimeError(name + ' reading is unavailable')"
      );
      this.addLine("return value");
      this.indentLevel--;
      this.addLine("");

      this.addLine("def distance_cm(name):");
      this.indentLevel++;
      this.addLine("value = distance_sensor.distance(require_device(name))");
      this.addLine(
        "if value is None or value < 0: raise RuntimeError('distance measurement is unavailable')"
      );
      this.addLine("return value / 10");
      this.indentLevel--;
      this.addLine("");

      this.addLine("def distance_value(name, unit):");
      this.indentLevel++;
      this.addLine("cm = distance_cm(name)");
      this.addLine("if unit == 'mm': return cm * 10");
      this.addLine("if unit == 'in': return cm / 2.54");
      this.addLine("if unit == '%': return max(0, min(100, cm / 200 * 100))");
      this.addLine("return cm");
      this.indentLevel--;
      this.addLine("");

      this.addLine("def compare_number(value, operator, threshold):");
      this.indentLevel++;
      this.addLine("if value is None: return False");
      this.addLine("if operator == '<': return value < threshold");
      this.addLine("if operator == '=': return value == threshold");
      this.addLine("if operator == '>': return value > threshold");
      this.addLine("raise ValueError('unsupported comparison operator')");
      this.indentLevel--;
      this.addLine("");

      this.addLine("def force_value(name, unit='%'):");
      this.indentLevel++;
      this.addLine("value = force_sensor.force(require_device(name))");
      this.addLine("if value is None: raise RuntimeError('force measurement is unavailable')");
      this.addLine("return value / 10 if str(unit).lower() == 'n' else value");
      this.indentLevel--;
      this.addLine("");

      this.addLine("def force_state(name, state):");
      this.indentLevel++;
      this.addLine("target = require_device(name)");
      this.addLine("force = force_sensor.force(target)");
      this.addLine("if force is None: raise RuntimeError('force measurement is unavailable')");
      this.addLine("pressed = force_sensor.pressed(target)");
      this.addLine("if state == 'pressed': return pressed");
      this.addLine("if state == 'released': return not pressed");
      this.addLine("if state == 'hard pressed': return force > 8");
      this.addLine("raise ValueError('unsupported force state')");
      this.indentLevel--;
      this.addLine("");

      this.addLine("def color_rgb_255(name, channel):");
      this.indentLevel++;
      this.addLine("indices = {'red': 0, 'green': 1, 'blue': 2}");
      this.addLine("if channel not in indices: raise ValueError('unsupported color channel')");
      this.addLine("raw = color_sensor.rgbi(require_device(name))[indices[channel]]");
      this.addLine("if raw is None: raise RuntimeError('raw color reading is unavailable')");
      this.addLine("return int(max(0, min(255, round(max(0, min(1023, raw)) * 255 / 1023))))");
      this.indentLevel--;
      this.addLine("");

      this.addLine("def unsupported_reporter(name):");
      this.indentLevel++;
      this.addLine(
        "raise NotImplementedError(name + ' is not available in the SPIKE 3 public Python API')"
      );
      this.indentLevel--;
      this.addLine("");

      this.addLine("def log_path(name):");
      this.indentLevel++;
      this.addLine("name = str(name).strip()");
      this.addLine(
        "allowed = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._-'"
      );
      this.addLine(
        "if not name or len(name) > 40 or name in ('.', '..') or any(char not in allowed for char in name): raise ValueError('invalid log file name')"
      );
      this.addLine("return 'brickwright-log-' + name");
      this.indentLevel--;
      this.addLine("");

      this.addLine("def read_log(name):");
      this.indentLevel++;
      this.addLine(
        "with open(log_path(name), 'r') as file: return file.read()"
      );
      this.indentLevel--;
      this.addLine("");

      this.addLine("def list_log_files():");
      this.indentLevel++;
      this.addLine(
        "return sorted(name[len('brickwright-log-'):] for name in os.listdir() if name.startswith('brickwright-log-'))"
      );
      this.indentLevel--;
      this.addLine("");

      this.addLine("def face_up_name():");
      this.indentLevel++;
      this.addLine("value = motion_sensor.up_face()");
      this.addLine(
        "for name in ('TOP', 'FRONT', 'RIGHT', 'BOTTOM', 'BACK', 'LEFT'):"
      );
      this.indentLevel++;
      this.addLine(
        "if getattr(motion_sensor, name, object()) == value: return name.lower()"
      );
      this.indentLevel--;
      this.addLine("return 'unknown'");
      this.indentLevel--;
      this.addLine("");

      this.addLine("def hub_gesture_name():");
      this.indentLevel++;
      this.addLine("value = motion_sensor.gesture()");
      this.addLine("names = {'TAPPED': 'tapped', 'DOUBLE_TAPPED': 'doubletapped', 'SHAKEN': 'shake', 'FALLING': 'freefall'}");
      this.addLine("for constant, label in names.items():");
      this.indentLevel++;
      this.addLine("if getattr(motion_sensor, constant, object()) == value: return label");
      this.indentLevel--;
      this.addLine("return 'none'");
      this.indentLevel--;
      this.addLine("");

      this.addLine("def set_yaw_reference_face(name):");
      this.indentLevel++;
      this.addLine("name = str(name).upper()");
      this.addLine("if name not in ('TOP', 'FRONT', 'RIGHT', 'BOTTOM', 'BACK', 'LEFT'): raise ValueError('invalid yaw reference face')");
      this.addLine("face = getattr(motion_sensor, name, None)");
      this.addLine("if face is None: raise NotImplementedError('yaw reference face is unavailable')");
      this.addLine("if not motion_sensor.set_yaw_face(face): raise RuntimeError('hub rejected yaw reference face')");
      this.indentLevel--;
      this.addLine("");

      this.addLine("def hub_button_pressed(name):");
      this.indentLevel++;
      this.addLine("name = str(name).lower()");
      this.addLine("if name == 'left': return button.pressed(button.LEFT)");
      this.addLine("if name == 'right': return button.pressed(button.RIGHT)");
      this.addLine(
        "raise NotImplementedError('SPIKE 3 public button API does not expose ' + name + ' button state')"
      );
      this.indentLevel--;
      this.addLine("");

      this.addLine("def hub_gesture_is(name):");
      this.indentLevel++;
      this.addLine(
        "names = {'tapped': 'TAPPED', 'doubletapped': 'DOUBLE_TAPPED', 'shake': 'SHAKEN', 'freefall': 'FALLING'}"
      );
      this.addLine("enum_name = names.get(str(name).lower())");
      this.addLine(
        "if enum_name is None or not hasattr(motion_sensor, enum_name): raise ValueError('unknown SPIKE gesture: ' + str(name))"
      );
      this.addLine(
        "return motion_sensor.gesture() == getattr(motion_sensor, enum_name)"
      );
      this.indentLevel--;
      this.addLine("");

      this.addLine(
        "async def wait_for_sensor_hat(kind, expected, port_name=None):"
      );
      this.indentLevel++;
      this.addLine("previous = False");
      this.addLine("while True:");
      this.indentLevel++;
      this.addLine("check_stop()");
      this.addLine("if kind == 'gesture':");
      this.indentLevel++;
      this.addLine("if hub_gesture_is(expected): return");
      this.indentLevel--;
      this.addLine("elif kind == 'button':");
      this.indentLevel++;
      this.addLine("current = hub_button_pressed(expected)");
      this.addLine("if current and not previous: return");
      this.addLine("previous = current");
      this.indentLevel--;
      this.addLine("elif kind == 'color':");
      this.indentLevel++;
      this.addLine("expected_color = int(expected)");
      this.addLine(
        "current = spike_color_index(color_sensor.color(require_device(port_name))) == expected_color"
      );
      this.addLine("if current and not previous: return");
      this.addLine("previous = current");
      this.indentLevel--;
      this.addLine("elif kind == 'force':");
      this.indentLevel++;
      this.addLine("target = require_device(port_name)");
      this.addLine("pressed = force_sensor.pressed(target)");
      this.addLine("force = force_sensor.force(target)");
      this.addLine(
        "current = pressed if expected == 'pressed' else (not pressed if expected == 'released' else force > 8)"
      );
      this.addLine("if current and not previous: return");
      this.addLine("previous = current");
      this.indentLevel--;
      this.addLine("else:");
      this.indentLevel++;
      this.addLine("raise ValueError('unknown sensor event: ' + str(kind))");
      this.indentLevel--;
      this.addLine("await runloop.sleep_ms(20)");
      this.indentLevel--;
      this.indentLevel--;
      this.addLine("");

      this.addLine("def parse_matrix3_pattern(pattern):");
      this.indentLevel++;
      this.addLine(
        "codes = {'.': 0, 'm': 1, 'v': 2, 'b': 3, 't': 4, 'n': 5, 'g': 6, 'y': 7, 'o': 8, 'r': 9, 'w': 10}"
      );
      this.addLine("tokens = str(pattern).replace(',', ' ').split()");
      this.addLine(
        "if len(tokens) != 9: raise ValueError('3x3 pattern must contain exactly nine color/brightness tokens')"
      );
      this.addLine("pixels = []");
      this.addLine("for token in tokens:");
      this.indentLevel++;
      this.addLine(
        "if len(token) not in (2, 3) or token[0].lower() not in codes or token[1:] not in ('0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10'): raise ValueError('invalid 3x3 color/brightness token: ' + token)"
      );
      this.addLine(
        "pixels.append((spike_color(codes[token[0].lower()]), int(token[1:])))"
      );
      this.indentLevel--;
      this.addLine("return pixels");
      this.indentLevel--;
      this.addLine("");

      // A reporter must not turn an absent accessory into a believable zero.
      this.addLine("def get_sensor(port):");
      this.indentLevel++;
      this.addLine("return require_device(port)");
      this.indentLevel--;
      this.addLine("");
    }

    generateBroadcastHelper() {
      this.addLine("async def trigger_broadcast(message):");
      this.indentLevel++;
      this.addLine('"""Trigger all handlers for broadcast"""');
      this.addLine("if message in broadcasts:");
      this.indentLevel++;
      this.addLine("for handler in broadcasts[message]:");
      this.indentLevel++;
      this.addLine("await handler()");
      this.indentLevel--;
      this.indentLevel--;
      this.indentLevel--;
      this.addLine("");
    }

    generateBroadcastWaitHelper() {
      this.addLine("async def trigger_broadcast_wait(message):");
      this.indentLevel++;
      this.addLine('"""Trigger broadcast and wait for completion"""');
      this.addLine("if message in broadcasts:");
      this.indentLevel++;
      this.addLine("for handler in broadcasts[message]:");
      this.indentLevel++;
      this.addLine("await handler()");
      this.indentLevel--;
      this.indentLevel--;
      this.indentLevel--;
      this.addLine("");
    }

    generateMainExecution() {
      if (this.mainScripts.length > 0) {
        this.addLine("# Main execution");
        this.addLine("if __name__ == '__main__':");
        this.indentLevel++;
        this.addLine("try:");
        this.indentLevel++;
        this.addLine(
          `runloop.run(${this.mainScripts.map((name) => `${name}()`).join(", ")})`
        );
        this.indentLevel--;
        this.addLine("except KeyboardInterrupt:");
        this.indentLevel++;
        this.addLine('print("Program stopped")');
        this.indentLevel--;
        this.addLine("except SystemExit:");
        this.indentLevel++;
        this.addLine('print("Program exited")');
        this.indentLevel--;
        this.addLine("finally:");
        this.indentLevel++;
        this.addLine('print("Cleaning up...")');
        this.addLine("# Stop all motors");
        this.addLine('for port_name in "ABCDEF":');
        this.indentLevel++;
        this.addLine("try:");
        this.indentLevel++;
        this.addLine("target = port_ref(port_name)");
        this.addLine(
          "if device.ready(target): motor.stop(target, stop=motor.BRAKE)"
        );
        this.indentLevel--;
        this.addLine("except Exception:");
        this.indentLevel++;
        this.addLine("pass");
        this.indentLevel--;
        this.indentLevel--;
        this.indentLevel--;
        this.indentLevel--;
      }
    }

    /**
     * Safely add code inside an if block
     * If no code is provided, adds 'pass'
     */
    safeIfBlock(condition, codeFunction) {
      this.addLine(`if ${condition}:`);
      this.indentLevel++;

      const startLineCount = this.pythonCode.split("\n").length;
      codeFunction();
      const endLineCount = this.pythonCode.split("\n").length;

      // If no code was added, add 'pass'
      if (startLineCount === endLineCount) {
        this.addLine("pass");
      }

      this.indentLevel--;
    }

    processTarget(target) {
      const blocks = target.blocks;
      const blockArray = blocks._blocks;
      const blockKeys = Object.keys(blockArray);

      this.log("Processing target blocks", { count: blockKeys.length });

      const hatBlocks = [];
      for (let i = 0; i < blockKeys.length; i++) {
        const block = blockArray[blockKeys[i]];
        if (
          block.opcode &&
          (block.opcode.startsWith("event_when") ||
            [
              "spikeprime_whenGesture",
              "spikeprime_whenColor",
              "spikeprime_whenForceSensor",
              "spikeprime_whenButtonPressed",
            ].includes(block.opcode))
        ) {
          hatBlocks.push(block);
        }
      }

      this.log("Found hat blocks", { count: hatBlocks.length });

      for (let i = 0; i < hatBlocks.length; i++) {
        this.processHatBlock(hatBlocks[i], blocks);
      }
    }

    processHatBlock(hatBlock, blocks) {
      this.addLine("# Event: " + hatBlock.opcode);

      const opcode = hatBlock.opcode;
      let funcName = "";

      if (opcode === "event_whenflagclicked") {
        funcName = "on_green_flag_" + this.scriptCounter;
      } else if (opcode === "event_whenbroadcastreceived") {
        const broadcastName = this.getFieldValue(hatBlock, "BROADCAST_OPTION");
        funcName =
          "on_broadcast_" +
          this.sanitizeName(broadcastName) +
          "_" +
          this.scriptCounter;
      } else if (opcode === "event_whenkeypressed") {
        const key = this.getFieldValue(hatBlock, "KEY_OPTION");
        funcName =
          "on_key_" + this.sanitizeName(key) + "_" + this.scriptCounter;
      } else if (opcode === "spikeprime_whenGesture") {
        funcName = "on_gesture_" + this.scriptCounter;
      } else if (opcode === "spikeprime_whenColor") {
        funcName = "on_color_" + this.scriptCounter;
      } else if (opcode === "spikeprime_whenForceSensor") {
        funcName = "on_force_" + this.scriptCounter;
      } else if (opcode === "spikeprime_whenButtonPressed") {
        funcName = "on_button_" + this.scriptCounter;
      } else {
        funcName = "on_event_" + this.scriptCounter;
      }

      this.scriptCounter++;

      this.addLine("async def " + funcName + "():");
      this.indentLevel++;
      if (opcode === "spikeprime_whenGesture") {
        const expected = this.getInputValue(hatBlock, "GESTURE", blocks);
        this.addLine(`await wait_for_sensor_hat("gesture", ${expected})`);
      } else if (opcode === "spikeprime_whenColor") {
        const expected = this.getInputValue(hatBlock, "COLOR", blocks).replace(/"/g, "");
        const expectedColorId = normalizeSpikeColorId(expected);
        if (expectedColorId === null) throw new Error(`Unsupported color selection: ${expected}`);
        const portName = this.getInputValue(hatBlock, "PORT", blocks);
        this.addLine(
          `await wait_for_sensor_hat("color", ${expectedColorId}, ${portName})`
        );
      } else if (opcode === "spikeprime_whenForceSensor") {
        const expected = this.getInputValue(hatBlock, "STATE", blocks);
        const portName = this.getInputValue(hatBlock, "PORT", blocks);
        this.addLine(
          `await wait_for_sensor_hat("force", ${expected}, ${portName})`
        );
      } else if (opcode === "spikeprime_whenButtonPressed") {
        const expected = this.getInputValue(hatBlock, "BUTTON", blocks);
        this.addLine(`await wait_for_sensor_hat("button", ${expected})`);
      } else if (opcode === "event_whenkeypressed") {
        this.addLine(
          'raise NotImplementedError("keyboard events are not available in a standalone hub program")'
        );
      }

      // Measure what the body EMITS, not how many blocks we walked. The old
      // guard counted visited blocks, so a script made only of opcodes this
      // transpiler has no case for produced `def f():` with nothing under it --
      // a Python IndentationError from an otherwise valid project. Found by
      // compiling a corpus of pseudocode programs with python3.
      let currentBlockId = hatBlock.next;
      const bodyStart = this.pythonCode.length;

      while (currentBlockId) {
        const block = blocks._blocks[currentBlockId];
        if (!block) break;

        this.processBlock(block, blocks);
        currentBlockId = block.next;
      }

      // A comment is not a statement. The emitter writes
      // `# Unknown block: <opcode>` for an opcode it has no case for, so
      // pythonCode grows while the body stays empty as far as Python is
      // concerned -- still an IndentationError. Require a line that is
      // neither blank nor a comment.
      const body = this.pythonCode.slice(bodyStart);
      const hasStatement = body
        .split("\n")
        .some((line) => line.trim() !== "" && !line.trim().startsWith("#"));

      if (!hasStatement) {
        // Keep the function valid and say why it is empty, so the gap shows up
        // in the generated source rather than at runtime on the hub.
        this.addLine("pass  # no statement in this script could be translated");
      }

      this.indentLevel--;
      this.addLine("");

      if (opcode === "event_whenflagclicked") {
        this.mainScripts.push(funcName);
      } else if (
        [
          "spikeprime_whenGesture",
          "spikeprime_whenColor",
          "spikeprime_whenForceSensor",
          "spikeprime_whenButtonPressed",
          "event_whenkeypressed",
        ].includes(opcode)
      ) {
        this.mainScripts.push(funcName);
      } else if (opcode === "event_whenbroadcastreceived") {
        const broadcastName = this.getFieldValue(hatBlock, "BROADCAST_OPTION");
        this.addLine(
          'broadcasts["' + broadcastName + '"].append(' + funcName + ")"
        );
        this.addLine("");
      }
    }

    processBlock(block, blocks) {
      const opcode = block.opcode;
      this.log("Processing block", { opcode });

      // ============================================================================
      // SPIKE PRIME BLOCKS
      // ============================================================================

      // Movement blocks
      if (opcode === "spikeprime_setMovementMotors") {
        const portA = this.getInputValue(block, "PORT_A", blocks).replace(
          /"/g,
          ""
        );
        const portB = this.getInputValue(block, "PORT_B", blocks).replace(
          /"/g,
          ""
        );
        const circumference = this.getInputValue(
          block,
          "WHEEL_CIRCUMFERENCE_CM",
          blocks
        );
        this.addLine(`# Set movement motors to ${portA} and ${portB}`);
        this.addLine(
          "global movement_motors, movement_pair_configured, movement_wheel_circumference_cm"
        );
        this.addLine(
          `if "${portA}" == "${portB}": raise ValueError("movement motors must use different ports")`
        );
        this.addLine(`movement_motors = ["${portA}", "${portB}"]`);
        this.addLine(
          `movement_wheel_circumference_cm = float(${circumference}) if float(${circumference}) > 0 else None`
        );
        this.addLine(
          `motor_pair.pair(motor_pair.PAIR_1, require_device("${portA}"), require_device("${portB}"))`
        );
        this.addLine("movement_pair_configured = True");
      } else if (opcode === "spikeprime_moveForward") {
        const direction = this.getInputValue(
          block,
          "DIRECTION",
          blocks
        ).replace(/"/g, "");
        const value = this.getInputValue(block, "VALUE", blocks);
        const unit = this.getInputValue(block, "UNIT", blocks).replace(
          /"/g,
          ""
        );
        const dirMult = direction === "forward" ? 1 : -1;
        this.addLine("ensure_movement_pair()");

        if (unit === "cm" || unit === "in") {
          const centimeters = unit === "cm" ? value : `(${value} * 2.54)`;
          this.addLine(
            "if movement_wheel_circumference_cm is None or movement_wheel_circumference_cm <= 0:"
          );
          this.indentLevel++;
          this.addLine(
            "raise ValueError('set a positive wheel circumference before moving by distance')"
          );
          this.indentLevel--;
          this.addLine(
            `distance_degrees = int((${centimeters} / movement_wheel_circumference_cm) * 360 * ${dirMult})`
          );
          this.addLine(
            "await motor_pair.move_for_degrees(motor_pair.PAIR_1, distance_degrees, 0, velocity=abs(pair_velocity(movement_speed)), stop=movement_stop_mode, acceleration=movement_acceleration, deceleration=movement_deceleration)"
          );
        } else if (unit === "rotations" || unit === "degrees") {
          const amount = unit === "rotations" ? `(${value} * 360)` : value;
          this.addLine(
            `await motor_pair.move_for_degrees(motor_pair.PAIR_1, int(${amount} * ${dirMult}), 0, velocity=abs(pair_velocity(movement_speed)), stop=movement_stop_mode, acceleration=movement_acceleration, deceleration=movement_deceleration)`
          );
        } else if (unit === "seconds") {
          this.addLine(
            `await motor_pair.move_for_time(motor_pair.PAIR_1, max(1, int(${value} * 1000)), 0, velocity=pair_velocity(movement_speed) * ${dirMult}, stop=movement_stop_mode, acceleration=movement_acceleration, deceleration=movement_deceleration)`
          );
        } else {
          this.addLine(`raise ValueError("unsupported move unit: ${unit}")`);
        }
      } else if (opcode === "spikeprime_steer") {
        const steering = this.getInputValue(block, "STEERING", blocks);
        this.addLine("ensure_movement_pair()");
        this.addLine(
          `motor_pair.move(motor_pair.PAIR_1, max(-100, min(100, int(${steering}))), velocity=pair_velocity(movement_speed), acceleration=movement_acceleration)`
        );
      } else if (opcode === "spikeprime_motorPairMove") {
        const steering = this.getInputValue(block, "STEERING", blocks);
        const speed = this.getInputValue(block, "SPEED", blocks);
        this.addLine("ensure_movement_pair()");
        this.addLine(
          `motor_pair.move(motor_pair.PAIR_1, max(-100, min(100, int(${steering}))), velocity=pair_velocity(${speed}), acceleration=movement_acceleration)`
        );
      } else if (opcode === "spikeprime_startTank") {
        const leftSpeed = this.getInputValue(block, "LEFT_SPEED", blocks);
        const rightSpeed = this.getInputValue(block, "RIGHT_SPEED", blocks);
        this.addLine("ensure_movement_pair()");
        this.addLine(
          `motor_pair.move_tank(motor_pair.PAIR_1, motor_velocity(require_device(movement_motors[0]), ${leftSpeed}), motor_velocity(require_device(movement_motors[1]), ${rightSpeed}), acceleration=movement_acceleration)`
        );
      } else if (opcode === "spikeprime_setMovementSpeed") {
        const speed = this.getInputValue(block, "SPEED", blocks);
        this.addLine("global movement_speed");
        this.addLine(`movement_speed = max(-100, min(100, int(${speed})))`);
      } else if (opcode === "spikeprime_stopMovement") {
        this.addLine("ensure_movement_pair()");
        this.addLine("motor_pair.stop(motor_pair.PAIR_1, stop=movement_stop_mode)");
      } else if (opcode === "spikeprime_setMovementStopAction") {
        const action = this.getInputValue(block, "ACTION", blocks).replace(/\"/g, "");
        this.addLine(`set_movement_stop_action(${pyStringLiteral(action)})`);
      } else if (opcode === "spikeprime_setMovementAcceleration") {
        const preset = this.getInputValue(block, "ACCELERATION", blocks).replace(/\"/g, "");
        this.addLine(`set_movement_acceleration(${pyStringLiteral(preset)})`);
      } else if (opcode === "spikeprime_setYawFace") {
        const face = this.getInputValue(block, "FACE", blocks).replace(/\"/g, "");
        this.addLine(`set_yaw_reference_face(${pyStringLiteral(face)})`);
      }

      // SPIKE-specific motor blocks
      else if (opcode === "spikeprime_motorRunFor") {
        console.log(
          `[DEBUG] motorRunFor block.inputs:`,
          Object.keys(block.inputs)
        );
        console.log(`[DEBUG] motorRunFor block.fields:`, block.fields);

        // Check if inputs exist
        if (!block.inputs.DIRECTION) {
          console.warn(`[TRANSPILER] DIRECTION input is missing from block!`);
        }
        if (!block.inputs.UNIT) {
          console.warn(`[TRANSPILER] UNIT input is missing from block!`);
        }

        const port = this.getInputValue(block, "PORT", blocks).replace(
          /"/g,
          ""
        );
        let direction = this.getInputValue(block, "DIRECTION", blocks);
        const value = this.getInputValue(block, "VALUE", blocks);
        let unit = this.getInputValue(block, "UNIT", blocks).replace(/"/g, "");

        console.log(
          `[DEBUG] Extracted: PORT=${port}, DIRECTION=${direction}, VALUE=${value}, UNIT=${unit}`
        );

        // Set defaults if missing
        if (!direction || direction === "0" || direction === '"0"') {
          direction = "1";
        }

        if (!unit || unit === "0") {
          unit = "rotations";
        }

        this.usedMotors.add(port);

        const ports = port.includes("+") ? port.split("+") : [port];

        for (const p of ports) {
          this.addLine(`motor = get_motor("${p}")`);
          this.safeIfBlock("motor", () => {
            if (unit === "rotations") {
              this.addLine(
                `await motor.run_for_degrees(int(${value} * 360), ${direction} * motor_speeds["${p}"])`
              );
            } else if (unit === "degrees") {
              this.addLine(
                `await motor.run_for_degrees(int(${value}), ${direction} * motor_speeds["${p}"])`
              );
            } else if (unit === "seconds") {
              this.addLine(
                `await motor.run_for_time(int(${value} * 1000), ${direction} * motor_speeds["${p}"])`
              );
            } else {
              this.addLine(
                `await motor.run_for_degrees(int(${value}), ${direction} * motor_speeds["${p}"])`
              );
            }
          });
        }
      } else if (opcode === "spikeprime_motorRunToPosition") {
        const port = this.getInputValue(block, "PORT", blocks).replace(
          /"/g,
          ""
        );
        const position = this.getInputValue(block, "POSITION", blocks);
        const pathField = block.fields && block.fields.PATH;
        const path = pathField ?
          (typeof pathField === "object" ? pathField.value ?? pathField[0] : pathField) : "shortest";
        if (!MOTOR_ANGLE_PATHS.has(path))
          throw new Error(`Cannot translate motor path ${path}`);

        this.usedMotors.add(port);
        this.addLine(`motor = get_motor("${port}")`);
        this.addLine(`if motor:`);
        this.indentLevel++;
        this.addLine(
          `await motor.run_to_position(${position}, motor_speeds["${port}"], ${pyStringLiteral(path)})`
        );
        this.indentLevel--;
      } else if (opcode === "spikeprime_motorRunToRelativePosition") {
        const port = this.getInputValue(block, "PORT", blocks).replace(/\"/g, "");
        const speed = this.getInputValue(block, "SPEED", blocks);
        const position = this.getInputValue(block, "POSITION", blocks);
        this.usedMotors.add(port);
        this.addLine(`motor = get_motor(${pyStringLiteral(port)})`);
        this.addLine(`await motor.run_to_relative_position(int(${position}), max(1, min(100, int(abs(${speed})))) )`);
      } else if (opcode === "spikeprime_setMotorAcceleration") {
        const port = this.getInputValue(block, "PORT", blocks).replace(/\"/g, "");
        const preset = this.getInputValue(block, "ACCELERATION", blocks).replace(/\"/g, "");
        for (const name of port.split("+")) {
          if (/^[A-F]$/.test(name)) this.addLine(`set_motor_acceleration(${pyStringLiteral(name)}, ${pyStringLiteral(preset)})`);
        }
      } else if (opcode === "spikeprime_motorStart") {
        const port = this.getInputValue(block, "PORT", blocks).replace(
          /"/g,
          ""
        );
        let direction = this.getInputValue(block, "DIRECTION", blocks); // ✅ let not const

        // Set default if missing
        if (!direction || direction === "0" || direction === '"0"') {
          direction = "1";
        }

        this.usedMotors.add(port);

        const ports = port.includes("+") ? port.split("+") : [port];

        for (const p of ports) {
          this.addLine(`motor = get_motor("${p}")`);
          this.safeIfBlock("motor", () => {
            this.addLine(`motor.start(${direction} * motor_speeds["${p}"])`);
          });
        }
      } else if (opcode === "spikeprime_motorStartPower") {
        const port = this.getInputValue(block, "PORT", blocks).replace(
          /"/g,
          ""
        );
        const power = this.getInputValue(block, "POWER", blocks);

        this.usedMotors.add(port);

        const ports = port.includes("+") ? port.split("+") : [port];

        for (const p of ports) {
          this.addLine(`motor = get_motor("${p}")`);
          this.safeIfBlock("motor", () => {
            // Unregulated: the hub module's duty cycle, -100..100.
            this.addLine(`motor.pwm(int(max(-100, min(100, ${power}))))`);
          });
        }
      } else if (opcode === "spikeprime_motorStop") {
        const port = this.getInputValue(block, "PORT", blocks).replace(
          /"/g,
          ""
        );

        this.usedMotors.add(port);

        const ports = port.includes("+") ? port.split("+") : [port];

        for (const p of ports) {
          this.addLine(`motor = get_motor("${p}")`);
          this.addLine(`motor.stop()`);
        }
      } else if (opcode === "spikeprime_motorSetSpeed") {
        const port = this.getInputValue(block, "PORT", blocks).replace(
          /"/g,
          ""
        );
        const speed = this.getInputValue(block, "SPEED", blocks);
        this.addLine(`# Set motor ${port} speed to ${speed}`);
        for (const name of port.split("+")) {
          if (/^[A-F]$/.test(name)) {
            this.addLine(
              `motor_speeds["${name}"] = max(-100, min(100, int(${speed})))`
            );
          }
        }
      } else if (opcode === "spikeprime_motorSetStopAction") {
        const port = this.getInputValue(block, "PORT", blocks).replace(
          /"/g,
          ""
        );
        const action = this.getInputValue(block, "ACTION", blocks).replace(
          /"/g,
          ""
        );
        this.addLine(`set_motor_stop_action("${port}", "${action}")`);
      } else if (opcode === "spikeprime_resetMotorPosition") {
        const port = this.getInputValue(block, "PORT", blocks).replace(
          /"/g,
          ""
        );
        const position = this.getInputValue(block, "POSITION", blocks);

        this.usedMotors.add(port);
        this.addLine(`motor = get_motor("${port}")`);
        this.addLine(`if motor:`);
        this.indentLevel++;
        this.addLine(`motor.preset(${position})`);
        this.indentLevel--;
      }

      // Display blocks
      else if (opcode === "spikeprime_displayText") {
        const text = this.getInputValue(block, "TEXT", blocks);
        this.addLine(`await light_matrix.write(str(${text}))`);
      } else if (opcode === "spikeprime_displayImage") {
        const matrix = this.getInputValue(block, "MATRIX", blocks).replace(
          /"/g,
          ""
        );
        const symbol = (matrix.replace(/\D/g, "") + "0".repeat(25)).slice(
          0,
          25
        );
        const pixels = [...symbol].map((value) => `int(${value}) * 100 // 9`);
        this.addLine(`light_matrix.show([${pixels.join(", ")}])`);
      } else if (opcode === "spikeprime_displayPattern") {
        const pattern = this.getInputValue(block, "PATTERN", blocks).replace(
          /"/g,
          ""
        );
        const patternData = DisplayPatterns[pattern];
        if (patternData) {
          const pixels = patternData
            .split("")
            .map((value) => Math.min(15, parseInt(value, 16) || 0))
            .map((value) => String(Math.round((value * 100) / 15)));
          this.addLine(`light_matrix.show([${pixels.join(", ")}])`);
        } else {
          this.addLine(
            `raise ValueError("unknown built-in display pattern: ${pattern}")`
          );
        }
      } else if (opcode === "spikeprime_displayClear") {
        this.addLine(`light_matrix.clear()`);
      } else if (opcode === "spikeprime_displayShowImage") {
        const image = this.getInputValue(block, "IMAGE", blocks);
        this.addLine(`image_id = int(${image})`);
        this.addLine(
          `if image_id < 1 or image_id > 67: raise ValueError("image ID must be 1..67")`
        );
        this.addLine(`light_matrix.show_image(image_id)`);
      } else if (opcode === "spikeprime_setPixel") {
        const x = this.getInputValue(block, "X", blocks);
        const y = this.getInputValue(block, "Y", blocks);
        const brightness = this.getInputValue(block, "BRIGHTNESS", blocks);
        this.addLine(`pixel_x = int(${x}) - 1`);
        this.addLine(`pixel_y = int(${y}) - 1`);
        this.addLine(
          `if pixel_x < 0 or pixel_x > 4 or pixel_y < 0 or pixel_y > 4: raise ValueError("5x5 pixel coordinates must be 1..5")`
        );
        this.addLine(
          `light_matrix.set_pixel(pixel_x, pixel_y, max(0, min(100, int(${brightness}))))`
        );
      } else if (opcode === "spikeprime_rotateDisplay") {
        const angle = this.getInputValue(block, "ANGLE", blocks);
        this.addLine(`rotation = int(${angle})`);
        this.addLine(
          `orientations = {90: orientation.RIGHT, -90: orientation.LEFT, 180: orientation.DOWN, -180: orientation.DOWN}`
        );
        this.addLine(
          `if rotation not in orientations: raise ValueError("rotation must be 90, -90, 180, or -180")`
        );
        this.addLine(`light_matrix.set_orientation(orientations[rotation])`);
      } else if (opcode === "spikeprime_setCenterButtonColor") {
        const color = this.getInputValue(block, "COLOR", blocks).replace(
          /"/g,
          ""
        );
        const colorId = CenterLEDColors[color];
        if (!Number.isInteger(colorId) || colorId < 0 || colorId > 10) {
          this.addLine(
            `raise ValueError("unsupported SPIKE 3 hub light color: ${color}")`
          );
        } else {
          this.addLine(`light.color(light.POWER, spike_color(${colorId}))`);
        }
      }

      // Sound blocks
      else if (opcode === "spikeprime_playHubSound") {
        const sound = this.getInputValue(block, "SOUND", blocks).replace(
          /"/g,
          ""
        );
        this.addLine(
          `raise NotImplementedError("SPIKE 3 public hub API does not expose bundled sound-file playback (${sound}); use a supported beep or sound block")`
        );
      } else if (opcode === "spikeprime_playBeep") {
        const freq = this.getInputValue(block, "FREQUENCY", blocks);
        const duration = this.getInputValue(block, "DURATION", blocks);
        this.addLine(
          `await sound.beep(max(100, min(2000, int(${freq}))), max(20, min(10000, int(${duration}))), 100)`
        );
      } else if (opcode === "spikeprime_playNote") {
        const note = this.getInputValue(block, "NOTE", blocks);
        const secs = this.getInputValue(block, "SECS", blocks);
        // Convert MIDI note to frequency
        this.addLine(
          `freq = max(100, min(2000, int(440 * (2 ** ((${note} - 69) / 12)))))`
        );
        this.addLine(
          `await sound.beep(freq, max(20, min(10000, int(${secs} * 1000))), 100)`
        );
      } else if (opcode === "spikeprime_playWaveBeep") {
        const waveform = this.getInputValue(block, "WAVEFORM", blocks).replace(
          /"/g,
          ""
        );
        const freq = this.getInputValue(block, "FREQUENCY", blocks);
        const duration = this.getInputValue(block, "DURATION", blocks);
        const waveforms = {
          sin: 'sound_waveform("WAVEFORM_SINE")',
          square: 'sound_waveform("WAVEFORM_SQUARE")',
          triangle: 'sound_waveform("WAVEFORM_TRIANGLE")',
          sawtooth: 'sound_waveform("WAVEFORM_SAWTOOTH")',
        };
        const waveformCode = waveforms[waveform];
        if (!waveformCode) {
          this.addLine(
            `raise ValueError("unknown beep waveform: ${waveform}")`
          );
        } else {
          this.addLine(
            `await sound.beep(max(100, min(2000, int(${freq}))), max(20, min(10000, int(${duration}))), 100, waveform=${waveformCode})`
          );
        }
      } else if (opcode === "spikeprime_setVolume") {
        const volume = this.getInputValue(block, "VOLUME", blocks);
        this.addLine(`sound.volume(max(0, min(100, int(${volume}))))`);
      } else if (opcode === "spikeprime_stopSound") {
        this.addLine(`sound.stop()`);
      }

      // IMU blocks
      else if (opcode === "spikeprime_resetYaw") {
        this.addLine(`motion_sensor.reset_yaw(0)`);
      } else if (opcode === "spikeprime_presetYaw") {
        const angle = this.getInputValue(block, "ANGLE", blocks);
        this.addLine(`motion_sensor.reset_yaw(int(${angle}))`);
      }

      // 3x3 Matrix blocks
      else if (opcode === "spikeprime_setMatrix3x3ColorGrid") {
        const port = this.getInputValue(block, "PORT", blocks).replace(
          /"/g,
          ""
        );
        const pixels = [
          "P1",
          "P2",
          "P3",
          "P4",
          "P5",
          "P6",
          "P7",
          "P8",
          "P9",
        ].map((pixel) => {
          const emoji = this.getInputValue(block, pixel, blocks).replace(
            /"/g,
            ""
          );
          const colorId = ColorEmojiMap[emoji] ?? -1;
          return `(spike_color(${colorId}), 5)`;
        });
        this.addLine(
          `color_matrix.show(require_device("${port}"), [${pixels.join(", ")}])`
        );
      } else if (opcode === "spikeprime_setMatrix3x3Custom") {
        const port = this.getInputValue(block, "PORT", blocks).replace(
          /"/g,
          ""
        );
        const pattern = this.getInputValue(block, "PATTERN", blocks);
        this.addLine(
          `color_matrix.show(require_device("${port}"), parse_matrix3_pattern(${pattern}))`
        );
      } else if (opcode === "spikeprime_setMatrix3x3SolidColor") {
        const port = this.getInputValue(block, "PORT", blocks).replace(
          /"/g,
          ""
        );
        const colorEmoji = this.getInputValue(block, "COLOR", blocks).replace(
          /"/g,
          ""
        );
        const brightness = this.getInputValue(block, "BRIGHTNESS", blocks);
        const colorId = ColorEmojiMap[colorEmoji] ?? -1;
        this.addLine(
          `matrix_pixels = [(spike_color(${colorId}), max(0, min(10, int(${brightness})))) for _ in range(9)]`
        );
        this.addLine(
          `color_matrix.show(require_device("${port}"), matrix_pixels)`
        );
      } else if (opcode === "spikeprime_clearMatrix3x3") {
        const port = this.getInputValue(block, "PORT", blocks).replace(
          /"/g,
          ""
        );
        this.addLine(`color_matrix.clear(require_device("${port}"))`);
      } else if (opcode === "spikeprime_setLightMatrixPixel") {
        const port = this.getInputValue(block, "PORT", blocks).replace(
          /"/g,
          ""
        );
        const x = this.getInputValue(block, "X", blocks);
        const y = this.getInputValue(block, "Y", blocks);
        const brightness = this.getInputValue(block, "BRIGHTNESS", blocks);
        this.addLine(`matrix_port = require_device("${port}")`);
        this.addLine(`matrix_x = int(${x}) - 1; matrix_y = int(${y}) - 1`);
        this.addLine(
          `if matrix_x < 0 or matrix_x > 2 or matrix_y < 0 or matrix_y > 2: raise ValueError("3x3 pixel coordinates must be 1..3")`
        );
        this.addLine(
          `old_pixel = color_matrix.get_pixel(matrix_port, matrix_x, matrix_y)`
        );
        this.addLine(
          `color_matrix.set_pixel(matrix_port, matrix_x, matrix_y, (old_pixel[0], max(0, min(10, int(${brightness}) * 10 // 100))))`
        );
      }

      // Timer blocks
      else if (opcode === "spikeprime_resetTimer") {
        this.addLine("global timer_start");
        this.addLine(`timer_start = time.ticks_ms()`);
      }

      // Sensor blocks
      else if (opcode === "spikeprime_setDistanceLights") {
        const port = this.getInputValue(block, "PORT", blocks).replace(
          /"/g,
          ""
        );
        const tl = this.getInputValue(block, "TL", blocks);
        const tr = this.getInputValue(block, "TR", blocks);
        const bl = this.getInputValue(block, "BL", blocks);
        const br = this.getInputValue(block, "BR", blocks);
        const levels = [tl, tr, bl, br]
          .map((value) => `max(0, min(100, int(${value}) * 100 // 9))`)
          .join(", ");
        this.addLine(
          `distance_sensor.show(require_device("${port}"), [${levels}])`
        );
      }

      // File System blocks
      else if (opcode === "spikeprime_writeLogFile") {
        const filename = this.getInputValue(block, "FILENAME", blocks);
        const text = this.getInputValue(block, "TEXT", blocks);
        this.addLine(`with open(log_path(${filename}), "a") as f:`);
        this.indentLevel++;
        this.addLine(`f.write(str(${text}) + "\\n")`);
        this.indentLevel--;
      } else if (opcode === "spikeprime_readLogFile") {
        const filename = this.getInputValue(block, "FILENAME", blocks);
        this.addLine(`read_log(${filename})`);
      } else if (opcode === "spikeprime_deleteLogFile") {
        const filename = this.getInputValue(block, "FILENAME", blocks);
        this.addLine(`os.remove(log_path(${filename}))`);
      } else if (opcode === "spikeprime_listFiles") {
        this.addLine(`list_log_files()`);
      }

      // Python blocks
      else if (opcode === "spikeprime_runPythonCommand") {
        this.addLine(
          `raise NotImplementedError("Raw Python execution is not included in generated Scratch programs; use the explicit program upload block")`
        );
      } else if (opcode === "spikeprime_runHubCommand") {
        this.addLine(
          `raise NotImplementedError("Hub command strings are not compiled as arbitrary Python")`
        );
      } else if (opcode === "spikeprime_exitScript") {
        this.addLine(`raise SystemExit`);
      }

      // ============================================================================
      // STANDARD SCRATCH BLOCKS
      // ============================================================================

      // Motion blocks
      else if (opcode === "motion_movesteps") {
        const steps = this.getInputValue(block, "STEPS", blocks);
        this.addLine(`# Move ${steps} steps`);
        this.addLine("ensure_movement_pair()");
        this.addLine(
          `await motor_pair.move_for_degrees(motor_pair.PAIR_1, int(${steps} * 3.6), 0, velocity=abs(pair_velocity(50)))`
        );
      } else if (opcode === "motion_turnright") {
        const degrees = this.getInputValue(block, "DEGREES", blocks);
        this.addLine(`# Turn right ${degrees} degrees`);
        this.addLine("ensure_movement_pair()");
        this.addLine(
          `await motor_pair.move_tank_for_degrees(motor_pair.PAIR_1, int(${degrees}), abs(motor_velocity(require_device(movement_motors[0]), 50)), -abs(motor_velocity(require_device(movement_motors[1]), 50)))`
        );
      } else if (opcode === "motion_turnleft") {
        const degrees = this.getInputValue(block, "DEGREES", blocks);
        this.addLine(`# Turn left ${degrees} degrees`);
        this.addLine("ensure_movement_pair()");
        this.addLine(
          `await motor_pair.move_tank_for_degrees(motor_pair.PAIR_1, int(${degrees}), -abs(motor_velocity(require_device(movement_motors[0]), 50)), abs(motor_velocity(require_device(movement_motors[1]), 50)))`
        );
      }

      // Control blocks
      else if (opcode === "control_wait") {
        const duration = this.getInputValue(block, "DURATION", blocks);
        this.addLine(`await runloop.sleep_ms(max(0, int(${duration} * 1000)))`);
        this.addLine(`check_stop()`);
      } else if (opcode === "control_repeat") {
        const times = this.getInputValue(block, "TIMES", blocks);
        this.addLine(`for i in range(int(${times})):`);
        this.indentLevel++;
        this.addLine(`check_stop()`);

        const substackId = this.getSubstackId(block, "SUBSTACK");
        if (substackId) {
          this.processBlockChain(substackId, blocks);
        } else {
          this.addLine(`pass`);
        }
        this.indentLevel--;
      } else if (opcode === "control_forever") {
        this.addLine(`while True:`);
        this.indentLevel++;
        this.addLine(`check_stop()`);

        const substackId = this.getSubstackId(block, "SUBSTACK");
        if (substackId) {
          this.processBlockChain(substackId, blocks);
        } else {
          this.addLine(`pass`);
        }
        this.addLine(`await runloop.sleep_ms(10)`);
        this.indentLevel--;
      } else if (opcode === "control_if") {
        const condition = this.getInputValue(block, "CONDITION", blocks);
        this.addLine(`if ${condition}:`);
        this.indentLevel++;

        const substackId = this.getSubstackId(block, "SUBSTACK");
        if (substackId) {
          this.processBlockChain(substackId, blocks);
        } else {
          this.addLine(`pass`);
        }
        this.indentLevel--;
      } else if (opcode === "control_if_else") {
        const condition = this.getInputValue(block, "CONDITION", blocks);
        this.addLine(`if ${condition}:`);
        this.indentLevel++;

        const substackId = this.getSubstackId(block, "SUBSTACK");
        if (substackId) {
          this.processBlockChain(substackId, blocks);
        } else {
          this.addLine(`pass`);
        }

        this.indentLevel--;
        this.addLine(`else:`);
        this.indentLevel++;

        const substack2Id = this.getSubstackId(block, "SUBSTACK2");
        if (substack2Id) {
          this.processBlockChain(substack2Id, blocks);
        } else {
          this.addLine(`pass`);
        }
        this.indentLevel--;
      } else if (opcode === "control_repeat_until") {
        const condition = this.getInputValue(block, "CONDITION", blocks);
        this.addLine(`while not (${condition}):`);
        this.indentLevel++;
        this.addLine(`check_stop()`);

        const substackId = this.getSubstackId(block, "SUBSTACK");
        if (substackId) {
          this.processBlockChain(substackId, blocks);
        } else {
          this.addLine(`pass`);
        }
        this.indentLevel--;
      } else if (opcode === "control_stop") {
        const stopOption = this.getFieldValue(block, "STOP_OPTION") || "all";
        if (stopOption === "all") {
          this.addLine(`global stop_all`);
          this.addLine(`stop_all = True`);
          this.addLine(`raise SystemExit`);
        } else {
          this.addLine(`return`);
        }
      }

      // Event blocks
      else if (opcode === "event_broadcast") {
        const broadcastInput = this.getInputValue(
          block,
          "BROADCAST_INPUT",
          blocks
        );
        this.addLine(`await trigger_broadcast(${broadcastInput})`);
      } else if (opcode === "event_broadcastandwait") {
        const broadcastInput = this.getInputValue(
          block,
          "BROADCAST_INPUT",
          blocks
        );
        this.addLine(`await trigger_broadcast_wait(${broadcastInput})`);
      }

      // Looks blocks
      else if (opcode === "looks_say" || opcode === "looks_sayforsecs") {
        const message = this.getInputValue(block, "MESSAGE", blocks);
        this.addLine(`await light_matrix.write(str(${message}))`);
        if (opcode === "looks_sayforsecs") {
          const secs = this.getInputValue(block, "SECS", blocks);
          this.addLine(`await runloop.sleep_ms(max(0, int(${secs} * 1000)))`);
          this.addLine(`light_matrix.clear()`);
        }
      }

      // Sound blocks
      else if (opcode === "sound_play" || opcode === "sound_playuntildone") {
        const soundMenu = this.getInputValue(block, "SOUND_MENU", blocks);
        const soundName = soundMenu.replace(/"/g, "");
        this.addLine(
          `raise NotImplementedError(${pyStringLiteral(`Scratch sound asset ${soundName} is not available as a SPIKE hub sound file`)})`
        );
      }

      // Data blocks
      else if (opcode === "data_setvariableto") {
        const varName = this.getFieldValue(block, "VARIABLE");
        const value = this.getInputValue(block, "VALUE", blocks);
        this.addLine(`variables["${varName}"] = ${value}`);
      } else if (opcode === "data_changevariableby") {
        const varName = this.getFieldValue(block, "VARIABLE");
        const value = this.getInputValue(block, "VALUE", blocks);
        this.addLine(
          `variables["${varName}"] = variables.get("${varName}", 0) + (${value})`
        );
      }

      // Default - Unknown block
      else {
        this.addLine(
          `raise NotImplementedError(${pyStringLiteral(`No SPIKE 3 Python translation for ${opcode}`)})`
        );
      }
    }

    processBlockChain(blockId, blocks) {
      let currentId = blockId;
      let chainLength = 0;

      while (currentId) {
        const block = blocks._blocks[currentId];
        if (!block) break;

        chainLength++;
        if (chainLength > 1000) {
          this.log("WARNING: Block chain too long, stopping", { chainLength });
          break;
        }

        this.processBlock(block, blocks);
        currentId = block.next;
      }
    }

    getInputValue(block, inputName, blocks) {
      const input = block.inputs[inputName];

      if (!input) {
        console.log(`[DEBUG] ${inputName} not in inputs, checking fields...`);

        if (block.fields && block.fields[inputName]) {
          const field = block.fields[inputName];
          const value = field.value || field.id || field.name || field[0];
          console.log(`[DEBUG] Found ${inputName} in fields:`, value);

          // Return the value (with or without quotes depending on type)
          if (this.isNumeric(value)) {
            return String(value);
          }
          return pyStringLiteral(value);
        }

        throw new Error(
          `Cannot translate ${block.opcode}: missing input ${inputName}`
        );
      }

      // Handle object-style inputs
      if (typeof input === "object" && !Array.isArray(input)) {
        // Object has { name, block, shadow } structure

        // Try the main block first
        if (input.block && typeof input.block === "string") {
          const refBlock = blocks._blocks[input.block];
          if (refBlock) {
            const result = this.evaluateBlock(refBlock, blocks);
            console.log(
              `[DEBUG] Resolved block reference ${input.block} to:`,
              result
            );
            return result;
          }
        }

        // Fall back to shadow block
        if (input.shadow && typeof input.shadow === "string") {
          const shadowBlock = blocks._blocks[input.shadow];
          if (shadowBlock) {
            const result = this.evaluateBlock(shadowBlock, blocks);
            console.log(
              `[DEBUG] Resolved shadow reference ${input.shadow} to:`,
              result
            );
            return result;
          }
        }

        throw new Error(
          `Cannot translate ${block.opcode}: unresolved input ${inputName}`
        );
      }

      // Handle array-style inputs
      if (!Array.isArray(input)) {
        throw new Error(
          `Cannot translate ${block.opcode}: invalid input ${inputName}`
        );
      }

      const inputType = input[0];
      const inputData = input[1];

      // Type 1, 2, or 3 - may contain block reference or primitive
      if (inputType === 1 || inputType === 2 || inputType === 3) {
        if (Array.isArray(inputData)) {
          const primitiveType = inputData[0];
          const primitiveValue = inputData[1];

          if (
            primitiveType === 4 ||
            primitiveType === 5 ||
            primitiveType === 6 ||
            primitiveType === 7
          ) {
            return String(primitiveValue);
          } else if (primitiveType === 10) {
            if (this.isNumeric(primitiveValue)) {
              return String(primitiveValue);
            }
            return pyStringLiteral(primitiveValue);
          }
        } else if (typeof inputData === "string") {
          const refBlock = blocks._blocks[inputData];
          if (refBlock) return this.evaluateBlock(refBlock, blocks);
        }

        // Handle type 3 with both block reference and shadow
        if (
          inputType === 3 &&
          Array.isArray(inputData) &&
          inputData.length >= 2
        ) {
          // First try the block reference
          if (typeof inputData[0] === "string") {
            const refBlock = blocks._blocks[inputData[0]];
            if (refBlock) return this.evaluateBlock(refBlock, blocks);
          }

          // Fall back to shadow value
          const shadowData = inputData[1];
          if (Array.isArray(shadowData)) {
            const primitiveType = shadowData[0];
            const primitiveValue = shadowData[1];

            if (
              primitiveType === 4 ||
              primitiveType === 5 ||
              primitiveType === 6 ||
              primitiveType === 7
            ) {
              return String(primitiveValue);
            } else if (primitiveType === 10) {
              if (this.isNumeric(primitiveValue)) {
                return String(primitiveValue);
              }
              return pyStringLiteral(primitiveValue);
            }
          }
        }
      }

      throw new Error(
        `Cannot translate ${block.opcode}: unsupported input ${inputName}`
      );
    }

    evaluateBlock(block, blocks) {
      console.log(`[DEBUG] evaluateBlock called:`, {
        opcode: block.opcode,
        hasFields: !!block.fields,
        fields: block.fields,
        hasInputs: !!block.inputs,
      });

      // Number blocks
      if (
        block.opcode === "math_number" ||
        block.opcode === "math_whole_number" ||
        block.opcode === "math_positive_number" ||
        block.opcode === "math_integer"
      ) {
        const num = this.getFieldValue(block, "NUM");
        return num || "0";
      }
      // Text blocks
      else if (block.opcode === "text") {
        const text = this.getFieldValue(block, "TEXT");
        if (this.isNumeric(text)) return String(text);
        return pyStringLiteral(text || "");
      }

      // Menu blocks - extract field value
      else if (block.opcode && block.opcode.startsWith("spikeprime_menu_")) {
        // Extract menu name: "spikeprime_menu_DIRECTION" -> "DIRECTION"
        const menuName = block.opcode.replace("spikeprime_menu_", "");

        console.log(
          `[DEBUG] Menu block ${block.opcode}, fields:`,
          block.fields
        );

        let value = null;

        // Try the menu name as field name
        if (block.fields && block.fields[menuName]) {
          const field = block.fields[menuName];
          value = field.value || field.id || field.name || field[0];
        }

        // Try first available field
        if (!value && block.fields) {
          const fieldNames = Object.keys(block.fields);
          if (fieldNames.length > 0) {
            const field = block.fields[fieldNames[0]];
            value = field.value || field.id || field.name || field[0];
          }
        }

        if (!value) {
          throw new Error(
            `Cannot translate ${block.opcode}: menu value is missing`
          );
        }

        console.log(`[DEBUG] Extracted menu value:`, value);

        // Determine if numeric or string
        const numericMenus = ["DIRECTION", "BRIGHTNESS", "BRIGHTNESS_1_TO_10"];

        if (numericMenus.includes(menuName) || this.isNumeric(value)) {
          return String(value); // Return as number (no quotes)
        }

        return pyStringLiteral(value); // Return as string (with quotes)
      }

      // Event broadcast menu
      else if (block.opcode === "event_broadcast_menu") {
        const broadcast = this.getFieldValue(block, "BROADCAST_OPTION");
        return pyStringLiteral(broadcast || "message1");
      }

      // Variables
      else if (block.opcode === "data_variable") {
        const varName = this.getFieldValue(block, "VARIABLE");
        return `variables.get("${varName}", 0)`;
      }

      // SPIKE sensor reporters
      else if (block.opcode === "spikeprime_getPosition") {
        const port = this.getInputValue(block, "PORT", blocks).replace(
          /"/g,
          ""
        );
        this.usedSensors.add(port);
        return `((require_reading(motor.absolute_position(require_device("${port}")), "absolute motor position") % 360) + 360) % 360`;
      } else if (block.opcode === "spikeprime_getRelativePosition") {
        const port = this.getInputValue(block, "PORT", blocks).replace(
          /"/g,
          ""
        );
        return `require_reading(motor.relative_position(require_device("${port}")), "relative motor position")`;
      } else if (block.opcode === "spikeprime_getAbsolutePosition") {
        const port = this.getInputValue(block, "PORT", blocks).replace(
          /"/g,
          ""
        );
        return `require_reading(motor.absolute_position(require_device("${port}")), "absolute motor position")`;
      } else if (block.opcode === "spikeprime_getSpeed") {
        const port = this.getInputValue(block, "PORT", blocks).replace(
          /"/g,
          ""
        );
        this.usedSensors.add(port);
        return `require_reading(motor.velocity(require_device("${port}")), "motor velocity")`;
      } else if (block.opcode === "spikeprime_getAngle") {
        const axis = this.getInputValue(block, "AXIS", blocks).replace(
          /"/g,
          ""
        );
        const axisMap = { pitch: 1, roll: 2, yaw: 0 };
        const idx = axisMap[axis] ?? 0;
        return `motion_sensor.tilt_angles()[${idx}] / 10`;
      } else if (
        block.opcode === "spikeprime_getGyroRate" ||
        block.opcode === "spikeprime_getFilteredGyroRate"
      ) {
        const axis = this.getInputValue(block, "AXIS", blocks).replace(
          /"/g,
          ""
        );
        const idx = { roll: 0, pitch: 1, yaw: 2 }[axis] ?? 2;
        const raw =
          block.opcode === "spikeprime_getGyroRate" ? "True" : "False";
        return `motion_sensor.angular_velocity(${raw})[${idx}] / 10`;
      } else if (
        block.opcode === "spikeprime_getAcceleration" ||
        block.opcode === "spikeprime_getFilteredAcceleration"
      ) {
        const axis = this.getInputValue(block, "AXIS", blocks).replace(
          /"/g,
          ""
        );
        const idx = { x: 0, y: 1, z: 2 }[axis] ?? 0;
        const raw =
          block.opcode === "spikeprime_getAcceleration" ? "True" : "False";
        return `motion_sensor.acceleration(${raw})[${idx}]`;
      } else if (block.opcode === "spikeprime_getBatteryLevel") {
        return `unsupported_reporter("battery percentage")`;
      } else if (block.opcode === "spikeprime_getBatteryTemperature") {
        return `unsupported_reporter("battery temperature")`;
      } else if (block.opcode === "spikeprime_getHubTemperature") {
        return `hub.temperature() / 10`;
      } else if (block.opcode === "spikeprime_getHubCurrent") {
        return `unsupported_reporter("hub current")`;
      } else if (block.opcode === "spikeprime_getHubVoltage") {
        return `unsupported_reporter("hub voltage")`;
      } else if (block.opcode === "spikeprime_getTimer") {
        return "(time.ticks_diff(time.ticks_ms(), timer_start) / 1000.0)";
      } else if (block.opcode === "spikeprime_getDistance") {
        const port = this.getInputValue(block, "PORT", blocks).replace(
          /"/g,
          ""
        );
        this.usedSensors.add(port);
        return `distance_cm("${port}")`;
      } else if (block.opcode === "spikeprime_getDistanceIn") {
        const port = this.getInputValue(block, "PORT", blocks).replace(
          /"/g,
          ""
        );
        const unit = this.getInputValue(block, "UNIT", blocks).replace(
          /"/g,
          ""
        );
        return `distance_value(${pyStringLiteral(port)}, ${pyStringLiteral(unit)})`;
      } else if (block.opcode === "spikeprime_isDistanceCompared") {
        const port = this.getInputValue(block, "PORT", blocks).replace(/\"/g, "");
        const threshold = this.getInputValue(block, "DISTANCE", blocks);
        const unit = this.getInputValue(block, "UNIT", blocks).replace(/\"/g, "");
        const relation = this.getInputValue(block, "RELATION", blocks).replace(/\"/g, "").toLowerCase();
        if (!["near", "far"].includes(relation)) throw new Error(`Unsupported distance relation: ${relation}`);
        this.usedSensors.add(port);
        const operator = relation === "near" ? "<" : ">";
        return `compare_number(distance_value(${pyStringLiteral(port)}, ${pyStringLiteral(unit)}), ${pyStringLiteral(operator)}, float(${threshold}))`;
      } else if (block.opcode === "spikeprime_readLogFile") {
        const filename = this.getInputValue(block, "FILENAME", blocks);
        return `read_log(${filename})`;
      } else if (block.opcode === "spikeprime_listFiles") {
        return '", ".join(list_log_files())';
      } else if (block.opcode === "spikeprime_getColor") {
        const port = this.getInputValue(block, "PORT", blocks).replace(
          /"/g,
          ""
        );
        this.usedSensors.add(port);
        return `spike_color_index(color_sensor.color(require_device("${port}")))`;
      } else if (block.opcode === "spikeprime_isColor") {
        const port = this.getInputValue(block, "PORT", blocks).replace(
          /"/g,
          ""
        );
        const expected = this.getInputValue(block, "COLOR", blocks).replace(/"/g, "");
        const expectedColorId = normalizeSpikeColorId(expected);
        if (expectedColorId === null) throw new Error(`Unsupported color selection: ${expected}`);
        this.usedSensors.add(port);
        return `(spike_color_index(color_sensor.color(require_device("${port}"))) == ${expectedColorId})`;
      } else if (block.opcode === "spikeprime_getReflection") {
        const port = this.getInputValue(block, "PORT", blocks).replace(
          /"/g,
          ""
        );
        this.usedSensors.add(port);
        return `color_sensor.reflection(require_device("${port}"))`;
      } else if (block.opcode === "spikeprime_isReflectionCompared") {
        const port = this.getInputValue(block, "PORT", blocks).replace(/\"/g, "");
        const operator = this.getInputValue(block, "OPERATOR", blocks).replace(/\"/g, "");
        const threshold = this.getInputValue(block, "THRESHOLD", blocks);
        if (!["<", "=", ">"].includes(operator)) throw new Error(`Unsupported comparison operator: ${operator}`);
        this.usedSensors.add(port);
        return `compare_number(color_sensor.reflection(require_device(${pyStringLiteral(port)})), ${pyStringLiteral(operator)}, float(${threshold}))`;
      } else if (block.opcode === "spikeprime_getAmbientLight") {
        return `unsupported_reporter("ambient light")`;
      } else if (block.opcode === "spikeprime_getColorRGB") {
        const port = this.getInputValue(block, "PORT", blocks).replace(
          /"/g,
          ""
        );
        const channel = this.getInputValue(block, "CHANNEL", blocks).replace(
          /"/g,
          ""
        );
        const idx = { red: 0, green: 1, blue: 2 }[channel] ?? 0;
        this.usedSensors.add(port);
        return `color_sensor.rgbi(require_device("${port}"))[${idx}]`;
      } else if (block.opcode === "spikeprime_getRawColor255") {
        const port = this.getInputValue(block, "PORT", blocks).replace(/\"/g, "");
        const channel = this.getInputValue(block, "CHANNEL", blocks).replace(/\"/g, "").toLowerCase();
        if (!["red", "green", "blue"].includes(channel)) throw new Error(`Unsupported raw color channel: ${channel}`);
        this.usedSensors.add(port);
        return `color_rgb_255(${pyStringLiteral(port)}, ${pyStringLiteral(channel)})`;
      } else if (block.opcode === "spikeprime_getForce") {
        const port = this.getInputValue(block, "PORT", blocks).replace(
          /"/g,
          ""
        );
        this.usedSensors.add(port);
        const unit = this.getInputValue(block, "UNIT", blocks).replace(/\"/g, "").toLowerCase();
        if (!["%", "n"].includes(unit)) throw new Error(`Unsupported force unit: ${unit}`);
        return `force_value(${pyStringLiteral(port)}, ${pyStringLiteral(unit)})`;
      } else if (block.opcode === "spikeprime_isForceSensorPressed") {
        const port = this.getInputValue(block, "PORT", blocks).replace(
          /"/g,
          ""
        );
        const state = this.getInputValue(block, "STATE", blocks).replace(/\"/g, "").toLowerCase();
        if (!["pressed", "released", "hard pressed"].includes(state)) throw new Error(`Unsupported force state: ${state}`);
        this.usedSensors.add(port);
        return `force_state(${pyStringLiteral(port)}, ${pyStringLiteral(state)})`;
      } else if (block.opcode === "spikeprime_isGesture") {
        const gesture = this.getInputValue(block, "GESTURE", blocks).replace(
          /"/g,
          ""
        );
        return `hub_gesture_is("${gesture}")`;
      } else if (
        block.opcode === "spikeprime_getOrientation" ||
        block.opcode === "spikeprime_getFaceUp"
      ) {
        return "face_up_name()";
      } else if (
        block.opcode === "spikeprime_isHubOrientation" ||
        block.opcode === "spikeprime_isOrientation"
      ) {
        const face = this.getInputValue(block, "FACE", blocks).replace(/\"/g, "").toLowerCase();
        if (!["top", "front", "right", "bottom", "back", "left"].includes(face)) throw new Error(`Unsupported hub face: ${face}`);
        return `(face_up_name() == ${pyStringLiteral(face)})`;
      } else if (block.opcode === "spikeprime_getGesture") {
        return "hub_gesture_name()";
      } else if (block.opcode === "spikeprime_isButtonPressed") {
        const name = this.getInputValue(block, "BUTTON", blocks).replace(
          /"/g,
          ""
        );
        return `hub_button_pressed("${name}")`;
      } else if (block.opcode === "spikeprime_getMotorPower") {
        const port = this.getInputValue(block, "PORT", blocks).replace(/\"/g, "");
        this.usedMotors.add(port);
        return `require_reading(motor.get_duty_cycle(require_device(${pyStringLiteral(port)})), "motor duty cycle") / 100`;
      } else if (
        block.opcode === "spikeprime_isConnected" ||
        block.opcode === "spikeprime_getHubType" ||
        block.opcode === "spikeprime_getFirmwareVersion" ||
        block.opcode === "spikeprime_getConnectionMode" ||
        block.opcode === "spikeprime_getCommunicationDiagnostics" ||
        block.opcode === "spikeprime_getCommunicationDiagnosticsSummary" ||
        block.opcode === "spikeprime_getTranspiledCode" ||
        block.opcode === "spikeprime_listScriptsOnHub" ||
        block.opcode === "spikeprime_getReplOutput" ||
        block.opcode === "spikeprime_getReplHistory"
      ) {
        return `unsupported_reporter(${pyStringLiteral(block.opcode.replace("spikeprime_", ""))})`;
      }

      // Operators
      else if (block.opcode === "operator_gt") {
        const op1 = this.getInputValue(block, "OPERAND1", blocks);
        const op2 = this.getInputValue(block, "OPERAND2", blocks);
        return `(${op1} > ${op2})`;
      } else if (block.opcode === "operator_lt") {
        const op1 = this.getInputValue(block, "OPERAND1", blocks);
        const op2 = this.getInputValue(block, "OPERAND2", blocks);
        return `(${op1} < ${op2})`;
      } else if (block.opcode === "operator_equals") {
        const op1 = this.getInputValue(block, "OPERAND1", blocks);
        const op2 = this.getInputValue(block, "OPERAND2", blocks);
        return `(${op1} == ${op2})`;
      } else if (block.opcode === "operator_and") {
        const op1 = this.getInputValue(block, "OPERAND1", blocks);
        const op2 = this.getInputValue(block, "OPERAND2", blocks);
        return `(${op1} and ${op2})`;
      } else if (block.opcode === "operator_or") {
        const op1 = this.getInputValue(block, "OPERAND1", blocks);
        const op2 = this.getInputValue(block, "OPERAND2", blocks);
        return `(${op1} or ${op2})`;
      } else if (block.opcode === "operator_not") {
        const op = this.getInputValue(block, "OPERAND", blocks);
        return `(not ${op})`;
      } else if (block.opcode === "operator_add") {
        const num1 = this.getInputValue(block, "NUM1", blocks);
        const num2 = this.getInputValue(block, "NUM2", blocks);
        return `(${num1} + ${num2})`;
      } else if (block.opcode === "operator_subtract") {
        const num1 = this.getInputValue(block, "NUM1", blocks);
        const num2 = this.getInputValue(block, "NUM2", blocks);
        return `(${num1} - ${num2})`;
      } else if (block.opcode === "operator_multiply") {
        const num1 = this.getInputValue(block, "NUM1", blocks);
        const num2 = this.getInputValue(block, "NUM2", blocks);
        return `(${num1} * ${num2})`;
      } else if (block.opcode === "operator_divide") {
        const num1 = this.getInputValue(block, "NUM1", blocks);
        const num2 = this.getInputValue(block, "NUM2", blocks);
        return `(${num1} / ${num2})`;
      } else if (block.opcode === "operator_random") {
        const from = this.getInputValue(block, "FROM", blocks);
        const to = this.getInputValue(block, "TO", blocks);
        return `random.randint(int(${from}), int(${to}))`;
      } else if (block.opcode === "operator_join") {
        const s1 = this.getInputValue(block, "STRING1", blocks);
        const s2 = this.getInputValue(block, "STRING2", blocks);
        return `(str(${s1}) + str(${s2}))`;
      } else if (block.opcode === "operator_mod") {
        const num1 = this.getInputValue(block, "NUM1", blocks);
        const num2 = this.getInputValue(block, "NUM2", blocks);
        return `(${num1} % ${num2})`;
      } else if (block.opcode === "operator_round") {
        const num = this.getInputValue(block, "NUM", blocks);
        return `round(${num})`;
      } else if (block.opcode === "operator_mathop") {
        const operator = this.getFieldValue(block, "OPERATOR");
        const num = this.getInputValue(block, "NUM", blocks);
        const mathOps = {
          abs: `abs(${num})`,
          floor: `math.floor(${num})`,
          ceiling: `math.ceil(${num})`,
          sqrt: `math.sqrt(${num})`,
          sin: `math.sin(math.radians(${num}))`,
          cos: `math.cos(math.radians(${num}))`,
          tan: `math.tan(math.radians(${num}))`,
          asin: `math.degrees(math.asin(${num}))`,
          acos: `math.degrees(math.acos(${num}))`,
          atan: `math.degrees(math.atan(${num}))`,
          ln: `math.log(${num})`,
          log: `math.log10(${num})`,
          "e ^": `math.exp(${num})`,
          "10 ^": `(10 ** ${num})`,
        };
        return mathOps[operator] || `${num}`;
      }

      throw Object.assign(
        new Error(
          `Unsupported value block in SPIKE Python conversion: ${block.opcode}`
        ),
        {
          code: "ERR_SPIKE_STANDALONE_UNSUPPORTED_VALUE",
          opcode: block.opcode,
        }
      );
    }

    getFieldValue(block, fieldName) {
      if (block.fields && block.fields[fieldName]) {
        const field = block.fields[fieldName];
        // Try multiple possible locations for the value
        const value = field.value || field.id || field.name || field[0];
        return value;
      }
      return null;
    }

    getSubstackId(block, substackName) {
      const substack = block.inputs[substackName];
      if (!substack) return null;

      if (typeof substack === "object" && !Array.isArray(substack)) {
        return substack.block || null;
      }

      if (Array.isArray(substack) && substack.length >= 2) {
        return substack[1];
      }

      return null;
    }

    noteToFrequency(note) {
      if (typeof note === "number") {
        return Math.pow(2, (note - 69 + 12) / 12) * 440;
      }
      return 440;
    }

    getCode() {
      return this.pythonCode;
    }
  }

  // ============================================================================
  // EXTENSION CLASS
  // ============================================================================
  class SpikePrimeExtension {
    constructor(runtime) {
      this.runtime = runtime;
      if (!this.runtime && typeof Scratch !== "undefined" && Scratch.vm) {
        this.runtime = Scratch.vm.runtime;
      }
      // One router standing in for what used to be five extensions. It holds
      // both hubs and forwards every peripheral call to whichever firmware
      // answered, so the blocks below are written against one surface.
      this._peripheral = new HubRouter(this.runtime, "spikeprime");
      this._transpiler = new SpikeTranspiler();
      this._sessionProgramSlots = new Map();
      this._savedControllerStartOperation = null;
      this._internalControllerPreparation = null;
      // The editor's SPIKE control center reads this narrow API instead of
      // reaching into the peripheral transport. It is intentionally read-only
      // except for explicit user actions (connect, install, stop, offline run).
      this._controlCenterAPI = this._createControlCenterAPI();
      this._peripheral.registerControlCenterAPI(this._controlCenterAPI);
      this._cachedBlockOpcodes = null;
      if (this.runtime) {
        // Preserve the earlier bridge for hosts that adopted it already, but
        // the router registered with Scratch VM is the authoritative owner.
        this.runtime.brickwrightSpikePrimeControl = this._controlCenterAPI;
      }
      console.log("🤖 [SPIKE] Extension loaded - Language:", currentLang);
    }

    _programSlotStorageKey() {
      const deviceId = this._peripheral.active?._link?._device?.id || "default";
      return `brickwright.spikeprime.program-slots.${deviceId}`;
    }

    _controllerDeviceId(link = this._peripheral.active?._link) {
      const deviceId = link?._device?.id;
      return typeof deviceId === "string" && deviceId.length > 0
        ? deviceId
        : null;
    }

    _controllerSlotStorageKey(deviceId = this._controllerDeviceId()) {
      const storageDeviceId = deviceId || "default";
      return `brickwright.spikeprime.controller-slot.${storageDeviceId}`;
    }

    _readControllerSlotAtKey(storageKey) {
      try {
        if (typeof localStorage === "undefined" || !storageKey) return null;
        const stored = localStorage.getItem(storageKey);
        if (stored === null || !/^(0|[1-9]\d*)$/.test(stored)) return null;
        const value = Number(stored);
        return Number.isInteger(value) && value <= 19 ? value : null;
      } catch (error) {
        this._peripheral.active?._recordCommunicationError?.(error);
        return null;
      }
    }

    _readControllerSlot() {
      return this._readControllerSlotAtKey(this._controllerSlotStorageKey());
    }

    _readControllerSlotForDevice(deviceId) {
      if (!deviceId) return null;
      return this._readControllerSlotAtKey(
        this._controllerSlotStorageKey(deviceId)
      );
    }

    _writeControllerSlot(slot, deviceId = undefined) {
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.setItem(
            this._controllerSlotStorageKey(
              deviceId === undefined ? this._controllerDeviceId() : deviceId
            ),
            String(slot)
          );
          return true;
        }
        return false;
      } catch (error) {
        this._peripheral.active?._recordCommunicationError?.(error);
        return false;
      }
    }

    _removeControllerSlotForDevice(deviceId) {
      if (!deviceId) return false;
      try {
        if (typeof localStorage === "undefined") return false;
        localStorage.removeItem(this._controllerSlotStorageKey(deviceId));
        return true;
      } catch (error) {
        this._peripheral.active?._recordCommunicationError?.(error);
        return false;
      }
    }

    _createControlCenterAPI() {
      return {
        extensionId: "spikeprime",
        hubRouterId: this._peripheral.instanceId,
        sourceURL: SPIKE_EXTENSION_SOURCE_URL,
        modelChangeEvent: HubRouter.MODEL_CHANGE_EVENT,
        getState: () => this.getControlCenterState(),
        isSensorReadingUsable: (port, reading, measurement, receivedAt) =>
          this._peripheral.isSensorReadingUsable(port, reading, measurement, receivedAt),
        getSupportedBlockOpcodes: (model) =>
          this.getSupportedBlockOpcodes(model),
        setDistanceSensorMode: (port, mode) =>
          this._peripheral.setDistanceSensorMode(port, mode),
        prepareInternalController: (source) =>
          this.prepareInternalControllerForScratch(source),
        supports: (capability) => this._peripheral.supports(capability),
        connect: (mode) => this.connectHubFromControlCenter(mode),
        connectPeripheral: (peripheralId) =>
          this.connectPeripheralFromControlCenter(peripheralId),
        disconnect: () => this.disconnectHub(),
        verifyController: () => this.verifyControllerFromControlCenter(),
        startSavedController: (slot) =>
          this.startSavedControllerFromControlCenter(slot),
        recoverControllerSlot: (slot) =>
          this.recoverControllerSlotFromControlCenter(slot),
        setMode: (mode) => this._peripheral.setMode(mode),
        setHubModel: (model) => this._peripheral.setHubModel(model),
        installController: (slot, options) =>
          this.installControllerFromControlCenter(slot, options),
        stop: () => this.stopHubFromControlCenter(),
        generatePython: () => this.generatePythonForControlCenter(),
        uploadAndRun: (slot, source) =>
          this.uploadAndRunStandalone(slot, source),
        startSlot: (slot) => this.startStandaloneSlot(slot),
      };
    }

    getControlCenterState() {
      const connected = this._peripheral.isConnected();
      const diagnostics = this._peripheral.getCommunicationDiagnostics();
      const capabilities = this._peripheral.getSupportedCapabilities();
      const device = this._peripheral.active?._link?._device;
      return {
        available: true,
        extensionId: "spikeprime",
        hubRouterId: this._peripheral.instanceId,
        runtimeRegistered: Boolean(
          this.runtime &&
            this.runtime.peripheralExtensions &&
            this.runtime.peripheralExtensions.spikeprime === this._peripheral
        ),
        sourceURL: SPIKE_EXTENSION_SOURCE_URL,
        selectedConnectionMode: this._peripheral.mode,
        selectedHubModel: this._peripheral.selectedHubModel,
        detectedHubModel:
          diagnostics.detectedHubModel || diagnostics.effectiveHubModel || null,
        effectiveHubModel: diagnostics.effectiveHubModel || null,
        modelStatus: !connected
          ? "not-connected"
          : diagnostics.detectedHubModel || diagnostics.effectiveHubModel
            ? this._peripheral.selectedHubModel !== "auto" &&
              this._peripheral.selectedHubModel !==
                (diagnostics.detectedHubModel || diagnostics.effectiveHubModel)
              ? "selection-mismatch"
              : "confirmed"
            : "unidentified",
        availablePorts: diagnostics.availablePorts || [],
        supportedCapabilities: capabilities.supported,
        unsupportedCapabilities: capabilities.unsupported,
        supportedBlockOpcodes: this.getSupportedBlockOpcodes(),
        standaloneCapable: diagnostics.standaloneCapable === true,
        connected,
        protocol: diagnostics.protocol,
        connectionMode:
          diagnostics.connectionMode || this._peripheral.resolvedMode,
        deviceName: device?.name || this._peripheral.hubDescription || null,
        firmwareVersion: diagnostics.firmwareVersion || null,
        controllerSlot: this._readControllerSlot(),
        controllerMigrationSlot: this._readControllerSlotForDevice(
          this._controllerDeviceId()
        ),
        controllerSlotMigration: diagnostics.controllerSlotMigration || null,
        controllerStatus:
          diagnostics.controllerStatus ||
          (connected ? "not-applicable" : "disconnected"),
        controllerReady: Boolean(diagnostics.controllerReady),
        controllerVersion: diagnostics.controllerVersion || null,
        angles: diagnostics.angles || null,
        imuReceivedAt: diagnostics.lastImuReceivedAt || null,
        motorPorts: diagnostics.motorPorts || {},
        portDevices: diagnostics.portDevices || {},
        portSensors: diagnostics.portSensors || {},
        lastCommunicationError: diagnostics.lastCommunicationError || null,
        diagnostics,
      };
    }

    getPortMenu() {
      const model =
        this._peripheral.effectiveHubModel || this._peripheral.selectedHubModel;
      return model === "essential" ? ["A", "B"] : [...SpikePorts];
    }

    getMultiplePortMenu() {
      const ports = this.getPortMenu();
      const combinations = [];
      for (let size = 1; size <= ports.length; size += 1) {
        const choose = (start, selected) => {
          if (selected.length === size) {
            combinations.push(selected.join("+"));
            return;
          }
          for (
            let index = start;
            index <= ports.length - (size - selected.length);
            index += 1
          ) {
            choose(index + 1, [...selected, ports[index]]);
          }
        };
        choose(0, []);
      }
      return combinations;
    }

    getSupportedBlockOpcodes(modelOverride = null) {
      if (!this._cachedBlockOpcodes) {
        this._cachedBlockOpcodes = this.getInfo()
          .blocks.map((block) => block && block.opcode)
          .filter((opcode) => typeof opcode === "string");
      }
      const opcodes = this._cachedBlockOpcodes;
      const model = ["essential", "prime"].includes(modelOverride)
        ? modelOverride
        : this._peripheral.effectiveHubModel ||
          this._peripheral.selectedHubModel;
      if (model !== "essential") return opcodes;
      return opcodes.filter((opcode) =>
        HubRouter.ESSENTIAL_SUPPORTED_BLOCK_OPCODES.has(opcode)
      );
    }

    async connectHubFromControlCenter(mode = HubMode.WEB_BLE) {
      this._peripheral.setMode(mode);
      await this._peripheral.scan();
      if (!this._peripheral.isConnected()) {
        // Scratch Link discovery is intentionally separate from connection:
        // the user must choose one of the discovered peripherals.
        if (
          this._peripheral.mode === HubMode.SCRATCH_LINK_BLE ||
          this._peripheral.mode === HubMode.AUTO
        ) {
          return {
            ...this.getControlCenterState(),
            awaitingPeripheralSelection: true,
          };
        }
        throw new Error(
          "The selected connection route did not connect to a SPIKE hub"
        );
      }
      if (this._peripheral._activeProtocol === "spike3") {
        const hub = this._peripheral.active;
        await hub._waitForInfoResponse();
        if (this._peripheral.active !== hub || !hub.isConnected()) {
          throw hub._notConnectedError();
        }
        if (this._peripheral.effectiveHubModel === "prime") {
          await this.prepareInternalControllerForScratch("connection");
        }
      }
      return this.getControlCenterState();
    }

    verifyControllerFromControlCenter() {
      const hub = this._peripheral.active;
      if (!this._peripheral.isConnected() || !hub) {
        throw new Error(t("notConnected"));
      }
      if (hub.standaloneCapable !== true) {
        throw new Error(t("controllerUnsupported"));
      }
      return hub.ensureControllerReady(true);
    }

    prepareInternalControllerForScratch(source = "scratch-command") {
      const hub = this._peripheral.active;
      if (!hub || !this._peripheral.isConnected()) {
        return Promise.reject(new Error(t("notConnected")));
      }
      if (
        this._peripheral._activeProtocol !== "spike3" ||
        this._peripheral.effectiveHubModel !== "prime" ||
        hub.standaloneCapable !== true
      ) {
        return Promise.reject(new Error(t("controllerUnsupported")));
      }

      const link = hub._link;
      const sessionId = hub._connectionSession;
      const existing = this._internalControllerPreparation;
      if (existing) {
        if (
          existing.hub === hub &&
          existing.link === link &&
          existing.sessionId === sessionId &&
          !hub._controllerStopping
        ) {
          return existing.promise;
        }
        // A disconnected/replaced link cannot own the new session's work.
        // Detach its promise; its captured link/session checks will prevent
        // it from writing to this hub.
        this._internalControllerPreparation = null;
      }

      const deviceId = this._controllerDeviceId(link);
      const savedSlot = deviceId
        ? this._readControllerSlotForDevice(deviceId)
        : this._readControllerSlot();
      const operation = { hub, link, sessionId, promise: null };
      const assertCurrent = () => {
        if (
          this._peripheral.active !== hub ||
          hub._link !== link ||
          !hub.isConnected() ||
          hub._connectionSession !== sessionId
        ) {
          throw Object.assign(
            new Error("SPIKE hub changed during controller preparation"),
            { code: "ERR_CONTROLLER_PREPARATION_CONNECTION_CHANGED" }
          );
        }
      };
      const run = async () => {
        if (this._peripheral.active !== hub || !hub.isConnected()) {
          throw hub._notConnectedError();
        }
        if (hub._pendingProjectStop && hub._projectStopPromise) {
          await hub._projectStopPromise;
        }
        assertCurrent();
        if (hub._controllerStopPromise) await hub._controllerStopPromise;
        assertCurrent();

        const runningSlot =
          hub._runningControllerSession === sessionId
            ? hub._runningControllerSlot
            : null;
        if (
          hub._controllerReady &&
          runningSlot === 0 &&
          hub._controllerVersion === "brickwright-spike-controller/5"
        ) {
          this._writeControllerSlot(0, deviceId || undefined);
          hub._recordDiagnosticEvent("internal-controller-reused", {
            slot: 0,
            source,
            version: hub._controllerVersion,
          });
          return {
            slot: 0,
            alreadyRunning: true,
            protocol: "brickwright-spike-controller",
            version: Number(String(hub._controllerVersion || "").split("/").pop()),
          };
        }

        // A confirmed red stop leaves the controller state in `stopped` and
        // the generation gate closed. Reopen it only after the stop was
        // confirmed; a partial/unknown stop must never be treated as ready.
        if (hub._controllerStopping) {
          if (
            hub._diagnostics.controllerStatus !== "stopped" ||
            hub._diagnostics.lastStopAttempt?.outcome !== "success"
          ) {
            throw Object.assign(
              new Error("The previous SPIKE stop was not confirmed"),
              { code: "ERR_CONTROLLER_PREVIOUS_STOP_UNCONFIRMED" }
            );
          }
          hub._controllerCommandGeneration++;
          hub._controllerCommandQueue = Promise.resolve();
          hub._controllerStopping = false;
        }

        if (savedSlot === 0 && runningSlot !== null && runningSlot !== 0) {
          hub._recordDiagnosticEvent("internal-controller-slot-corrected", {
            previousSlot: runningSlot,
            slot: 0,
            source,
          });
        }
        if (
          savedSlot === 0 &&
          (runningSlot === null || runningSlot === 0) &&
          !hub._controllerReady
        ) {
          try {
            const result = await this.startSavedControllerFromControlCenter(0);
            assertCurrent();
            if (!hub._controllerReady) {
              throw Object.assign(new Error(t("controllerNotReady")), {
                code: "ERR_CONTROLLER_NOT_READY",
              });
            }
            if (hub._controllerVersion !== "brickwright-spike-controller/5") {
              throw Object.assign(
                new Error("The saved Brickwright controller must be updated"),
                { code: "ERR_CONTROLLER_UPDATE_REQUIRED" }
              );
            }
            if (
              hub._runningControllerSession !== sessionId ||
              !Number.isInteger(hub._runningControllerSlot)
            ) {
              // The saved slot identity and a successful controller hello
              // identify this as the internal program even if it was already
              // running before this BLE session observed its start event.
              hub._runningControllerSession = sessionId;
              hub._runningControllerSlot = 0;
            }
            return result;
          } catch (error) {
            assertCurrent();
            if (
              hub._controllerStopping ||
              error?.code === "ERR_CONTROLLER_COMMAND_CANCELLED_BY_STOP" ||
              error?.code === "ERR_CONTROLLER_INSTALL_CANCELLED_BY_STOP" ||
              error?.code === "ERR_CONTROLLER_PREVIOUS_STOP_UNCONFIRMED" ||
              error?.code === "ERR_SPIKE_STOP_NOT_CONFIRMED"
            ) {
              throw error;
            }
            hub._recordDiagnosticEvent("internal-controller-reinstall-needed", {
              slot: 0,
              source,
              reason: error?.code || error?.message || String(error),
            });
          }
        }

        assertCurrent();
        if (
          hub._controllerReady &&
          hub._controllerVersion !== "brickwright-spike-controller/5" &&
          savedSlot === 0 &&
          runningSlot === null
        ) {
          // A successful hello plus this device's saved internal-slot record
          // identifies the older controller so the normal installer can stop
          // and replace only slot 0.
          hub._runningControllerSession = sessionId;
          hub._runningControllerSlot = 0;
        }
        // Slot zero is Brickwright's fixed internal slot. Its replacement is
        // user-authorized. The installer stops an identified running program
        // first, clears only slot zero, then requires start notification and
        // hello before this promise resolves. Other slots are never cleared.
        const result = await this.installControllerFromControlCenter(0);
        assertCurrent();
        if (!hub._controllerReady || hub._runningControllerSlot !== 0) {
          throw Object.assign(new Error(t("controllerNotReady")), {
            code: "ERR_CONTROLLER_NOT_READY",
          });
        }
        return result;
      };

      operation.promise = Promise.resolve()
        .then(() => {
          hub._diagnostics.controllerCommandPreparation = {
            timestamp: Date.now(),
            sessionId,
            commandName: source,
            outcome: "preparing",
            reason: "fixed-internal-slot",
            controllerSlot: 0,
            hubIdentityAvailable: Boolean(deviceId),
          };
          return run();
        })
        .then((result) => {
          if (
            hub._diagnostics.controllerCommandPreparation?.sessionId ===
            sessionId
          ) {
            hub._diagnostics.controllerCommandPreparation.outcome = "ready";
            hub._diagnostics.controllerCommandPreparation.finishedAt =
              Date.now();
          }
          return result;
        })
        .catch((error) => {
          if (this._peripheral.active === hub) {
            if (
              hub._diagnostics.controllerCommandPreparation?.sessionId ===
              sessionId
            ) {
              hub._diagnostics.controllerCommandPreparation.outcome =
                "rejected";
              hub._diagnostics.controllerCommandPreparation.errorCode =
                error?.code || null;
            }
            hub._diagnostics.controllerStatus = hub.isConnected()
              ? error?.code === "ERR_CONTROLLER_PREVIOUS_STOP_UNCONFIRMED"
                ? "stop-unconfirmed"
                : "error"
              : "disconnected";
            hub._recordDiagnosticEvent(
              "internal-controller-preparation-failed",
              {
                slot: 0,
                source,
                code: error?.code || null,
                message: error?.message || String(error),
              }
            );
            hub._recordCommunicationError(error);
          }
          throw error;
        })
        .finally(() => {
          if (this._internalControllerPreparation === operation) {
            this._internalControllerPreparation = null;
          }
        });
      this._internalControllerPreparation = operation;
      return operation.promise;
    }

    startSavedControllerFromControlCenter(slot) {
      return this._startControllerFromControlCenter(slot, {
        recoverUnregisteredSlot: false,
      });
    }

    recoverControllerSlotFromControlCenter(slot) {
      return this._startControllerFromControlCenter(slot, {
        recoverUnregisteredSlot: true,
      });
    }

    _startControllerFromControlCenter(
      slot,
      { recoverUnregisteredSlot = false } = {}
    ) {
      if (!Number.isInteger(slot) || slot < 0 || slot > 19) {
        return Promise.reject(
          new Error("Controller slot must be from 0 to 19")
        );
      }
      const hub = this._peripheral.active;
      if (!this._peripheral.isConnected() || !hub) {
        return Promise.reject(new Error(t("notConnected")));
      }
      if (hub.standaloneCapable !== true) {
        return Promise.reject(new Error(t("controllerUnsupported")));
      }

      const link = hub._link;
      const deviceId = this._controllerDeviceId(link);
      if (!deviceId) {
        return Promise.reject(
          Object.assign(
            new Error("Cannot verify a controller slot without hub identity"),
            { code: "ERR_CONTROLLER_HUB_IDENTITY_REQUIRED" }
          )
        );
      }
      const savedSlot = this._readControllerSlotForDevice(deviceId);
      const recoveryPending = recoverUnregisteredSlot && savedSlot === null;
      if (savedSlot === null && !recoverUnregisteredSlot) {
        return Promise.reject(
          new Error("No Brickwright controller slot is saved for this hub")
        );
      }
      if (savedSlot !== null && slot !== savedSlot) {
        return Promise.reject(
          new Error(
            `Slot ${slot} is not the saved Brickwright controller slot for this hub`
          )
        );
      }

      const sessionId = hub._connectionSession;
      let commandGeneration = hub._controllerCommandGeneration;
      const installGeneration = hub._controllerInstallGeneration;
      const existing = this._savedControllerStartOperation;
      if (existing) {
        if (
          existing.hub === hub &&
          existing.link === link &&
          existing.sessionId === sessionId &&
          existing.slot === slot &&
          existing.recoverUnregisteredSlot === recoveryPending
        ) {
          return existing.promise;
        }
        return Promise.reject(
          Object.assign(
            new Error("A saved-controller start is already in progress"),
            { code: "ERR_CONTROLLER_START_ALREADY_IN_PROGRESS" }
          )
        );
      }

      const operation = {
        hub,
        link,
        sessionId,
        slot,
        recoverUnregisteredSlot: recoveryPending,
        promise: null,
      };
      const assertSession = () => {
        if (
          this._peripheral.active !== hub ||
          hub._link !== link ||
          !hub.isConnected() ||
          hub._connectionSession !== sessionId
        ) {
          throw Object.assign(
            new Error("SPIKE hub changed while starting the saved controller"),
            { code: "ERR_CONTROLLER_START_CONNECTION_CHANGED" }
          );
        }
        if (
          hub._controllerCommandGeneration !== commandGeneration ||
          hub._controllerInstallGeneration !== installGeneration
        ) {
          throw hub._controllerCommandCancelledError();
        }
        if (
          this._readControllerSlotForDevice(deviceId) !== savedSlot ||
          (savedSlot === null && !recoveryPending)
        ) {
          throw Object.assign(
            new Error("The Brickwright controller slot registration changed"),
            { code: "ERR_CONTROLLER_SAVED_SLOT_CHANGED" }
          );
        }
      };
      const assertCurrent = () => {
        assertSession();
        if (hub._controllerStopping) {
          throw hub._controllerCommandCancelledError();
        }
      };

      const run = async () => {
        assertSession();
        if (hub._controllerStopPromise) {
          await hub._controllerStopPromise;
        }
        // Reconnects while a stop is settling must not mutate a replacement
        // hub's command state. Validate the original link/session first.
        assertSession();
        if (hub._controllerStopping) {
          if (
            hub._diagnostics.controllerStatus !== "stopped" ||
            hub._diagnostics.lastStopAttempt?.outcome !== "success"
          ) {
            throw Object.assign(
              new Error("The previous SPIKE stop was not confirmed"),
              { code: "ERR_CONTROLLER_PREVIOUS_STOP_UNCONFIRMED" }
            );
          }
          // A confirmed stop intentionally invalidates the old command queue.
          // Reset that stopped state only for this explicit user action.
          hub._controllerCommandGeneration++;
          hub._controllerCommandQueue = Promise.resolve();
          hub._controllerStopping = false;
          commandGeneration = hub._controllerCommandGeneration;
        }
        assertCurrent();

        const sessionProgramSlot =
          hub._runningControllerSession === sessionId
            ? hub._runningControllerSlot
            : null;
        const pendingProgramSlot =
          hub._pendingProgramFlowStart?.sessionId === sessionId
            ? hub._pendingProgramFlowStart.slot
            : null;
        const knownProgramSlot = sessionProgramSlot ?? pendingProgramSlot;
        if (Number.isInteger(knownProgramSlot) && knownProgramSlot !== slot) {
          throw Object.assign(
            new Error(
              `A different program is already running in slot ${knownProgramSlot}`
            ),
            { code: "ERR_CONTROLLER_DIFFERENT_PROGRAM_RUNNING" }
          );
        }
        if (pendingProgramSlot !== null) {
          throw Object.assign(
            new Error("A SPIKE program start is already in progress"),
            { code: "ERR_CONTROLLER_START_ALREADY_IN_PROGRESS" }
          );
        }

        if (hub._controllerReady) {
          if (
            recoveryPending &&
            (hub._runningControllerSession !== sessionId ||
              hub._runningControllerSlot !== slot)
          ) {
            throw Object.assign(
              new Error(
                "The ready controller cannot be attributed to the selected slot in this connection"
              ),
              { code: "ERR_CONTROLLER_SLOT_ATTRIBUTION_REQUIRED" }
            );
          }
          const result = {
            slot,
            alreadyRunning: true,
            protocol: "brickwright-spike-controller",
            version: 1,
          };
          return this._completeControllerSlotRecovery({
            result,
            hub,
            slot,
            deviceId,
            sessionId,
            link,
            recoverUnregisteredSlot: recoveryPending,
            assertCurrent,
          });
        }

        const bootEvidence = hub._getCurrentControllerBootEvidence();
        if (bootEvidence) {
          if (
            recoveryPending &&
            (hub._runningControllerSession !== sessionId ||
              hub._runningControllerSlot !== slot)
          ) {
            throw Object.assign(
              new Error(
                "Current controller boot evidence is not attributed to the selected slot"
              ),
              { code: "ERR_CONTROLLER_SLOT_ATTRIBUTION_REQUIRED" }
            );
          }
          const verified = await hub.probeController(bootEvidence);
          assertCurrent();
          hub._recordDiagnosticEvent("saved-controller-already-running", {
            slot,
            verificationAt: Date.now(),
          });
          const result = { slot, alreadyRunning: true, ...verified };
          return this._completeControllerSlotRecovery({
            result,
            hub,
            slot,
            deviceId,
            sessionId,
            link,
            recoverUnregisteredSlot: recoveryPending,
            assertCurrent,
          });
        }

        const startedAt = Date.now();
        const startResult = await hub.startProgramInSlot(slot);
        assertCurrent();
        if (
          hub._runningControllerSession !== sessionId ||
          hub._runningControllerSlot !== slot
        ) {
          throw Object.assign(
            new Error(
              "The start notification could not be attributed to the selected controller slot"
            ),
            { code: "ERR_CONTROLLER_SLOT_ATTRIBUTION_REQUIRED" }
          );
        }
        const attempt = {
          slot,
          startedAt,
          programFlowStartedAt: startResult.startedAt,
          programFlowStoppedAt: null,
          outcome: "in-progress",
          callbackReadyWaiter: null,
        };
        const handshake = await hub._handshakeStartedController(
          attempt,
          assertCurrent
        );
        assertCurrent();
        if (
          hub._runningControllerSession !== sessionId ||
          hub._runningControllerSlot !== slot ||
          !hub._controllerReady
        ) {
          throw Object.assign(
            new Error(
              "The selected slot did not remain the verified Brickwright controller"
            ),
            { code: "ERR_CONTROLLER_SLOT_ATTRIBUTION_REQUIRED" }
          );
        }
        return this._completeControllerSlotRecovery({
          result: { ...startResult, ...handshake, slot },
          hub,
          slot,
          deviceId,
          sessionId,
          link,
          recoverUnregisteredSlot: recoveryPending,
          assertCurrent,
        });
      };

      operation.promise = Promise.resolve().then(run);
      this._savedControllerStartOperation = operation;
      operation.promise
        .finally(() => {
          if (this._savedControllerStartOperation === operation) {
            this._savedControllerStartOperation = null;
          }
        })
        .catch(() => {});
      return operation.promise;
    }

    _completeControllerSlotRecovery({
      result,
      hub,
      slot,
      deviceId,
      sessionId,
      link,
      recoverUnregisteredSlot,
      assertCurrent,
    }) {
      if (!recoverUnregisteredSlot) return result;
      assertCurrent();
      if (
        this._peripheral.active !== hub ||
        hub._link !== link ||
        hub._connectionSession !== sessionId ||
        hub._runningControllerSession !== sessionId ||
        hub._runningControllerSlot !== slot ||
        !hub._controllerReady
      ) {
        throw Object.assign(
          new Error("The controller session changed before slot registration"),
          { code: "ERR_CONTROLLER_SLOT_ATTRIBUTION_REQUIRED" }
        );
      }
      if (this._readControllerSlotForDevice(deviceId) !== null) {
        throw Object.assign(
          new Error(
            "A controller slot was registered while recovery was running"
          ),
          { code: "ERR_CONTROLLER_SAVED_SLOT_CHANGED" }
        );
      }
      if (!this._writeControllerSlot(slot, deviceId)) {
        throw Object.assign(
          new Error(
            "The verified controller slot could not be saved for this hub"
          ),
          { code: "ERR_CONTROLLER_SLOT_REGISTRATION_FAILED" }
        );
      }
      if (this._readControllerSlotForDevice(deviceId) !== slot) {
        throw Object.assign(
          new Error("The verified controller slot could not be read back"),
          { code: "ERR_CONTROLLER_SLOT_REGISTRATION_FAILED" }
        );
      }
      hub._recordDiagnosticEvent("controller-slot-recovered", {
        slot,
        verifiedAt: Date.now(),
      });
      return { ...result, registeredSlot: slot };
    }

    async connectPeripheralFromControlCenter(peripheralId) {
      if (peripheralId === null || typeof peripheralId === "undefined") {
        throw new Error("A discovered SPIKE hub must be selected first");
      }
      const runtime = this.runtime;
      this._peripheral.connect(peripheralId);
      const startedAt = Date.now();
      while (!this._peripheral.isConnected()) {
        if (Date.now() - startedAt >= 15000) {
          throw new Error(
            "Timed out while connecting to the selected SPIKE hub"
          );
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      if (this._peripheral._activeProtocol === "spike3") {
        const hub = this._peripheral.active;
        await hub._waitForInfoResponse();
        if (this._peripheral.active !== hub || !hub.isConnected()) {
          throw hub._notConnectedError();
        }
        if (this._peripheral.effectiveHubModel === "prime") {
          await this.prepareInternalControllerForScratch("connection");
        }
      }
      // Keep this parameter read so that accidental use of a different VM
      // instance is visible in diagnostics during development.
      if (
        runtime &&
        runtime.peripheralExtensions &&
        runtime.peripheralExtensions.spikeprime !== this._peripheral
      ) {
        throw new Error("SPIKE extension router is not registered on this VM");
      }
      return this.getControlCenterState();
    }

    async installControllerFromControlCenter(slot = 0, options = {}) {
      if (!Number.isInteger(slot) || slot < 0 || slot > 19) {
        throw new Error("Controller slot must be from 0 to 19");
      }
      if (
        !this._peripheral.isConnected() ||
        this._peripheral.active?.standaloneCapable !== true
      ) {
        throw new Error(t("controllerUnsupported"));
      }
      const requestedPrevious = options?.previousSlot;
      if (
        typeof requestedPrevious !== "undefined" &&
        (!Number.isInteger(requestedPrevious) ||
          requestedPrevious < 0 ||
          requestedPrevious > 19)
      ) {
        throw new Error("Previous controller slot must be from 0 to 19");
      }
      const previousSlot =
        requestedPrevious == null || requestedPrevious === slot
          ? null
          : requestedPrevious;
      const hub = this._peripheral.active;
      const link = hub._link;
      const deviceId = this._controllerDeviceId(link);
      const migration = {
        slot,
        previousSlot: previousSlot ?? requestedPrevious ?? null,
        status: previousSlot === null ? "not-requested" : "pending",
        previousSlotRemains: previousSlot !== null,
      };
      const sameConnection = () =>
        this._peripheral.active === hub &&
        hub._link === link &&
        hub.isConnected();
      const validateInstall = () => {
        if (!sameConnection()) {
          throw Object.assign(
            new Error("SPIKE hub changed before installation"),
            {
              code: "ERR_CONTROLLER_INSTALL_CONNECTION_CHANGED",
            }
          );
        }
        if (previousSlot !== null) {
          if (!deviceId) {
            throw Object.assign(
              new Error(
                "Cannot migrate a controller slot without a known hub identity"
              ),
              { code: "ERR_CONTROLLER_MIGRATION_IDENTITY_UNKNOWN" }
            );
          }
          if (this._readControllerSlotForDevice(deviceId) !== previousSlot) {
            throw Object.assign(
              new Error(
                "The confirmed previous controller slot is no longer remembered for this hub"
              ),
              { code: "ERR_CONTROLLER_MIGRATION_SLOT_CHANGED" }
            );
          }
        }
      };
      const record = () => {
        hub._recordControllerSlotMigration({
          ...migration,
          newControllerReady: Boolean(hub._controllerReady),
        });
      };
      const afterUpload = async (transaction) => {
        if (previousSlot === null) return;
        const valid = () =>
          sameConnection() &&
          hub._controllerInstallGeneration === transaction.installGeneration &&
          !hub._controllerStopping &&
          !hub._pendingProjectStop &&
          hub._diagnostics.controllerInstallAttempt?.slot === slot &&
          hub._diagnostics.controllerInstallAttempt?.outcome ===
            "in-progress" &&
          (previousSlot === null ||
            this._readControllerSlotForDevice(deviceId) === previousSlot);
        if (!valid()) {
          throw Object.assign(
            new Error("Stop or reconnect invalidated slot cleanup"),
            {
              code: "ERR_CONTROLLER_SLOT_CLEANUP_INVALIDATED",
            }
          );
        }
        if (this._readControllerSlotForDevice(deviceId) !== previousSlot) {
          migration.status = "skipped";
          migration.reason = "remembered-slot-changed";
          record();
          return;
        }
        let clearMayHaveBeenSent = false;
        const canSendClear = () => valid() && (clearMayHaveBeenSent = true);
        try {
          await hub.clearProgramSlot(previousSlot, {
            beforeSend: canSendClear,
          });
          if (!valid()) {
            migration.status = "unverified";
            migration.previousSlotRemains = null;
            migration.reason = "connection-changed-after-clear";
          } else {
            migration.registrySaved =
              this._removeControllerSlotForDevice(deviceId);
            migration.status = migration.registrySaved
              ? "deleted"
              : "deleted-registry-error";
            migration.previousSlotRemains = false;
          }
        } catch (error) {
          if (
            error?.code === "ERR_CONTROLLER_SLOT_CLEANUP_INVALIDATED" ||
            error?.code === "ERR_HUB_DISCONNECTED"
          ) {
            throw error;
          }
          hub._recordCommunicationError(error);
          migration.status = "failed";
          migration.previousSlotRemains =
            error?.code === "ERR_HUB_CLEAR_SLOT_REJECTED"
              ? true
              : clearMayHaveBeenSent
                ? null
                : true;
          migration.error = error?.message || String(error);
        }
        record();
      };
      const onReady = (result) => {
        const registrySaved = this._writeControllerSlot(
          slot,
          deviceId || undefined
        );
        if (!registrySaved) {
          const error = new Error(
            "Controller is ready, but its slot could not be saved"
          );
          hub._recordCommunicationError(error);
          migration.registrySaved = false;
          migration.error = error.message;
          migration.status = "ready-registry-error";
        } else {
          migration.registrySaved = true;
          if (previousSlot === null && requestedPrevious === slot) {
            migration.status = "same-slot";
          } else if (migration.status === "not-requested") {
            migration.status = "ready";
          }
        }
        migration.newControllerReady = true;
        record();
        return {
          ...result,
          cleanup: {
            ...migration,
          },
        };
      };

      if (previousSlot !== null) {
        validateInstall();
        record();
      }
      try {
        return await hub.installController(slot, {
          beforeInstall: validateInstall,
          afterUpload,
          onReady,
        });
      } catch (error) {
        if (
          migration.status === "deleted" ||
          migration.status === "deleted-registry-error"
        ) {
          migration.status = "startup-failed-after-old-slot-clear";
          migration.previousSlotRemains = false;
        } else if (previousSlot !== null) migration.status = "install-failed";
        migration.error = error?.message || String(error);
        migration.newControllerReady = false;
        record();
        throw error;
      }
    }

    stopHubFromControlCenter() {
      if (!this._peripheral.isConnected()) throw new Error(t("notConnected"));
      return this._peripheral.stopAll();
    }

    generatePythonForControlCenter() {
      this._transpiler.transpileProject();
      const code = this._transpiler.getCode();
      if (!code) throw new Error(t("noCodeGenerated"));
      return code;
    }

    async uploadAndRunStandalone(slot, source) {
      if (!Number.isInteger(slot) || slot < 0 || slot > 19) {
        throw new Error("Program slot must be from 0 to 19");
      }
      if (slot === this._readControllerSlot()) {
        throw new Error(
          "The selected slot is reserved for the Brickwright controller"
        );
      }
      const hub = this._peripheral.active;
      if (
        this._peripheral.protocol !== "spike3" ||
        hub.standaloneCapable !== true ||
        !hub.isConnected()
      ) {
        throw new Error(
          "Offline program transfer requires a connected SPIKE 3 hub"
        );
      }
      if (hub._controllerReady || hub._runningControllerSlot !== null) {
        await hub.stopAll();
      }
      const result = await hub.uploadProgramToSlot(source, slot);
      const runResult = await hub.startProgramInSlot(slot);
      return { ...result, ...runResult };
    }

    async startStandaloneSlot(slot) {
      if (!Number.isInteger(slot) || slot < 0 || slot > 19) {
        throw new Error("Program slot must be from 0 to 19");
      }
      if (slot === this._readControllerSlot()) {
        throw new Error(
          "The selected slot is reserved for the Brickwright controller"
        );
      }
      if (
        this._peripheral.protocol !== "spike3" ||
        this._peripheral.active?.standaloneCapable !== true ||
        !this._peripheral.isConnected()
      ) {
        throw new Error("Starting a program requires a connected SPIKE 3 hub");
      }
      const hub = this._peripheral.active;
      if (hub._controllerReady || hub._runningControllerSlot !== null) {
        await hub.stopAll();
      }
      return hub.startProgramInSlot(slot);
    }

    _readProgramSlots() {
      const slots = new Map(this._sessionProgramSlots);
      try {
        if (typeof localStorage !== "undefined") {
          const stored = JSON.parse(
            localStorage.getItem(this._programSlotStorageKey()) || "{}"
          );
          for (const [name, slot] of Object.entries(stored)) {
            if (Number.isInteger(slot) && slot >= 0 && slot <= 19)
              slots.set(name, slot);
          }
        }
      } catch (error) {
        this._peripheral.active?._recordCommunicationError?.(error);
      }
      return slots;
    }

    _writeProgramSlots(slots) {
      this._sessionProgramSlots = new Map(slots);
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.setItem(
            this._programSlotStorageKey(),
            JSON.stringify(Object.fromEntries(slots))
          );
        }
      } catch (error) {
        this._peripheral.active?._recordCommunicationError?.(error);
      }
    }

    _normalizeProgramName(value) {
      const name = Cast.toString(value)
        .trim()
        .replace(/[^a-zA-Z0-9._-]/g, "_");
      if (!name || name === "." || name === ".." || name.length > 40) {
        throw new Error(
          "Program name must be 1–40 letters, numbers, dots, underscores, or dashes."
        );
      }
      return name;
    }

    getInfo() {
      return {
        id: "spikeprime",
        name: t("extensionName"),
        blockIconURI: iconURI,
        showStatusButton: true,
        blocks: addLongLabelTooltips([
          // Connection Section
          //
          // These are what the four other SPIKE extensions each offered in
          // their own spelling. The hub connects through the status button
          // like any Scratch peripheral; these blocks exist so a project can
          // also connect, check, and choose a route from inside the script —
          // which is what `spikeprimeble`, `spikeprimeBridge` and
          // `legospikeprimeBLE` let it do, and what would otherwise be lost.
          {
            blockType: BlockType.LABEL,
            text: t("connectionLabel"),
          },
          {
            opcode: "connectHub",
            blockType: BlockType.COMMAND,
            text: t("connectHub"),
          },
          {
            opcode: "connectHubAt",
            blockType: BlockType.COMMAND,
            text: t("connectHubAt"),
            arguments: {
              URL: {
                type: ArgumentType.STRING,
                defaultValue: "localhost:8081",
              },
            },
          },
          {
            opcode: "disconnectHub",
            blockType: BlockType.COMMAND,
            text: t("disconnectHub"),
          },
          {
            opcode: "isConnected",
            blockType: BlockType.BOOLEAN,
            text: t("isConnected"),
          },
          {
            opcode: "getHubType",
            blockType: BlockType.REPORTER,
            text: t("getHubType"),
          },
          {
            opcode: "getFirmwareVersion",
            blockType: BlockType.REPORTER,
            text: t("getFirmwareVersion"),
          },
          {
            opcode: "getConnectionMode",
            blockType: BlockType.REPORTER,
            text: t("getConnectionMode"),
          },
          {
            opcode: "getCommunicationDiagnostics",
            blockType: BlockType.REPORTER,
            text: t("getCommunicationDiagnostics"),
          },
          {
            opcode: "getCommunicationDiagnosticsSummary",
            blockType: BlockType.REPORTER,
            text: t("getCommunicationDiagnosticsSummary"),
          },
          {
            opcode: "openCommunicationDiagnosticsLog",
            blockType: BlockType.COMMAND,
            text: t("openCommunicationDiagnosticsLog"),
          },
          ...(isStartupProbeDeveloperMode()
            ? [
                {
                  opcode: "runStartupProbe",
                  blockType: BlockType.COMMAND,
                  text: t("startupProbeBlock"),
                  arguments: {
                    PROBE: {
                      type: ArgumentType.STRING,
                      menu: "SPIKE_STARTUP_PROBE",
                      defaultValue: "00",
                    },
                    SLOT: {
                      type: ArgumentType.NUMBER,
                      defaultValue: 0,
                    },
                  },
                },
              ]
            : []),
          {
            opcode: "installHubController",
            blockType: BlockType.COMMAND,
            text: t("installHubController"),
            hideFromPalette: true,
            arguments: {
              SLOT: {
                type: ArgumentType.NUMBER,
                defaultValue: 19,
              },
            },
          },
          {
            opcode: "checkHubController",
            blockType: BlockType.COMMAND,
            text: t("checkHubController"),
            hideFromPalette: true,
          },
          {
            opcode: "setConnectionMode",
            blockType: BlockType.COMMAND,
            text: t("setConnectionMode"),
            arguments: {
              MODE: {
                type: ArgumentType.STRING,
                menu: "CONNECTION_MODE",
                defaultValue: "auto",
              },
            },
          },
          {
            opcode: "enableStreamingMode",
            blockType: BlockType.COMMAND,
            text: t("enableStreamingMode"),
          },
          {
            opcode: "disableStreamingMode",
            blockType: BlockType.COMMAND,
            text: t("disableStreamingMode"),
          },

          // Transpilation Section
          {
            blockType: BlockType.LABEL,
            text: t("transpilationLabel"),
          },
          {
            opcode: "transpileProject",
            blockType: BlockType.COMMAND,
            text: t("transpileProject"),
          },
          {
            opcode: "showCode",
            blockType: BlockType.COMMAND,
            text: t("showCode"),
          },
          {
            opcode: "downloadCode",
            blockType: BlockType.COMMAND,
            text: t("downloadCode"),
          },
          {
            opcode: "getTranspiledCode",
            blockType: BlockType.REPORTER,
            text: t("getTranspiledCode"),
          },

          {
            blockType: BlockType.LABEL,
            text: t("fileManagementLabel"),
          },
          {
            opcode: "uploadScriptToHub",
            blockType: BlockType.COMMAND,
            text: t("uploadScriptToHub"),
            arguments: {
              NAME: {
                type: ArgumentType.STRING,
                defaultValue: t("scriptName"),
              },
              SLOT: {
                type: ArgumentType.NUMBER,
                defaultValue: 1,
              },
            },
          },
          {
            opcode: "runScriptOnHub",
            blockType: BlockType.COMMAND,
            text: t("runScriptOnHub"),
            arguments: {
              NAME: {
                type: ArgumentType.STRING,
                defaultValue: t("scriptName"),
              },
            },
          },
          {
            opcode: "renameScriptOnHub",
            blockType: BlockType.COMMAND,
            text: t("renameScriptOnHub"),
            arguments: {
              OLD: {
                type: ArgumentType.STRING,
                defaultValue: t("oldScriptName"),
              },
              NEW: {
                type: ArgumentType.STRING,
                defaultValue: t("newScriptName"),
              },
            },
          },
          {
            opcode: "deleteScriptOnHub",
            blockType: BlockType.COMMAND,
            text: t("deleteScriptOnHub"),
            arguments: {
              NAME: {
                type: ArgumentType.STRING,
                defaultValue: t("scriptName"),
              },
            },
          },
          {
            opcode: "listScriptsOnHub",
            blockType: BlockType.REPORTER,
            text: t("listScriptsOnHub"),
          },
          {
            opcode: "stopRunningScript",
            blockType: BlockType.COMMAND,
            text: t("stopRunningScript"),
          },

          "---",

          // Movement
          {
            opcode: "setMovementMotors",
            text: t("setMovementMotors"),
            blockType: BlockType.COMMAND,
            arguments: {
              PORT_A: {
                type: ArgumentType.STRING,
                menu: "PORT",
                defaultValue: "A",
              },
              PORT_B: {
                type: ArgumentType.STRING,
                menu: "PORT",
                defaultValue: "B",
              },
              WHEEL_CIRCUMFERENCE_CM: {
                type: ArgumentType.NUMBER,
                defaultValue: 17.6,
              },
            },
          },
          {
            opcode: "moveForward",
            text: t("moveForward"),
            blockType: BlockType.COMMAND,
            arguments: {
              DIRECTION: {
                type: ArgumentType.STRING,
                menu: "MOVE_DIRECTION",
                defaultValue: "forward",
              },
              VALUE: { type: ArgumentType.NUMBER, defaultValue: 10 },
              UNIT: {
                type: ArgumentType.STRING,
                menu: "MOVE_UNIT",
                defaultValue: "cm",
              },
            },
          },
          {
            opcode: "steer",
            text: t("steer"),
            blockType: BlockType.COMMAND,
            arguments: {
              STEERING: { type: ArgumentType.NUMBER, defaultValue: 50 },
            },
          },
          {
            // `legospikeprimeBLE` steered and set the pair speed together.
            // `steer` leaves the speed at whatever setMovementSpeed last set,
            // so both behaviours stay reachable.
            opcode: "motorPairMove",
            text: t("motorPairMove"),
            blockType: BlockType.COMMAND,
            arguments: {
              STEERING: { type: ArgumentType.NUMBER, defaultValue: 0 },
              SPEED: { type: ArgumentType.NUMBER, defaultValue: 50 },
            },
          },
          {
            opcode: "startTank",
            text: t("startTank"),
            blockType: BlockType.COMMAND,
            arguments: {
              LEFT_SPEED: { type: ArgumentType.NUMBER, defaultValue: 50 },
              RIGHT_SPEED: { type: ArgumentType.NUMBER, defaultValue: 50 },
            },
          },
          {
            opcode: "setMovementSpeed",
            text: t("setMovementSpeed"),
            blockType: BlockType.COMMAND,
            arguments: {
              SPEED: { type: ArgumentType.NUMBER, defaultValue: 50 },
            },
          },
          {
            opcode: "stopMovement",
            text: t("stopMovement"),
            blockType: BlockType.COMMAND,
          },
          {
            opcode: "setMovementStopAction",
            text: t("setMovementStopAction"),
            blockType: BlockType.COMMAND,
            arguments: {
              ACTION: {type: ArgumentType.STRING, menu: "STOP_ACTION", defaultValue: "brake"},
            },
          },
          {
            opcode: "setMovementAcceleration",
            text: t("setMovementAcceleration"),
            blockType: BlockType.COMMAND,
            arguments: {
              ACCELERATION: {type: ArgumentType.STRING, menu: "ACCELERATION", defaultValue: "medium"},
            },
          },
          "---",
          // Motors
          {
            opcode: "motorRunFor",
            text: t("motorRunFor"),
            blockType: BlockType.COMMAND,
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "MULTIPLE_PORT",
                defaultValue: "A",
              },
              DIRECTION: {
                type: ArgumentType.NUMBER,
                menu: "DIRECTION",
                defaultValue: 1,
              },
              VALUE: { type: ArgumentType.NUMBER, defaultValue: 1 },
              UNIT: {
                type: ArgumentType.STRING,
                menu: "MOTOR_UNIT",
                defaultValue: "rotations",
              },
            },
          },
          {
            opcode: "motorRunToPosition",
            text: t("motorRunToPosition"),
            blockType: BlockType.COMMAND,
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "PORT",
                defaultValue: "C",
              },
              POSITION: { type: ArgumentType.ANGLE, defaultValue: 0 },
              PATH: {
                type: ArgumentType.STRING,
                menu: "MOTOR_PATH",
                defaultValue: "shortest",
              },
            },
          },
          {
            opcode: "motorRunToRelativePosition",
            text: t("motorRunToRelativePosition"),
            blockType: BlockType.COMMAND,
            arguments: {
              PORT: {type: ArgumentType.STRING, menu: "PORT", defaultValue: "A"},
              SPEED: {type: ArgumentType.NUMBER, defaultValue: 100},
              POSITION: {type: ArgumentType.NUMBER, defaultValue: 0},
            },
          },
          {
            opcode: "motorStart",
            text: t("motorStart"),
            blockType: BlockType.COMMAND,
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "MULTIPLE_PORT",
                defaultValue: "A",
              },
              DIRECTION: {
                type: ArgumentType.NUMBER,
                menu: "DIRECTION",
                defaultValue: 1,
              },
            },
          },
          {
            opcode: "motorStop",
            text: t("motorStop"),
            blockType: BlockType.COMMAND,
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "MULTIPLE_PORT",
                defaultValue: "A",
              },
            },
          },
          {
            // `spikeprimeble` combined "set the speed" and "start turning" in
            // one block. Kept as its own block rather than folded into
            // motorStart, whose DIRECTION argument means something else.
            opcode: "startMotor",
            text: t("startMotor"),
            blockType: BlockType.COMMAND,
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "MULTIPLE_PORT",
                defaultValue: "A",
              },
              SPEED: { type: ArgumentType.NUMBER, defaultValue: 75 },
            },
          },
          {
            // motorStop with an explicit stop action, as `spikeprimeble` had
            // it. motorStop keeps using the port's configured stop action.
            opcode: "stopMotor",
            text: t("stopMotor"),
            blockType: BlockType.COMMAND,
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "MULTIPLE_PORT",
                defaultValue: "A",
              },
              ACTION: {
                type: ArgumentType.STRING,
                menu: "STOP_ACTION",
                defaultValue: "brake",
              },
            },
          },
          {
            opcode: "motorSetSpeed",
            text: t("motorSetSpeed"),
            blockType: BlockType.COMMAND,
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "MULTIPLE_PORT",
                defaultValue: "A",
              },
              SPEED: { type: ArgumentType.NUMBER, defaultValue: 75 },
            },
          },
          {
            // The SPIKE app's "More Motors" block "start motor at % power":
            // an unregulated duty cycle, not a speed. The hub does not hold a
            // speed under load (the motor slows, and stalls at a hard stop).
            // SPIKE 3 Python: motor.set_duty_cycle(port, -10000..10000);
            // 2.x hub module: hub.port.X.motor.pwm(-100..100).
            opcode: "motorStartPower",
            text: t("motorStartPower"),
            blockType: BlockType.COMMAND,
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "MULTIPLE_PORT",
                defaultValue: "A",
              },
              POWER: { type: ArgumentType.NUMBER, defaultValue: 100 },
            },
          },
          {
            opcode: "motorSetStopAction",
            text: t("motorSetStopAction"),
            blockType: BlockType.COMMAND,
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "PORT",
                defaultValue: "A",
              },
              ACTION: {
                type: ArgumentType.STRING,
                menu: "STOP_ACTION",
                defaultValue: "brake",
              },
            },
          },
          {
            opcode: "setMotorAcceleration",
            text: t("setMotorAcceleration"),
            blockType: BlockType.COMMAND,
            arguments: {
              PORT: {type: ArgumentType.STRING, menu: "PORT", defaultValue: "A"},
              ACCELERATION: {type: ArgumentType.STRING, menu: "ACCELERATION", defaultValue: "medium"},
            },
          },
          {
            opcode: "getMotorPower",
            text: t("getMotorPower"),
            blockType: BlockType.REPORTER,
            arguments: {
              PORT: {type: ArgumentType.STRING, menu: "PORT", defaultValue: "A"},
            },
          },
          {
            opcode: "getPosition",
            text: t("getPosition"),
            blockType: BlockType.REPORTER,
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "PORT",
                defaultValue: "A",
              },
            },
          },
          {
            opcode: "getRelativePosition",
            text: t("getRelativePosition"),
            blockType: BlockType.REPORTER,
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "PORT",
                defaultValue: "A",
              },
            },
          },
          {
            opcode: "getAbsolutePosition",
            text: t("getAbsolutePosition"),
            blockType: BlockType.REPORTER,
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "PORT",
                defaultValue: "A",
              },
            },
          },
          {
            opcode: "getSpeed",
            text: t("getSpeed"),
            blockType: BlockType.REPORTER,
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "PORT",
                defaultValue: "A",
              },
            },
          },
          {
            opcode: "resetMotorPosition",
            text: t("resetMotorPosition"),
            blockType: BlockType.COMMAND,
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "PORT",
                defaultValue: "A",
              },
              POSITION: { type: ArgumentType.NUMBER, defaultValue: 0 },
            },
          },
          "---",
          // Display
          {
            opcode: "displayText",
            text: t("displayText"),
            blockType: BlockType.COMMAND,
            arguments: {
              TEXT: { type: ArgumentType.STRING, defaultValue: "Hello" },
            },
          },
          {
            opcode: "displayImage",
            text: t("displayImage"),
            blockType: BlockType.COMMAND,
            arguments: {
              MATRIX: {
                type: ArgumentType.MATRIX,
                defaultValue: "1101111011000001000101110",
              },
            },
          },
          {
            opcode: "displayPattern",
            text: t("displayPattern"),
            blockType: BlockType.COMMAND,
            arguments: {
              PATTERN: {
                type: ArgumentType.STRING,
                menu: "DISPLAY_PATTERN",
                defaultValue: "heart",
              },
            },
          },
          {
            opcode: "displayClear",
            text: t("displayClear"),
            blockType: BlockType.COMMAND,
          },
          {
            // The 3.x firmware carries a table of built-in images addressed by
            // number; `displayImage` instead takes a 25-pixel bitmap. Neither
            // replaces the other, so both are offered.
            opcode: "displayShowImage",
            text: t("displayShowImage"),
            blockType: BlockType.COMMAND,
            arguments: {
              IMAGE: { type: ArgumentType.NUMBER, defaultValue: 1 },
            },
          },
          {
            opcode: "setPixel",
            text: t("setPixel"),
            blockType: BlockType.COMMAND,
            arguments: {
              X: { type: ArgumentType.NUMBER, defaultValue: 3 },
              Y: { type: ArgumentType.NUMBER, defaultValue: 3 },
              BRIGHTNESS: { type: ArgumentType.NUMBER, defaultValue: 100 },
            },
          },
          {
            opcode: "rotateDisplay",
            text: t("rotateDisplay"),
            blockType: BlockType.COMMAND,
            arguments: {
              ANGLE: {
                type: ArgumentType.STRING,
                menu: "ROTATION_ANGLE",
                defaultValue: "90",
              },
            },
          },
          {
            opcode: "setCenterButtonColor",
            text: t("setCenterButtonColor"),
            blockType: BlockType.COMMAND,
            arguments: {
              COLOR: {
                type: ArgumentType.STRING,
                menu: "CENTER_LED_COLOR",
                defaultValue: "GREEN",
              },
            },
          },
          "---",
          // IMU & Gyro
          {
            opcode: "getAngle",
            text: t("getAngle"),
            blockType: BlockType.REPORTER,
            arguments: {
              AXIS: {
                type: ArgumentType.STRING,
                menu: "AXIS",
                defaultValue: "pitch",
              },
            },
          },
          {
            opcode: "getGyroRate",
            text: t("getGyroRate"),
            blockType: BlockType.REPORTER,
            arguments: {
              AXIS: {
                type: ArgumentType.STRING,
                menu: "AXIS",
                defaultValue: "yaw",
              },
            },
          },
          {
            opcode: "getFilteredGyroRate",
            text: t("getFilteredGyroRate"),
            blockType: BlockType.REPORTER,
            arguments: {
              AXIS: {
                type: ArgumentType.STRING,
                menu: "AXIS",
                defaultValue: "yaw",
              },
            },
          },
          {
            opcode: "getAcceleration",
            text: t("getAcceleration"),
            blockType: BlockType.REPORTER,
            arguments: {
              AXIS: {
                type: ArgumentType.STRING,
                menu: "AXIS_XYZ",
                defaultValue: "x",
              },
            },
          },
          {
            opcode: "getFilteredAcceleration",
            text: t("getFilteredAcceleration"),
            blockType: BlockType.REPORTER,
            arguments: {
              AXIS: {
                type: ArgumentType.STRING,
                menu: "AXIS_XYZ",
                defaultValue: "x",
              },
            },
          },
          {
            opcode: "resetYaw",
            text: t("resetYaw"),
            blockType: BlockType.COMMAND,
          },
          {
            opcode: "presetYaw",
            text: t("presetYaw"),
            blockType: BlockType.COMMAND,
            arguments: {
              ANGLE: { type: ArgumentType.NUMBER, defaultValue: 0 },
            },
          },
          "---",
          // 3x3 LED Matrix
          {
            opcode: "setMatrix3x3ColorGrid",
            text: t("setMatrix3x3ColorGrid"),
            blockType: BlockType.COMMAND,
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "PORT",
                defaultValue: "A",
              },
              P1: {
                type: ArgumentType.STRING,
                menu: "MATRIX_COLOR_EMOJI",
                defaultValue: "🔴",
              },
              P2: {
                type: ArgumentType.STRING,
                menu: "MATRIX_COLOR_EMOJI",
                defaultValue: "⚫",
              },
              P3: {
                type: ArgumentType.STRING,
                menu: "MATRIX_COLOR_EMOJI",
                defaultValue: "🔴",
              },
              P4: {
                type: ArgumentType.STRING,
                menu: "MATRIX_COLOR_EMOJI",
                defaultValue: "🔴",
              },
              P5: {
                type: ArgumentType.STRING,
                menu: "MATRIX_COLOR_EMOJI",
                defaultValue: "🔴",
              },
              P6: {
                type: ArgumentType.STRING,
                menu: "MATRIX_COLOR_EMOJI",
                defaultValue: "🔴",
              },
              P7: {
                type: ArgumentType.STRING,
                menu: "MATRIX_COLOR_EMOJI",
                defaultValue: "⚫",
              },
              P8: {
                type: ArgumentType.STRING,
                menu: "MATRIX_COLOR_EMOJI",
                defaultValue: "🔴",
              },
              P9: {
                type: ArgumentType.STRING,
                menu: "MATRIX_COLOR_EMOJI",
                defaultValue: "⚫",
              },
            },
          },
          {
            opcode: "setMatrix3x3Custom",
            text: t("setMatrix3x3Custom"),
            blockType: BlockType.COMMAND,
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "PORT",
                defaultValue: "A",
              },
              PATTERN: {
                type: ArgumentType.STRING,
                defaultValue: "r8 g6 b4\\ny7 w9 o5\\nm3 v2 .1",
              },
            },
          },
          {
            opcode: "setMatrix3x3SolidColor",
            text: t("setMatrix3x3SolidColor"),
            blockType: BlockType.COMMAND,
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "PORT",
                defaultValue: "A",
              },
              COLOR: {
                type: ArgumentType.STRING,
                menu: "MATRIX_COLOR_EMOJI",
                defaultValue: "🔴",
              },
              BRIGHTNESS: {
                type: ArgumentType.STRING,
                menu: "BRIGHTNESS_1_TO_10",
                defaultValue: "5",
              },
            },
          },
          {
            opcode: "clearMatrix3x3",
            text: t("clearMatrix3x3"),
            blockType: BlockType.COMMAND,
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "PORT",
                defaultValue: "A",
              },
            },
          },
          {
            // The 3x3 colour matrix accessory, one pixel at a time. This is a
            // different device from the hub's own 5x5 display, which is what
            // setPixel addresses — the two were easy to confuse across the old
            // extensions and are deliberately kept apart here.
            opcode: "setLightMatrixPixel",
            text: t("setLightMatrixPixel"),
            blockType: BlockType.COMMAND,
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "PORT",
                defaultValue: "C",
              },
              X: { type: ArgumentType.NUMBER, defaultValue: 1 },
              Y: { type: ArgumentType.NUMBER, defaultValue: 1 },
              BRIGHTNESS: { type: ArgumentType.NUMBER, defaultValue: 100 },
            },
          },
          "---",
          // Gestures
          {
            opcode: "whenGesture",
            blockType: BlockType.HAT,
            text: t("whenGesture"),
            arguments: {
              GESTURE: {
                type: ArgumentType.STRING,
                menu: "GESTURE",
                defaultValue: "tapped",
              },
            },
          },
          {
            opcode: "isGesture",
            blockType: BlockType.BOOLEAN,
            text: t("isGesture"),
            arguments: {
              GESTURE: {
                type: ArgumentType.STRING,
                menu: "GESTURE",
                defaultValue: "tapped",
              },
            },
          },
          {
            opcode: "getOrientation",
            text: t("getOrientation"),
            blockType: BlockType.REPORTER,
          },
          {
            opcode: "isOrientation",
            text: t("isOrientation"),
            blockType: BlockType.BOOLEAN,
            arguments: {
              FACE: {type: ArgumentType.STRING, menu: "HUB_FACE", defaultValue: "top"},
            },
          },
          {
            opcode: "isHubOrientation",
            text: t("isHubOrientation"),
            blockType: BlockType.BOOLEAN,
            arguments: {
              FACE: {type: ArgumentType.STRING, menu: "HUB_FACE", defaultValue: "top"},
            },
          },
          {
            opcode: "getGesture",
            text: t("getGesture"),
            blockType: BlockType.REPORTER,
          },
          {
            opcode: "setYawFace",
            text: t("setYawFace"),
            blockType: BlockType.COMMAND,
            arguments: {
              FACE: {type: ArgumentType.STRING, menu: "YAW_FACE", defaultValue: "front"},
            },
          },
          {
            // Which face is up, as a name. Distinct from getOrientation, which
            // reports the hub's orientation state, and from getAngle, which
            // reports a number.
            opcode: "getFaceUp",
            text: t("getFaceUp"),
            blockType: BlockType.REPORTER,
          },
          "---",
          // Sound
          {
            opcode: "playHubSound",
            text: t("playHubSound"),
            blockType: BlockType.COMMAND,
            arguments: {
              SOUND: {
                type: ArgumentType.STRING,
                menu: "HUB_SOUND",
                defaultValue: "startup",
              },
            },
          },
          {
            opcode: "playBeep",
            text: t("playBeep"),
            blockType: BlockType.COMMAND,
            arguments: {
              FREQUENCY: { type: ArgumentType.NUMBER, defaultValue: 440 },
              DURATION: { type: ArgumentType.NUMBER, defaultValue: 500 },
            },
          },
          {
            opcode: "playNote",
            text: t("playNote"),
            blockType: BlockType.COMMAND,
            arguments: {
              NOTE: { type: ArgumentType.NOTE, defaultValue: 60 },
              SECS: { type: ArgumentType.NUMBER, defaultValue: 0.5 },
            },
          },
          {
            opcode: "playWaveBeep",
            text: t("playWaveBeep"),
            blockType: BlockType.COMMAND,
            arguments: {
              WAVEFORM: {
                type: ArgumentType.STRING,
                menu: "WAVEFORM",
                defaultValue: "sin",
              },
              FREQUENCY: { type: ArgumentType.NUMBER, defaultValue: 440 },
              DURATION: { type: ArgumentType.NUMBER, defaultValue: 500 },
            },
          },
          {
            opcode: "setVolume",
            text: t("setVolume"),
            blockType: BlockType.COMMAND,
            arguments: {
              VOLUME: { type: ArgumentType.NUMBER, defaultValue: 100 },
            },
          },
          {
            opcode: "stopSound",
            text: t("stopSound"),
            blockType: BlockType.COMMAND,
          },
          "---",
          // Status & Power
          {
            opcode: "getBatteryLevel",
            text: t("getBatteryLevel"),
            blockType: BlockType.REPORTER,
          },
          {
            opcode: "getBatteryTemperature",
            text: t("getBatteryTemperature"),
            blockType: BlockType.REPORTER,
          },
          {
            opcode: "getHubTemperature",
            text: t("getHubTemperature"),
            blockType: BlockType.REPORTER,
          },
          {
            opcode: "getHubCurrent",
            text: t("getHubCurrent"),
            blockType: BlockType.REPORTER,
          },
          {
            opcode: "getHubVoltage",
            text: t("getHubVoltage"),
            blockType: BlockType.REPORTER,
          },
          "---",
          // Timer
          {
            opcode: "getTimer",
            text: t("getTimer"),
            blockType: BlockType.REPORTER,
          },
          {
            opcode: "resetTimer",
            text: t("resetTimer"),
            blockType: BlockType.COMMAND,
          },
          "---",
          // Sensors
          {
            opcode: "getDistance",
            text: t("getDistance"),
            blockType: BlockType.REPORTER,
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "PORT",
                defaultValue: "A",
              },
            },
          },
          {
            // getDistance reports centimetres, because that is what it meant
            // on the 2.x hub it came from and projects depend on it. The BLE
            // extensions reported millimetres; those readers migrate to this
            // block with UNIT already set, so neither kind of project changes
            // what it reads. See spike-legacy-migration.js.
            opcode: "getDistanceIn",
            text: t("getDistanceIn"),
            blockType: BlockType.REPORTER,
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "PORT",
                defaultValue: "A",
              },
              UNIT: {
                type: ArgumentType.STRING,
                menu: "DISTANCE_UNIT",
                defaultValue: "cm",
              },
            },
          },
          {
            opcode: "isDistanceCompared",
            text: t("isDistanceCompared"),
            blockType: BlockType.BOOLEAN,
            arguments: {
              PORT: {type: ArgumentType.STRING, menu: "PORT", defaultValue: "A"},
              DISTANCE: {type: ArgumentType.NUMBER, defaultValue: 15},
              UNIT: {type: ArgumentType.STRING, menu: "DISTANCE_UNIT", defaultValue: "%"},
              RELATION: {type: ArgumentType.STRING, menu: "DISTANCE_RELATION", defaultValue: "near"},
            },
          },
          {
            opcode: "setDistanceLights",
            text: t("setDistanceLights"),
            blockType: BlockType.COMMAND,
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "PORT",
                defaultValue: "A",
              },
              TL: { type: ArgumentType.NUMBER, defaultValue: 9 },
              TR: { type: ArgumentType.NUMBER, defaultValue: 9 },
              BL: { type: ArgumentType.NUMBER, defaultValue: 9 },
              BR: { type: ArgumentType.NUMBER, defaultValue: 9 },
            },
          },
          {
            opcode: "getColor",
            text: t("getColor"),
            blockType: BlockType.REPORTER,
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "PORT",
                defaultValue: "A",
              },
            },
          },
          {
            opcode: "getReflection",
            text: t("getReflection"),
            blockType: BlockType.REPORTER,
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "PORT",
                defaultValue: "A",
              },
            },
          },
          {
            opcode: "isReflectionCompared",
            text: t("isReflectionCompared"),
            blockType: BlockType.BOOLEAN,
            arguments: {
              PORT: {type: ArgumentType.STRING, menu: "PORT", defaultValue: "A"},
              OPERATOR: {type: ArgumentType.STRING, menu: "COMPARISON", defaultValue: "<"},
              THRESHOLD: {type: ArgumentType.NUMBER, defaultValue: 50},
            },
          },
          {
            opcode: "getAmbientLight",
            text: t("getAmbientLight"),
            blockType: BlockType.REPORTER,
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "PORT",
                defaultValue: "A",
              },
            },
          },
          {
            // One raw channel of the colour sensor, 0-1023, as the hub sends
            // it: both firmware generations carry red, green and blue in the
            // colour record (SPIKE 3 Python's color_sensor.rgbi() items 0-2).
            opcode: "getColorRGB",
            text: t("getColorRGB"),
            blockType: BlockType.REPORTER,
            hideFromPalette: true,
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "PORT",
                defaultValue: "A",
              },
              CHANNEL: {
                type: ArgumentType.STRING,
                menu: "RGB_CHANNEL",
                defaultValue: "red",
              },
            },
          },
          {
            opcode: "getRawColor255",
            text: t("getRawColor255"),
            blockType: BlockType.REPORTER,
            arguments: {
              PORT: {type: ArgumentType.STRING, menu: "PORT", defaultValue: "A"},
              CHANNEL: {type: ArgumentType.STRING, menu: "RGB_CHANNEL", defaultValue: "red"},
            },
          },
          {
            opcode: "getForce",
            text: t("getForce"),
            blockType: BlockType.REPORTER,
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "PORT",
                defaultValue: "A",
              },
              UNIT: {type: ArgumentType.STRING, menu: "FORCE_UNIT", defaultValue: "%"},
            },
          },
          {
            opcode: "isForceSensorPressed",
            text: t("isForceSensorPressed"),
            blockType: BlockType.BOOLEAN,
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "PORT",
                defaultValue: "A",
              },
              STATE: {type: ArgumentType.STRING, menu: "FORCE_STATE", defaultValue: "pressed"},
            },
          },
          {
            opcode: "whenColor",
            blockType: BlockType.HAT,
            text: t("whenColor"),
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "PORT",
                defaultValue: "A",
              },
              COLOR: {
                type: ArgumentType.STRING,
                menu: "COLOR",
                defaultValue: "red",
              },
            },
          },
          {
            opcode: "isColor",
            blockType: BlockType.BOOLEAN,
            text: t("isColor"),
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "PORT",
                defaultValue: "A",
              },
              COLOR: {
                type: ArgumentType.STRING,
                menu: "COLOR",
                defaultValue: "red",
              },
            },
          },
          {
            opcode: "whenForceSensor",
            blockType: BlockType.HAT,
            text: t("whenForceSensor"),
            arguments: {
              PORT: {
                type: ArgumentType.STRING,
                menu: "PORT",
                defaultValue: "A",
              },
              STATE: {
                type: ArgumentType.STRING,
                menu: "FORCE_STATE",
                defaultValue: "pressed",
              },
            },
          },
          "---",
          // Buttons
          {
            opcode: "isButtonPressed",
            text: t("isButtonPressed"),
            blockType: BlockType.BOOLEAN,
            arguments: {
              BUTTON: {
                type: ArgumentType.STRING,
                menu: "BUTTON",
                defaultValue: "center",
              },
              STATE: {type: ArgumentType.STRING, menu: "BUTTON_STATE", defaultValue: "pressed"},
            },
          },
          {
            opcode: "whenButtonPressed",
            blockType: BlockType.HAT,
            text: t("whenButtonPressed"),
            arguments: {
              BUTTON: {
                type: ArgumentType.STRING,
                menu: "BUTTON",
                defaultValue: "center",
              },
            },
          },
          "---",
          // File System
          {
            opcode: "writeLogFile",
            text: t("writeLogFile"),
            blockType: BlockType.COMMAND,
            arguments: {
              TEXT: { type: ArgumentType.STRING, defaultValue: "data" },
              FILENAME: { type: ArgumentType.STRING, defaultValue: "log.txt" },
            },
          },
          {
            opcode: "readLogFile",
            text: t("readLogFile"),
            blockType: BlockType.REPORTER,
            arguments: {
              FILENAME: { type: ArgumentType.STRING, defaultValue: "log.txt" },
            },
          },
          {
            opcode: "deleteLogFile",
            text: t("deleteLogFile"),
            blockType: BlockType.COMMAND,
            arguments: {
              FILENAME: { type: ArgumentType.STRING, defaultValue: "log.txt" },
            },
          },
          {
            opcode: "listFiles",
            text: t("listFiles"),
            blockType: BlockType.REPORTER,
          },
          "---",
          // Python REPL
          {
            opcode: "runReplCommand",
            text: t("runReplCommand"),
            blockType: BlockType.COMMAND,
            arguments: {
              CODE: {
                type: ArgumentType.STRING,
                defaultValue: 'print("Hello REPL!")',
              },
            },
          },
          {
            opcode: "getReplOutput",
            text: t("getReplOutput"),
            blockType: BlockType.REPORTER,
          },
          {
            opcode: "clearReplOutput",
            text: t("clearReplOutput"),
            blockType: BlockType.COMMAND,
          },
          {
            opcode: "getReplHistory",
            text: t("getReplHistory"),
            blockType: BlockType.REPORTER,
            arguments: {
              INDEX: { type: ArgumentType.NUMBER, defaultValue: -1 },
            },
          },
          "---",
          // Advanced Python
          {
            opcode: "runPythonCommand",
            text: t("runPythonCommand"),
            blockType: BlockType.COMMAND,
            arguments: {
              CODE: {
                type: ArgumentType.STRING,
                defaultValue: 'print("Hello World")',
              },
            },
          },
          {
            opcode: "runHubCommand",
            text: t("runHubCommand"),
            blockType: BlockType.COMMAND,
            arguments: {
              CODE: { type: ArgumentType.STRING, defaultValue: "hub.status()" },
            },
          },
          {
            opcode: "exitScript",
            text: t("exitScript"),
            blockType: BlockType.COMMAND,
          },
        ]),
        menus: {
          PORT: { acceptReporters: true, items: "getPortMenu" },
          ...(isStartupProbeDeveloperMode()
            ? {
                SPIKE_STARTUP_PROBE: {
                  acceptReporters: false,
                  items: Object.entries(SPIKE_STARTUP_PROBES).map(
                    ([value, probe]) => ({
                      value,
                      text: t(probe.labelKey),
                    })
                  ),
                },
              }
            : {}),
          CONNECTION_MODE: {
            acceptReporters: true,
            items: [
              { value: "auto", text: t("mode.auto") },
              { value: "scratchlink-ble", text: t("mode.scratchlinkBle") },
              { value: "scratchlink-bt", text: t("mode.scratchlinkBt") },
              { value: "web-ble", text: t("mode.webBle") },
              { value: "bridge", text: t("mode.bridge") },
            ],
          },
          DISTANCE_UNIT: {
            acceptReporters: true,
            items: [
              menuItem("unit.cm", "cm"),
              menuItem("unit.mm", "mm"),
              menuItem("unit.inches", "in"),
              menuItem("unit.percent", "%"),
            ],
          },
          MULTIPLE_PORT: {
            acceptReporters: true,
            items: "getMultiplePortMenu",
          },
          MOTOR_PATH: {
            acceptReporters: false,
            items: [
              {text: t("motorPath.shortest"), value: "shortest"},
              {text: t("motorPath.clockwise"), value: "clockwise"},
              {text: t("motorPath.counterclockwise"), value: "counterclockwise"},
            ],
          },
          COMPARISON: {acceptReporters: false, items: ["<", "=", ">"]},
          DISTANCE_RELATION: {
            acceptReporters: false,
            items: [menuItem("relation.near", "near"), menuItem("relation.far", "far")],
          },
          FORCE_UNIT: {acceptReporters: false, items: ["%", "N"]},
          ACCELERATION: {
            acceptReporters: false,
            items: ["low", "medium", "high"].map(value => menuItem(`acceleration.${value}`, value)),
          },
          HUB_FACE: {
            acceptReporters: false,
            items: ["top", "front", "right", "bottom", "back", "left"].map(value => menuItem(`face.${value}`, value)),
          },
          YAW_FACE: {
            acceptReporters: false,
            items: ["top", "front", "right", "bottom", "back", "left"].map(value => menuItem(`face.${value}`, value)),
          },
          BUTTON_STATE: {
            acceptReporters: false,
            items: [menuItem("state.pressed", "pressed"), menuItem("state.released", "released")],
          },
          MOTOR_UNIT: {
            acceptReporters: false,
            items: [
              menuItem("unit.rotations", "rotations"),
              menuItem("unit.degrees", "degrees"),
              menuItem("unit.seconds", "seconds"),
            ],
          },
          AXIS: {
            acceptReporters: false,
            items: [
              menuItem("axis.pitch", "pitch"),
              menuItem("axis.roll", "roll"),
              menuItem("axis.yaw", "yaw"),
            ],
          },
          AXIS_XYZ: { acceptReporters: false, items: ["x", "y", "z"] },
          RGB_CHANNEL: {
            acceptReporters: false,
            items: [
              menuItem("color.red", "red"),
              menuItem("color.green", "green"),
              menuItem("color.blue", "blue"),
            ],
          },
          DIRECTION: {
            acceptReporters: false,
            items: [
              { text: "⬆️", value: "1" },
              { text: "⬇️", value: "-1" },
            ],
          },
          DISPLAY_PATTERN: {
            acceptReporters: false,
            items: Object.keys(DisplayPatterns).map((value) =>
              menuItem(`pattern.${value}`, value)
            ),
          },
          ROTATION_ANGLE: {
            acceptReporters: false,
            items: ["90", "-90", "180", "-180"],
          },
          CENTER_LED_COLOR: {
            acceptReporters: false,
            items: Object.keys(CenterLEDColors).map((value) =>
              menuItem(`center.${value.toLowerCase()}`, value)
            ),
          },
          GESTURE: {
            acceptReporters: false,
            items: [
              menuItem("tapped", "tapped"),
              menuItem("doubletapped", "doubletapped"),
              menuItem("shake", "shake"),
              menuItem("freefall", "freefall"),
            ],
          },
          HUB_SOUND: { acceptReporters: false, items: HubSoundFiles },
          WAVEFORM: {
            acceptReporters: false,
            items: ["sin", "square", "triangle", "sawtooth"],
          },
          BUTTON: {
            acceptReporters: false,
            items: [
              menuItem("left", "left"),
              menuItem("button.center", "center"),
              menuItem("right", "right"),
              menuItem("button.connect", "connect"),
            ],
          },
          MOVE_DIRECTION: {
            acceptReporters: false,
            items: [
              menuItem("forward", "forward"),
              menuItem("backward", "backward"),
            ],
          },
          MOVE_UNIT: {
            acceptReporters: false,
            items: [
              "cm",
              "in",
              menuItem("unit.rotations", "rotations"),
              menuItem("unit.degrees", "degrees"),
              menuItem("unit.seconds", "seconds"),
            ],
          },
          STOP_ACTION: {
            acceptReporters: false,
            items: [
              menuItem("action.coast", "coast"),
              menuItem("action.brake", "brake"),
              menuItem("action.hold", "hold"),
            ],
          },
          COLOR: {
            acceptReporters: true,
            items: [
              "magenta",
              "blue",
              "cyan",
              "green",
              "yellow",
              "red",
              "white",
              "black",
              "none",
            ].map((value) => menuItem(`color.${value}`, value)),
          },
          FORCE_STATE: {
            acceptReporters: false,
            items: [
              menuItem("state.pressed", "pressed"),
              menuItem("state.hardPressed", "hard pressed"),
              menuItem("state.released", "released"),
            ],
          },
          MATRIX_COLOR_EMOJI: {
            acceptReporters: false,
            items: [
              { text: `⚫ ${mt("matrix.off")}`, value: "⚫" },
              { text: `🟣 ${mt("matrix.magenta")}`, value: "🟣" },
              { text: `🟪 ${mt("matrix.violet")}`, value: "🟪" },
              { text: `🔵 ${mt("matrix.blue")}`, value: "🔵" },
              { text: `🔷 ${mt("matrix.turquoise")}`, value: "🔷" },
              { text: `🟢 ${mt("matrix.mint")}`, value: "🟢" },
              { text: `🟩 ${mt("matrix.green")}`, value: "🟩" },
              { text: `🟡 ${mt("matrix.yellow")}`, value: "🟡" },
              { text: `🟠 ${mt("matrix.orange")}`, value: "🟠" },
              { text: `🔴 ${mt("matrix.red")}`, value: "🔴" },
              { text: `⚪ ${mt("matrix.white")}`, value: "⚪" },
            ],
          },
          BRIGHTNESS_1_TO_10: {
            acceptReporters: false,
            items: ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"],
          },
        },
      };
    }

    // ============================================================================
    // TRANSPILATION BLOCKS
    // ============================================================================

    _rejectOperation(error) {
      this._peripheral.active?._recordCommunicationError?.(error);
      return Promise.reject(error);
    }

    transpileProject() {
      return this._transpiler.transpileProject();
    }

    showCode() {
      const code = this._transpiler.getCode();
      if (!code) {
        return this._rejectOperation(new Error(t("noCodeGenerated")));
      }

      const modal = document.createElement("div");
      modal.style.cssText = `
        position: fixed;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        background: white;
        padding: 20px;
        border: 2px solid #4C97FF;
        border-radius: 8px;
        max-width: 80%;
        max-height: 80%;
        overflow: auto;
        z-index: 10000;
        box-shadow: 0 4px 8px rgba(0,0,0,0.3);
      `;

      const title = document.createElement("h3");
      title.textContent = t("generatedCode");
      title.style.cssText = "margin-top: 0; color: #333;"; // ✅ FIXED: Added color

      const pre = document.createElement("pre");
      pre.style.cssText =
        "background: #f5f5f5; padding: 10px; overflow: auto; max-height: 500px; font-family: monospace; font-size: 12px; color: #000; border: 1px solid #ddd; border-radius: 4px;"; // ✅ FIXED: Added color, border
      pre.textContent = code;

      const closeBtn = document.createElement("button");
      closeBtn.textContent = t("close");
      closeBtn.style.cssText =
        "margin-top: 10px; padding: 8px 16px; background: #4C97FF; color: white; border: none; border-radius: 4px; cursor: pointer;";
      closeBtn.onclick = () => document.body.removeChild(modal);

      modal.appendChild(title);
      modal.appendChild(pre);
      modal.appendChild(closeBtn);

      document.body.appendChild(modal);
    }

    downloadCode() {
      const code = this._transpiler.getCode();
      if (!code) {
        return this._rejectOperation(new Error(t("generateFirst")));
      }

      const blob = new Blob([code], { type: "text/plain" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "spike_program.py";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }

    getTranspiledCode() {
      return this._transpiler.getCode() || "";
    }

    uploadScriptToHub(args) {
      const code = this._transpiler.getCode();
      if (!code) {
        return this._rejectOperation(new Error(t("noCodeGenerated")));
      }

      if (!this._peripheral.isConnected()) {
        return this._rejectOperation(new Error(t("notConnected")));
      }

      let filename;
      const slot = Math.trunc(Cast.toNumber(args.SLOT ?? 1));
      try {
        filename = this._normalizeProgramName(args.NAME);
      } catch (error) {
        return this._rejectOperation(error);
      }
      if (this._peripheral.protocol !== "spike3") {
        const filenameLiteral = pyStringLiteral(filename);
        const chunks = code.match(/[\s\S]{1,160}/g) || [""];
        let promise = this._peripheral.sendPythonCommand(
          `f = open(${filenameLiteral}, "w")`
        );
        for (const chunk of chunks) {
          promise = promise.then(() =>
            this._peripheral.sendPythonCommand(
              `f.write(${pyStringLiteral(chunk)})`
            )
          );
        }
        return promise.then(() =>
          this._peripheral.sendPythonCommand("f.close()")
        );
      }
      if (this._peripheral.active?.standaloneCapable !== true) {
        return this._rejectOperation(
          new Error("SPIKE Essential does not support program-slot transfer")
        );
      }
      const active = this._peripheral.active;
      return active
        .uploadProgramToSlot(code, slot)
        .then((result) => {
          const slots = this._readProgramSlots();
          for (const [name, assignedSlot] of slots) {
            if (assignedSlot === slot) slots.delete(name);
          }
          slots.set(filename, slot);
          this._writeProgramSlots(slots);
          active._recordDiagnosticEvent("program-name-mapped-to-slot", {
            name: filename,
            slot,
            fileName: result.fileName,
          });
          return result;
        })
        .catch((error) => {
          active?._recordCommunicationError?.(error);
          throw error;
        });
    }

    runScriptOnHub(args) {
      if (!this._peripheral.isConnected()) {
        return this._rejectOperation(new Error(t("notConnected")));
      }

      let filename;
      try {
        filename = this._normalizeProgramName(args.NAME);
      } catch (error) {
        return this._rejectOperation(error);
      }
      if (this._peripheral.protocol !== "spike3") {
        return this._peripheral.sendPythonCommand(
          `exec(open(${pyStringLiteral(filename)}).read())`
        );
      }
      if (this._peripheral.active?.standaloneCapable !== true) {
        return this._rejectOperation(
          new Error("SPIKE Essential does not support program-slot execution")
        );
      }
      const slot = this._readProgramSlots().get(filename);
      if (!Number.isInteger(slot)) {
        return this._rejectOperation(
          new Error(t("programNotUploaded", filename))
        );
      }
      return this._peripheral.active.startProgramInSlot(slot).catch((error) => {
        this._peripheral.active?._recordCommunicationError?.(error);
        throw error;
      });
    }

    renameScriptOnHub(args) {
      if (!this._peripheral.isConnected()) {
        return this._rejectOperation(new Error(t("notConnected")));
      }

      let oldName;
      let newName;
      try {
        oldName = this._normalizeProgramName(args.OLD);
        newName = this._normalizeProgramName(args.NEW);
      } catch (error) {
        return this._rejectOperation(error);
      }
      if (this._peripheral.protocol !== "spike3") {
        return this._peripheral.sendPythonCommand(
          `import uos; uos.rename(${pyStringLiteral(oldName)}, ${pyStringLiteral(newName)})`
        );
      }
      if (this._peripheral.active?.standaloneCapable !== true) {
        return this._rejectOperation(
          new Error("SPIKE Essential does not support program files")
        );
      }
      const slots = this._readProgramSlots();
      const slot = slots.get(oldName);
      if (!Number.isInteger(slot)) {
        return this._rejectOperation(
          new Error(t("programNotUploaded", oldName))
        );
      }
      if (slots.has(newName)) {
        return this._rejectOperation(
          new Error(t("programNameAlreadyExists", newName))
        );
      }
      slots.delete(oldName);
      slots.set(newName, slot);
      this._writeProgramSlots(slots);
      this._peripheral.active?._recordDiagnosticEvent?.(
        "program-name-renamed",
        {
          oldName,
          newName,
          slot,
        }
      );
      return Promise.resolve();
    }

    deleteScriptOnHub(args) {
      if (!this._peripheral.isConnected()) {
        return this._rejectOperation(new Error(t("notConnected")));
      }

      let filename;
      try {
        filename = this._normalizeProgramName(args.NAME);
      } catch (error) {
        return this._rejectOperation(error);
      }
      // Deleting a hub program is destructive. Keep this confirmation separate
      // from routine success messages so Scratch scripts can still run without
      // modal interruptions during normal operations.
      return askYesNo(t("confirmDelete", filename)).then((confirmed) => {
        if (!confirmed) return undefined;
        if (this._peripheral.protocol !== "spike3") {
          return this._peripheral.sendPythonCommand(
            `import uos; uos.remove(${pyStringLiteral(filename)})`
          );
        }
        const slots = this._readProgramSlots();
        const slot = slots.get(filename);
        if (!Number.isInteger(slot)) {
          return this._rejectOperation(
            new Error(t("programNotUploaded", filename))
          );
        }
        return this._peripheral.active
          .clearProgramSlot(slot)
          .then((result) => {
            slots.delete(filename);
            this._writeProgramSlots(slots);
            return result;
          })
          .catch((error) => {
            this._peripheral.active?._recordCommunicationError?.(error);
            throw error;
          });
      });
    }

    listScriptsOnHub() {
      if (!this._peripheral.isConnected()) {
        return this._rejectOperation(new Error(t("notConnected")));
      }

      if (this._peripheral.protocol === "spike3") {
        // Slot-to-name mappings are held by this browser because the BLE
        // protocol has no public API for listing arbitrary hub files.
        return [...this._readProgramSlots().keys()].join(", ");
      }
      this._peripheral.sendReplCommand(
        'import uos; print(",".join([f for f in uos.listdir() if f.endswith(".py")]))'
      );
      return t("checkReplOutput");
    }

    stopRunningScript() {
      if (!this._peripheral.isConnected()) {
        return this._rejectOperation(new Error(t("notConnected")));
      }

      console.log("⏹️ Stopping script...");

      if (this._peripheral.protocol === "spike3") {
        const slot = this._peripheral.active?._runningControllerSlot;
        if (!Number.isInteger(slot)) {
          return this._rejectOperation(new Error(t("noRunningProgramSlot")));
        }
        return this._peripheral.active.stopAll();
      }
      // Send Ctrl+C to interrupt the legacy REPL.
      return this._peripheral
        .sendRaw("\x03")
        .then(() => {
          console.log("✓ Stop signal sent");
        })
        .catch((error) => {
          this._peripheral.active?._recordCommunicationError?.(error);
          throw error;
        });
    }

    // ============================================================================
    // STREAMING MODE IMPLEMENTATIONS
    // ============================================================================

    // Movement implementations
    setMovementMotors(args) {
      const portA = this._validatePort(args.PORT_A);
      const portB = this._validatePort(args.PORT_B);
      if (!portA || !portB) return;
      if (portA === portB) {
        return this._rejectOperation(
          new Error(t("controllerInvalidMotorPair"))
        );
      }
      this._peripheral._movementMotors = [portA, portB];
      const circumference = Number(args.WHEEL_CIRCUMFERENCE_CM);
      if (
        Number.isFinite(circumference) &&
        circumference > 0 &&
        circumference <= 100
      ) {
        this._peripheral._movementWheelCircumferenceCm = circumference;
      } else {
        // cm/in movement requires a physical wheel measurement; degrees,
        // rotations, and time do not. Clearing an old value prevents a stale
        // wheel size from silently surviving a new motor-pair configuration.
        this._peripheral._movementWheelCircumferenceCm = null;
      }
      if (this._peripheral.protocol === "spike3") {
        return this._peripheral.sendCommand("scratch.motor_pair_configure", {
          left_port: portA,
          right_port: portB,
        });
      }
      // Tell the hub too: motors.move/start/... drive whatever the hub's own
      // motors pair is, and recording the ports here alone left it unchanged.
      return this._peripheral.sendPythonCommand(this._motorPairPython(false));
    }

    /**
     * One line of hub Python that defines motors = MotorPair(A, B) for the
     * current movement pair. With onlyIfMissing it leaves an existing motors
     * alone, which is what lets every movement command carry it: a project
     * that never ran "set movement motors" still has a pair on the hub. exec
     * keeps the try/except on one REPL line; SPIKE Prime firmware names the
     * module spike and Robot Inventor names it mindstorms.
     */
    _motorPairPython(onlyIfMissing) {
      const [portA, portB] = this._peripheral.movementMotors;
      const define =
        "try:\\n from spike import MotorPair\\n" +
        "except ImportError:\\n from mindstorms import MotorPair\\n" +
        `motors = MotorPair('${portA}', '${portB}')`;
      if (!onlyIfMissing) return `exec("${define}")`;
      const indented = define.replace(/\\n/g, "\\n ");
      return `exec("try:\\n motors\\nexcept NameError:\\n ${indented}")`;
    }

    /** A MotorPair command, preceded by the definition of motors if absent. */
    _sendMotorPairCommand(code) {
      return this._peripheral.sendPythonCommand(
        `${this._motorPairPython(true)}; ${code}`
      );
    }

    /**
     * The hub's counted position for a motor port, or null when the hub has
     * reported none. SPIKE 3 notifications land in _sensors.motorPositions;
     * the 2.x status stream lands in portValues.
     */
    _countedPosition(port) {
      const alt = this._peripheral._sensors.motorPositions[port];
      const reading =
        alt && alt.relativePosition !== undefined
          ? alt.relativePosition
          : this._peripheral.portValues[port]?.relativePosition;
      return typeof reading === "number" && Number.isFinite(reading)
        ? reading
        : null;
    }

    /**
     * Resolve once every movement motor the hub reports on has turned the
     * commanded degrees (within a few), as a word block on a real SPIKE does.
     * The time estimate is the fallback, so a hub that reports no positions,
     * or a robot stalled against a wall, still lets the script go on.
     */
    _waitForMovement(ports, degrees, speed) {
      const target = Math.abs(degrees);
      const degPerSecond = Math.abs(speed) * 6;
      const estimateMs =
        degPerSecond > 0 ? (target / degPerSecond) * 1000 : Infinity;
      const starts = ports
        .map((port) => ({ port, start: this._countedPosition(port) }))
        .filter((entry) => entry.start !== null);
      // Without readings the estimate is the whole wait.
      // With them the move ends when the encoders arrive. The safety net is
      // then NOT a deadline in wall time: a deadline cuts a move short
      // whenever the motor runs slower than the estimate in wall time -- a
      // loaded motor, or a simulated hub whose physics runs slower than real
      // time (the Robot Lab drops simulated time when its worker cannot keep
      // up), where the next block's command then overrode the move mid-way.
      // It is a lack of progress: no encoder moving for STALL_MS (a blocked
      // motor the hub has given up on), with a long absolute cap.
      const STALL_MS = 2000;
      const fallbackMs = starts.length
        ? 120000
        : Math.min(estimateMs + 500, 10000);
      return new Promise((resolve) => {
        let poll = null;
        const done = () => {
          clearTimeout(timeout);
          if (poll !== null) clearInterval(poll);
          resolve();
        };
        const timeout = setTimeout(done, fallbackMs);
        if (!starts.length) return;
        const positions = () =>
          starts.map(({ port }) => this._countedPosition(port));
        const arrived = (now) =>
          starts.every(
            ({ start }, k) =>
              now[k] !== null && Math.abs(now[k] - start) >= target - 5
          );
        let last = positions();
        let lastChange = Date.now();
        poll = setInterval(() => {
          const now = positions();
          if (arrived(now)) return done();
          if (now.some((p, k) => p !== last[k])) {
            last = now;
            lastChange = Date.now();
          } else if (Date.now() - lastChange >= STALL_MS) done();
        }, 20);
      });
    }

    /** The unit names MotorPair.move accepts, from either spelling. */
    _moveUnit(unit) {
      const text = Cast.toString(unit).trim().toLowerCase();
      const plural = {
        rotation: "rotations",
        degree: "degrees",
        second: "seconds",
      };
      return plural[text] || text;
    }

    moveForward(args) {
      const direction = Cast.toString(args.DIRECTION);
      const value = Cast.toNumber(args.VALUE);
      const unit = this._moveUnit(args.UNIT);
      const ports = this._peripheral.movementMotors;
      const speed = this._peripheral.motorSettings[ports[0]].speed;
      const dirMultiplier = direction === "forward" ? 1 : -1;
      const movement = this._peripheral.movementSettings || {};
      const accelerationPreset = movement.acceleration || "medium";
      const movementOptions = {
        stop_mode: movement.stopMode || "brake",
        acceleration: PRIME_ACCELERATION[accelerationPreset],
        deceleration: PRIME_ACCELERATION[accelerationPreset],
        acceleration_profile: accelerationPreset,
        deceleration_profile: accelerationPreset,
      };
      if (this._peripheral.protocol === "spike3") {
        const circumference = this._peripheral._movementWheelCircumferenceCm;
        if (unit === "seconds") {
          return this._peripheral.sendCommand("scratch.motor_pair_move_time", {
            duration_ms: Math.round(Math.max(0, value) * 1000),
            steering: 0,
            speed: speed * dirMultiplier,
            ...movementOptions,
          });
        }
        let degrees;
        if (unit === "rotations") degrees = value * 360;
        else if (unit === "degrees") degrees = value;
        else if (unit === "cm" || unit === "in") {
          if (!Number.isFinite(circumference) || circumference <= 0) {
            return this._rejectOperation(
              new Error(t("controllerWheelSizeRequired"))
            );
          }
          const centimeters = unit === "cm" ? value : value * 2.54;
          degrees = (centimeters / circumference) * 360;
        } else
          return this._rejectOperation(
            new Error(t("controllerInvalidMoveUnit"))
          );
        return this._peripheral.sendCommand("scratch.motor_pair_move_degrees", {
          degrees: Math.round(degrees * dirMultiplier),
          steering: 0,
          speed,
          ...movementOptions,
        });
      }
      let amount = value;
      let sentUnit = unit;
      if (unit === "cm") {
        const circumference = this._peripheral._movementWheelCircumferenceCm;
        if (!Number.isFinite(circumference) || circumference <= 0) {
          return this._rejectOperation(
            new Error(t("controllerWheelSizeRequired"))
          );
        }
        amount = value / circumference;
        sentUnit = "rotations";
      } else if (unit === "in") {
        const circumference = this._peripheral._movementWheelCircumferenceCm;
        if (!Number.isFinite(circumference) || circumference <= 0) {
          return this._rejectOperation(
            new Error(t("controllerWheelSizeRequired"))
          );
        }
        amount = (value * 2.54) / circumference;
        sentUnit = "rotations";
      }
      const sent = this._sendMotorPairCommand(
        `motors.move(${amount * dirMultiplier}, '${sentUnit}', speed=${speed})`
      );
      // Wait for the move to end, as the SPIKE word block does, so the next
      // block does not override it mid-way.
      let wait;
      if (sentUnit === "seconds") {
        wait = new Promise((resolve) =>
          setTimeout(resolve, Math.max(0, value) * 1000)
        );
      } else {
        const degrees = sentUnit === "rotations" ? amount * 360 : amount;
        wait = this._waitForMovement(ports, degrees, speed);
      }
      return Promise.all([sent, wait]).then(() => {});
    }

    steer(args) {
      const steering = Cast.toNumber(args.STEERING);
      const [portA] = this._peripheral.movementMotors;
      const speed = this._peripheral.motorSettings[portA].speed;
      if (this._peripheral.protocol === "spike3") {
        const movement = this._peripheral.movementSettings || {};
        const accelerationPreset = movement.acceleration || "medium";
        return this._peripheral.sendCommand("scratch.motor_pair_move", {
          steering,
          speed,
          acceleration: PRIME_ACCELERATION[accelerationPreset],
          acceleration_profile: accelerationPreset,
        });
      }
      return this._sendMotorPairCommand(
        `motors.start(${steering}, speed=${speed})`
      );
    }

    startTank(args) {
      const leftSpeed = Cast.toNumber(args.LEFT_SPEED);
      const rightSpeed = Cast.toNumber(args.RIGHT_SPEED);
      const movement = this._peripheral.movementSettings;
      const accelerationPreset = movement?.acceleration || "medium";
      if (this._peripheral.protocol === "spike3") {
        return this._peripheral.sendCommand("scratch.motor_pair_move_tank", {
          left_speed: leftSpeed,
          right_speed: rightSpeed,
          acceleration: PRIME_ACCELERATION[accelerationPreset],
          acceleration_profile: accelerationPreset,
          stop_mode: movement?.stopMode || "brake",
        });
      }
      return this._sendMotorPairCommand(
        `motors.start_tank(${leftSpeed}, ${rightSpeed})`
      );
    }

    setMovementSpeed(args) {
      const speed = Cast.toNumber(args.SPEED);
      const [portA, portB] = this._peripheral.movementMotors;
      this._peripheral.motorSettings[portA].speed = speed;
      this._peripheral.motorSettings[portB].speed = speed;
      if (this._peripheral.protocol === "spike3") return Promise.resolve();
      return this._sendMotorPairCommand(`motors.set_default_speed(${speed})`);
    }

    stopMovement() {
      const stopMode = this._peripheral.movementSettings?.stopMode || "brake";
      if (this._peripheral.protocol === "spike3") {
        return this._peripheral.sendCommand("scratch.motor_pair_stop", {
          stop: stopMode,
        });
      }
      return this._sendMotorPairCommand("motors.stop()");
    }

    setMovementStopAction(args) {
      const action = Cast.toString(args.ACTION).trim().toLowerCase();
      if (!Object.prototype.hasOwnProperty.call(STOP_MODE_VALUES, action)) {
        return this._rejectOperation(new Error(t("controllerInvalidStopMode")));
      }
      this._peripheral.movementSettings.stopMode = action;
    }

    setMovementAcceleration(args) {
      const acceleration = Cast.toString(args.ACCELERATION).trim().toLowerCase();
      if (!Object.prototype.hasOwnProperty.call(PRIME_ACCELERATION, acceleration)) {
        return this._rejectOperation(new Error(`Unsupported acceleration: ${acceleration}`));
      }
      this._peripheral.movementSettings.acceleration = acceleration;
      if (this._peripheral._activeProtocol === "essential") {
        return this._peripheral.sendCommand("scratch.motor_pair_set_acceleration", {
          acceleration_profile: acceleration,
        });
      }
    }

    // Motor implementations
    motorRunFor(args) {
      const direction = args.DIRECTION;
      const value = Cast.toNumber(args.VALUE);
      const unit = args.UNIT;
      const ports = this._validatePorts(Cast.toString(args.PORT));

      let degrees = 0;
      if (unit === "rotations") degrees = value * 360;
      else if (unit === "degrees") degrees = value;
      // If unit is seconds, we use the timed function instead
      else if (unit === "seconds")
        return this._motorRunTimed(ports, direction, value);

      console.log(
        `%c🔄 [SPIKE] MotorRunFor: ${degrees} deg on ${ports}`,
        "color: #44aaff;"
      );

      if (this._peripheral.protocol === "spike3") {
        return Promise.all(
          ports.map((port) => {
            const setting = this._peripheral.motorSettings[port];
            return this._peripheral.sendCommand(
              "scratch.motor_run_for_degrees",
              {
                port,
                speed: setting.speed * direction,
                degrees: Math.trunc(degrees),
                stop_mode: setting.stopMode,
                acceleration: PRIME_ACCELERATION[setting.acceleration || "medium"],
                acceleration_profile: setting.acceleration || "medium",
              }
            );
          })
        );
      }

      let slowest = 0;
      ports.forEach((port) => {
        const setting = this._peripheral.motorSettings[port];
        const speed = setting.speed * direction;
        slowest =
          slowest === 0 ? Math.abs(speed) : Math.min(slowest, Math.abs(speed));

        // We use Python directly to avoid the JSON-RPC "KP7G" hang
        this._peripheral.sendPythonCommand(
          `import hub; hub.port.${port}.motor.run_for_degrees(${Math.floor(degrees)}, ${speed})`
        );
      });

      // Wait for the move to end, as move forward does: until the encoders
      // have turned the degrees (an estimate from the speed only when the hub
      // sends no positions). A wait estimated in wall time ended early whenever
      // the motor was slower than the estimate -- under load, or on a
      // simulated hub running slower than real time -- and the next block's
      // command then overrode the move part-way.
      return this._waitForMovement(ports, Math.floor(degrees), slowest);
    }

    motorRunToPosition(args) {
      const port = this._validatePort(args.PORT);
      if (!port) return;
      const position = Cast.toNumber(args.POSITION);
      const path = Cast.toString(args.PATH ?? "shortest").trim().toLowerCase();
      if (!MOTOR_ANGLE_PATHS.has(path))
        return Promise.reject(new Error(`Unsupported motor angle path: ${path}`));
      const speed = this._peripheral.motorSettings[port].speed;
      if (this._peripheral.protocol === "spike3") {
        return this._peripheral.sendCommand("scratch.motor_run_to_position", {
          port,
          position,
          path,
          speed,
          stop_mode: this._peripheral.motorSettings[port].stopMode,
          acceleration: PRIME_ACCELERATION[this._peripheral.motorSettings[port].acceleration || "medium"],
          deceleration: PRIME_ACCELERATION[this._peripheral.motorSettings[port].acceleration || "medium"],
          acceleration_profile: this._peripheral.motorSettings[port].acceleration || "medium",
          deceleration_profile: this._peripheral.motorSettings[port].acceleration || "medium",
        });
      }
      // Legacy SPIKE 2.x Python accepts a string 'direction' parameter.
      const legacyDirection = path === "shortest" ? "shortest path" : path;
      return this._peripheral.sendPythonCommand(
        `hub.port.${port}.motor.run_to_position(${position}, direction=${pyStringLiteral(legacyDirection)}, speed=${speed})`
      );
    }

    _motorRunForDegrees(ports, direction, degrees) {
      const promises = ports.map((port) => {
        const setting = this._peripheral.motorSettings[port];
        const standardCommand = this._peripheral.sendCommand(
          "scratch.motor_run_for_degrees",
          {
            port: port,
            speed: setting.speed * direction,
            degrees: Math.floor(degrees),
            stop_mode: setting.stopMode,
            acceleration: PRIME_ACCELERATION[setting.acceleration || "medium"],
            deceleration: PRIME_ACCELERATION[setting.acceleration || "medium"],
            acceleration_profile: setting.acceleration || "medium",
            deceleration_profile: setting.acceleration || "medium",
          }
        );
        if (this._peripheral.protocol === "spike3") return standardCommand;
        const altCommand = () =>
          this._peripheral.sendPythonCommand(
            `import hub; hub.port.${port}.motor.run_for_degrees(${Math.floor(degrees)}, ${setting.speed * direction})`
          );
        return standardCommand.catch((error) =>
          this._sendPythonFallback(error, altCommand)
        );
      });
      return Promise.all(promises).then(() => {});
    }

    _motorRunTimed(ports, direction, seconds) {
      const promises = ports.map((port) => {
        const setting = this._peripheral.motorSettings[port];
        const standardCommand = this._peripheral.sendCommand(
          "scratch.motor_run_timed",
          {
            port: port,
            speed: setting.speed * direction,
            time: Math.floor(seconds * 1000),
            stop_mode: setting.stopMode,
            acceleration: PRIME_ACCELERATION[setting.acceleration || "medium"],
            deceleration: PRIME_ACCELERATION[setting.acceleration || "medium"],
            acceleration_profile: setting.acceleration || "medium",
            deceleration_profile: setting.acceleration || "medium",
          }
        );
        if (this._peripheral.protocol === "spike3") return standardCommand;
        const altCommand = () =>
          this._peripheral.sendPythonCommand(
            `import hub; hub.port.${port}.motor.run_for_time(${Math.floor(seconds * 1000)}, ${setting.speed * direction})`
          );
        return standardCommand.catch((error) =>
          this._sendPythonFallback(error, altCommand)
        );
      });
      return Promise.all(promises).then(() => {});
    }

    motorStart(args) {
      const direction = args.DIRECTION;
      const ports = this._validatePorts(Cast.toString(args.PORT));
      const promises = ports.map((port) => {
        const setting = this._peripheral.motorSettings[port];
        // Set the third argument to false so it doesn't wait for an ID match
        const standardCommand = this._peripheral.sendCommand(
          "scratch.motor_start",
          {
            port: port,
            speed: setting.speed * direction,
            stop_mode: setting.stopMode,
            acceleration: PRIME_ACCELERATION[setting.acceleration || "medium"],
            deceleration: PRIME_ACCELERATION[setting.acceleration || "medium"],
            acceleration_profile: setting.acceleration || "medium",
            deceleration_profile: setting.acceleration || "medium",
          }
        );
        if (this._peripheral.protocol === "spike3") return standardCommand;
        const altCommand = () =>
          this._peripheral.sendPythonCommand(
            // The hub module's speed command (percent, regulated), not pwm():
            // pwm is a duty cycle, so a loaded motor would not hold the speed
            // the block asks for (pwm is "start motor at % power").
            `import hub; hub.port.${port}.motor.run_at_speed(${Math.round(setting.speed * direction)})`
          );
        return standardCommand.catch((error) =>
          this._sendPythonFallback(error, altCommand)
        );
      });
      return Promise.all(promises).then(() => {});
    }

    motorStop(args) {
      const ports = this._validatePorts(Cast.toString(args.PORT));
      // Verbose Log for you
      console.log(
        `%c🛑 [SPIKE] Stopping ports: ${ports.join(", ")}`,
        "color: #ff4444; font-weight: bold;"
      );

      const promises = ports.map((port) =>
        this._peripheral.protocol === "spike3"
          ? this._peripheral.sendCommand("scratch.motor_stop", {
              port,
              stop_mode: this._peripheral.motorSettings[port].stopMode,
            })
          : this._peripheral.sendPythonCommand(
              `hub.port.${port}.motor.pwm(0); hub.port.${port}.motor.brake()`
            )
      );

      return Promise.all(promises);
    }

    motorSetSpeed(args) {
      const speed = Cast.toNumber(args.SPEED);
      const ports = this._validatePorts(Cast.toString(args.PORT));
      ports.forEach((port) => {
        this._peripheral.motorSettings[port].speed = speed;
      });
    }

    motorSetStopAction(args) {
      const port = this._validatePort(args.PORT);
      if (!port) return;
      const action = Cast.toString(args.ACTION);
      const stopModeMap = { coast: 0, brake: 1, hold: 2 };
      if (!Object.prototype.hasOwnProperty.call(stopModeMap, action)) {
        return this._rejectOperation(new Error(t("controllerInvalidStopMode")));
      }
      this._peripheral.motorSettings[port].stopMode = stopModeMap[action];
      if (this._peripheral.protocol === "spike3") return Promise.resolve();
      return this._peripheral.sendPythonCommand(
        `hub.port.${port}.motor.set_stop_action('${action}')`
      );
    }

    motorRunToRelativePosition(args) {
      const port = this._validatePort(args.PORT);
      if (!port) return;
      const position = Number(args.POSITION);
      const speed = Math.abs(Number(args.SPEED));
      if (!Number.isFinite(position) || !Number.isFinite(speed) || speed <= 0) {
        return this._rejectOperation(
          new Error("Relative target and speed must be finite; speed must be positive")
        );
      }
      if (!["spike3", "essential"].includes(this._peripheral._activeProtocol)) {
        return this._rejectOperation(
          new Error("Relative-position target moves are unavailable on this hub connection")
        );
      }
      const setting = this._peripheral.motorSettings[port];
      const accelerationPreset = setting.acceleration || "medium";
      const acceleration = PRIME_ACCELERATION[accelerationPreset];
      return this._peripheral.sendCommand("scratch.motor_run_relative_position", {
        port,
        position: Math.trunc(position),
        speed,
        stop_mode: setting.stopMode,
        acceleration,
        deceleration: acceleration,
        acceleration_profile: accelerationPreset,
        deceleration_profile: accelerationPreset,
      });
    }

    setMotorAcceleration(args) {
      const port = this._validatePort(args.PORT);
      if (!port) return;
      const preset = Cast.toString(args.ACCELERATION).trim().toLowerCase();
      if (!Object.prototype.hasOwnProperty.call(PRIME_ACCELERATION, preset)) {
        return this._rejectOperation(new Error(`Unsupported acceleration: ${preset}`));
      }
      this._peripheral.motorSettings[port].acceleration = preset;
      if (this._peripheral._activeProtocol === "essential") {
        return this._peripheral.sendCommand("scratch.motor_set_acceleration", {
          port,
          acceleration_profile: preset,
        });
      }
      return Promise.resolve();
    }

    getMotorPower(args) {
      const port = Cast.toString(args.PORT).trim().toUpperCase();
      if (this._peripheral._activeProtocol !== "spike3") return "";
      const reading = this._peripheral.portValues[port];
      if (
        reading?.type !== "motor" ||
        !this._hasFreshPortReading(reading, port, "power") ||
        !Number.isFinite(reading.power) ||
        reading.power < -10000 ||
        reading.power > 10000
      ) return "";
      return reading.power / 100;
    }

    getPosition(args) {
      const port = Cast.toString(args.PORT).trim().toUpperCase();
      const peripheral = this._peripheral;
      if (
        peripheral._activeProtocol === "spike3" ||
        peripheral._activeProtocol === "essential"
      ) {
        if (!this._hasFreshPortReading(peripheral.portValues?.[port], port, "absolutePosition")) return "";
        const position =
          peripheral._sensors?.motorPositions?.[port] ||
          peripheral.portValues?.[port];
        const absolutePosition =
          typeof position?.absolutePosition === "number"
            ? position.absolutePosition
            : peripheral.portValues?.[port]?.absolutePosition;
        if (
          typeof absolutePosition !== "number" ||
          !Number.isFinite(absolutePosition) ||
          position?.absolutePositionAvailable === false
        )
          return "";
        return ((absolutePosition % 360) + 360) % 360;
      }
      return this._peripheral.portValues[port]?.position ?? "";
    }

    getRelativePosition(args) {
      const port = Cast.toString(args.PORT).trim().toUpperCase();
      if (!this._hasFreshPortReading(this._peripheral.portValues[port], port, "relativePosition")) return "";
      const altData = this._peripheral._sensors.motorPositions[port];
      if (typeof altData?.relativePosition === "number")
        return altData.relativePosition;
      return this._peripheral.portValues[port]?.relativePosition ?? "";
    }

    getAbsolutePosition(args) {
      const port = Cast.toString(args.PORT).trim().toUpperCase();
      if (!this._hasFreshPortReading(this._peripheral.portValues[port], port, "absolutePosition")) return "";
      const altData = this._peripheral._sensors.motorPositions[port];
      if (typeof altData?.absolutePosition === "number")
        return altData.absolutePosition;
      return this._peripheral.portValues[port]?.absolutePosition ?? "";
    }

    getSpeed(args) {
      const port = Cast.toString(args.PORT).trim().toUpperCase();
      if (!this._hasFreshPortReading(this._peripheral.portValues[port], port, "speed")) return "";
      const altData = this._peripheral._sensors.motorPositions[port];
      const value = Number.isFinite(altData?.speed)
        ? altData
        : this._peripheral.portValues[port];
      if (typeof value?.speed !== "number") return "";
      if (value.speedDerived === true) return Math.round(value.speed);
      const maximum = SPIKE3_MOTOR_MAX_VELOCITY[value.motorType];
      if (!maximum) return "";
      return Math.round((value.speed * maximum) / 100);
    }

    resetMotorPosition(args) {
      const port = Cast.toString(args.PORT).trim().toUpperCase();
      const position = Cast.toNumber(args.POSITION);
      if (this._peripheral.protocol === "spike3") {
        return this._peripheral.sendCommand("scratch.motor_reset_position", {
          port,
          position,
        });
      }
      return this._peripheral.sendPythonCommand(
        `import hub; hub.port.${port}.motor.preset(${position})`
      );
    }

    // Display implementations
    displayText(args) {
      const text = Cast.toString(args.TEXT);
      const standardCommand = this._peripheral.sendCommand(
        "scratch.display_text",
        { text: text }
      );
      if (this._peripheral.protocol === "spike3") return standardCommand;
      const altCommand = () =>
        this._peripheral.sendPythonCommand(
          `import hub; hub.display.show(${pyStringLiteral(text)})`
        );
      return standardCommand.catch((error) =>
        this._sendPythonFallback(error, altCommand)
      );
    }

    displayImage(args) {
      const matrix = Cast.toString(args.MATRIX);
      // The block stores 25 0..9 brightness values. Keep that representation
      // explicit and scale once to light_matrix's 0..100 input range.
      const symbol = (matrix.replace(/[^0-9]/g, "") + "0".repeat(25)).slice(
        0,
        25
      );

      // SPIKE Prime Python uses 0-9 for brightness.
      // We'll map '1' from Scratch to '9' (Full Bright) for visibility.
      const formatted = symbol
        .split("")
        .map((char, index) => {
          let pixel = char === "1" ? "9" : "0";
          return (index + 1) % 5 === 0 && index < 24 ? pixel + ":" : pixel;
        })
        .join("");

      if (this._peripheral.protocol === "spike3") {
        return this._peripheral.sendCommand("scratch.display_pattern", {
          pixels: symbol.split("").map((digit) => (digit === "1" ? 100 : 0)),
        });
      }
      return this._peripheral.sendPythonCommand(
        `import hub; hub.display.show(hub.Image("${formatted}"))`
      );
    }

    displayImage_broken(args) {
      const matrix = Cast.toString(args.MATRIX);
      // Use 0 instead of _ for off pixels
      const symbol = (matrix.replace(/\D/g, "") + "0".repeat(25)).slice(0, 25);
      const brightness = "9"; // Max brightness for visibility

      const altImage = symbol
        .replace(/1/g, brightness)
        .replace(/0/g, "0") // FIX: Change "_" to "0"
        .match(/.{5}/g)
        .join(":");

      console.log(
        `%c🖼️ [SPIKE] Displaying Pattern: ${altImage}`,
        "color: #ffaa00;"
      );

      // Send ONLY the Python command to avoid JSON collision
      return this._peripheral.sendPythonCommand(
        `hub.display.show(hub.Image("${altImage}"))`
      );
    }

    displayPattern(args) {
      const pattern = Cast.toString(args.PATTERN);
      const patternData = DisplayPatterns[pattern];
      if (patternData && this._peripheral.protocol === "spike3") {
        const pixels = patternData
          .replace(/[^0-9a-f]/gi, "0")
          .padEnd(25, "0")
          .slice(0, 25)
          .split("")
          .map((pixel) => Math.round((parseInt(pixel, 16) / 15) * 100));
        return this._peripheral.sendCommand("scratch.display_pattern", {
          pixels,
        });
      }
      if (patternData) return this.displayImage({ MATRIX: patternData });
      return Promise.resolve();
    }

    displayClear() {
      const standardCommand = this._peripheral.sendCommand(
        "scratch.display_clear",
        {}
      );
      if (this._peripheral.protocol === "spike3") return standardCommand;
      const altCommand = () =>
        this._peripheral.sendPythonCommand('import hub; hub.display.show(" ")');
      return standardCommand.catch((error) =>
        this._sendPythonFallback(error, altCommand)
      );
    }

    setPixel(args) {
      const x = Cast.toNumber(args.X) - 1;
      const y = Cast.toNumber(args.Y) - 1;
      const brightness = Cast.toNumber(args.BRIGHTNESS);
      if (x < 0 || x > 4 || y < 0 || y > 4) return Promise.resolve();
      const standardCommand = this._peripheral.sendCommand(
        "scratch.display_set_pixel",
        {
          x: x,
          y: y,
          brightness: Math.round(MathUtil.clamp(brightness, 0, 100)),
        }
      );
      if (this._peripheral.protocol === "spike3") return standardCommand;
      const altCommand = () =>
        this._peripheral.sendPythonCommand(
          `import hub; hub.display.pixel(${x}, ${y}, ${Math.round((brightness * 9) / 100)})`
        );
      return standardCommand.catch((error) =>
        this._sendPythonFallback(error, altCommand)
      );
    }

    rotateDisplay(args) {
      const angle = Cast.toString(args.ANGLE);
      if (this._peripheral.protocol === "spike3") {
        const orientationByAngle = {
          0: "up",
          90: "right",
          180: "down",
          270: "left",
        };
        const orientation = orientationByAngle[angle];
        if (!orientation)
          return this._rejectOperation(
            new Error(t("controllerInvalidDisplayOrientation"))
          );
        return this._peripheral.sendCommand("scratch.display_orientation", {
          orientation,
        });
      }
      // Clear first, then rotate
      return this._peripheral.sendPythonCommand(
        `import hub; hub.display.show(" "); hub.display.rotation(${angle})`
      );
    }

    setCenterButtonColor(args) {
      const colorName = Cast.toString(args.COLOR);
      const colorValue = CenterLEDColors[colorName] || 0;
      const standardCommand = this._peripheral.sendCommand(
        "scratch.center_button_lights",
        { color: colorValue }
      );
      if (this._peripheral.protocol === "spike3") return standardCommand;
      const altCommand = () =>
        this._peripheral.sendPythonCommand(
          `import hub; hub.led(${colorValue})`
        );
      return standardCommand.catch((error) =>
        this._sendPythonFallback(error, altCommand)
      );
    }

    // IMU & Gyro
    _hasFreshPrimeImuReading() {
      if (this._peripheral._activeProtocol !== "spike3") return true;
      const receivedAt =
        this._peripheral.active?._diagnostics?.lastImuReceivedAt;
      return this._peripheral.isSensorReadingUsable(
        "hub",
        { receivedAt },
        "imu",
        receivedAt
      );
    }
    _hasFreshPrimeControllerReading() {
      if (this._peripheral._activeProtocol !== "spike3") return true;
      const receivedAt =
        this._peripheral.active?._lastControllerSensorReceivedAt;
      return this._hasFreshSensorTimestamp(receivedAt, SPIKE3_CONTROLLER_SENSOR_FRESH_MS);
    }
    _hasFreshSensorTimestamp(receivedAt, maxAgeMs) {
      if (!Number.isFinite(receivedAt)) return false;
      const age = Date.now() - receivedAt;
      return age >= 0 && age <= maxAgeMs;
    }
    getAngle(args) {
      if (!this._hasFreshPrimeImuReading()) return "";
      const axis = Cast.toString(args.AXIS);
      const value = this._peripheral.angle[axis];
      return typeof value === "number" && Number.isFinite(value) ? value : "";
    }
    // The AXIS menu names a rotation (yaw, pitch, roll); both hubs report
    // the gyro per sensor axis (x, y, z). Yaw is the turn about z, the axis
    // that points up out of a flat hub; pitch is about y and roll about x.
    // Reading gyro[axis] with the menu's word found no such key, so these
    // blocks reported 0 whatever the hub sent.
    _gyroAxis(axis) {
      const name = Cast.toString(axis).toLowerCase();
      return { yaw: "z", pitch: "y", roll: "x" }[name] || name;
    }
    getGyroRate(args) {
      if (!this._hasFreshPrimeImuReading()) return "";
      const value = this._peripheral.gyro[this._gyroAxis(args.AXIS)];
      return typeof value === "number" && Number.isFinite(value) ? value : "";
    }
    getFilteredGyroRate(args) {
      if (!this._hasFreshPrimeControllerReading()) return "";
      const value = this._peripheral.gyroFiltered[this._gyroAxis(args.AXIS)];
      return typeof value === "number" && Number.isFinite(value) ? value : "";
    }
    getAcceleration(args) {
      if (!this._hasFreshPrimeImuReading()) return "";
      const axis = Cast.toString(args.AXIS);
      const value = this._peripheral.acceleration[axis];
      return typeof value === "number" && Number.isFinite(value) ? value : "";
    }
    getFilteredAcceleration(args) {
      if (!this._hasFreshPrimeControllerReading()) return "";
      const axis = Cast.toString(args.AXIS);
      const value = this._peripheral.accelerationFiltered[axis];
      return typeof value === "number" && Number.isFinite(value) ? value : "";
    }
    resetYaw() {
      this._peripheral._timer.start = Date.now();
      if (this._peripheral.protocol === "spike3") {
        return this._peripheral.sendCommand("scratch.motion_reset_yaw", {
          angle: 0,
        });
      }
      return this._peripheral.sendPythonCommand(
        "import hub; hub.motion.reset_yaw()"
      );
    }
    presetYaw(args) {
      const angle = Cast.toNumber(args.ANGLE);
      if (this._peripheral.protocol === "spike3") {
        return this._peripheral.sendCommand("scratch.motion_reset_yaw", {
          angle,
        });
      }
      return this._peripheral.sendPythonCommand(
        `import hub; hub.motion.preset_yaw(${angle})`
      );
    }

    // 3x3 LED Matrix
    setMatrix3x3ColorGrid(args) {
      const port = Cast.toString(args.PORT).trim().toUpperCase();
      const pixels = ["P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8", "P9"].map(
        (pixel) => {
          const emoji = Cast.toString(args[pixel]);
          const colorId = ColorEmojiMap[emoji] ?? 0;
          return [colorId, colorId === 0 ? 0 : 5];
        }
      );
      if (this._peripheral.protocol === "spike3") {
        return this._peripheral.sendCommand("scratch.matrix3_show", {
          port,
          pixels,
        });
      }
      const packed = pixels.map(
        ([colorId, intensity]) => intensity * 16 + colorId
      );
      const byteString = packed
        .map((b) => `\\x${b.toString(16).padStart(2, "0")}`)
        .join("");
      return this._peripheral.sendPythonCommand(
        `import hub; matrix = hub.port.${port}.device; matrix.mode(2); matrix.mode(2, b"${byteString}")`
      );
    }

    setMatrix3x3Custom(args) {
      const port = Cast.toString(args.PORT).trim().toUpperCase();
      const pattern = Cast.toString(args.PATTERN);
      const colorCodes = {
        ".": 0,
        m: 1,
        v: 2,
        b: 3,
        t: 4,
        n: 5,
        g: 6,
        y: 7,
        o: 8,
        r: 9,
        w: 10,
      };
      try {
        const tokens = pattern
          .trim()
          .split(/[\s,|]+/)
          .filter(Boolean);
        if (tokens.length !== 9)
          throw new Error("3x3 pattern needs nine pixels");
        const pixels = tokens.map((token) => {
          const match = token.match(/^([.mvbtngyorw])([0-9]|10)$/i);
          if (!match) throw new Error(`invalid 3x3 pixel: ${token}`);
          const colorChar = match[1].toLowerCase();
          const colorId = colorCodes[colorChar];
          const intensity =
            colorChar === "." ? 0 : Math.max(0, Math.min(10, Number(match[2])));
          return [colorId, intensity];
        });
        if (this._peripheral.protocol === "spike3") {
          return this._peripheral.sendCommand("scratch.matrix3_show", {
            port,
            pixels,
          });
        }
        const packed = pixels.map(
          ([colorId, intensity]) => intensity * 16 + colorId
        );
        const byteString = packed
          .map((b) => `\\x${b.toString(16).padStart(2, "0")}`)
          .join("");
        return this._peripheral.sendPythonCommand(
          `import hub; matrix = hub.port.${port}.device; matrix.mode(2); matrix.mode(2, b"${byteString}")`
        );
      } catch (error) {
        return this._rejectOperation(error);
      }
    }

    setMatrix3x3SolidColor(args) {
      const port = Cast.toString(args.PORT).trim().toUpperCase();
      const colorEmoji = Cast.toString(args.COLOR);
      const brightness = MathUtil.clamp(Cast.toNumber(args.BRIGHTNESS), 0, 10);
      const colorId = ColorEmojiMap[colorEmoji] || 0;
      const value = brightness * 16 + colorId;
      const pixels = Array(9)
        .fill(null)
        .map(() => [colorId, colorId === 0 ? 0 : brightness]);
      if (this._peripheral.protocol === "spike3") {
        return this._peripheral.sendCommand("scratch.matrix3_show", {
          port,
          pixels,
        });
      }
      const packed = Array(9).fill(value);
      const byteString = packed
        .map((b) => `\\x${b.toString(16).padStart(2, "0")}`)
        .join("");
      return this._peripheral.sendPythonCommand(
        `import hub; matrix = hub.port.${port}.device; matrix.mode(2); matrix.mode(2, b"${byteString}")`
      );
    }

    clearMatrix3x3(args) {
      const port = Cast.toString(args.PORT).trim().toUpperCase();
      if (this._peripheral.protocol === "spike3") {
        return this._peripheral.sendCommand("scratch.matrix3_clear", { port });
      }
      return this._peripheral.sendPythonCommand(
        `import hub; matrix = hub.port.${port}.device; matrix.mode(2); matrix.mode(2, b"\\x01\\x01\\x01\\x01\\x01\\x01\\x01\\x01\\x01")`
      );
    }

    // Gestures
    whenGesture(args) {
      if (this._peripheral.protocol === "spike3") {
        const gesture = Cast.toString(args.GESTURE).toLowerCase();
        return this._peripheral._consumeSensorEdge(`gesture:${gesture}`);
      }
      return this.isGesture(args);
    }
    isGesture(args) {
      if (!this._hasFreshPrimeControllerReading()) return false;
      const gesture = Cast.toString(args.GESTURE);
      return this._peripheral.gestures[gesture] || false;
    }
    getOrientation() {
      if (!this._hasFreshPrimeImuReading()) return "";
      const faceUp = this._peripheral.faceUp;
      if (typeof faceUp === "string" && faceUp) return faceUp;
      const orientationNames = {
        [SpikeOrientation.front]: "front",
        [SpikeOrientation.back]: "back",
        [SpikeOrientation.up]: "top",
        [SpikeOrientation.down]: "bottom",
        [SpikeOrientation.rightside]: "right",
        [SpikeOrientation.leftside]: "left",
      };
      return orientationNames[this._peripheral.orientation] || "";
    }
    isHubOrientation(args) {
      const requested = Cast.toString(args.FACE).trim().toLowerCase();
      const actual = this.getOrientation();
      return Boolean(actual && actual === requested);
    }
    // Keep the pre-existing opcode callable by saved Scratch projects.
    isOrientation(args) {
      return this.isHubOrientation(args);
    }
    getGesture() {
      const active = this._peripheral.active;
      if (this._peripheral._activeProtocol === "essential") return "";
      if (!this._hasFreshPrimeControllerReading()) return "";
      return active?._lastControllerGesture || "none";
    }
    setYawFace(args) {
      const face = Cast.toString(args.FACE).trim().toLowerCase();
      if (!["top", "front", "right", "bottom", "back", "left"].includes(face)) {
        return this._rejectOperation(new Error(`Unsupported yaw reference face: ${face}`));
      }
      if (this._peripheral._activeProtocol === "essential") {
        return this._rejectOperation(
          new Error("SPIKE Essential does not provide the SPIKE Prime yaw-face API")
        );
      }
      if (this._peripheral._activeProtocol === "spike3") {
        return this._peripheral
          .sendCommand("scratch.motion_set_yaw_face", {face})
          .then((result) => {
            this._peripheral.active._sensors.angle.yaw = null;
            return result;
          });
      }
      return this._rejectOperation(
        new Error("Changing the yaw reference face is unavailable on this hub connection")
      );
    }

    // Sound
    playHubSound(args) {
      const sound = Cast.toString(args.SOUND);
      if (this._peripheral.protocol === "spike3") {
        return this._rejectOperation(
          new Error(t("controllerHubSoundUnavailable"))
        );
      }
      return this._peripheral.sendPythonCommand(
        `import hub; hub.sound.play("/sounds/${sound}")`
      );
    }
    playBeep(args) {
      const frequency = Cast.toNumber(args.FREQUENCY);
      const duration = Cast.toNumber(args.DURATION);
      const standardCommand = this._peripheral.sendCommand(
        "scratch.sound_beep",
        { frequency, duration, volume: this._peripheral.volume }
      );
      if (this._peripheral.protocol === "spike3") return standardCommand;
      const altCommand = () =>
        this._peripheral.sendPythonCommand(
          `import hub; hub.sound.beep(${frequency}, ${duration}, hub.sound.SOUND_SIN)`
        );
      return standardCommand.catch((error) =>
        this._sendPythonFallback(error, altCommand)
      );
    }
    playNote(args) {
      const note = Cast.toNumber(args.NOTE);
      const secs = Cast.toNumber(args.SECS);
      const freq = Math.round(this._noteToFrequency(note));
      const ms = Math.round(secs * 1000);

      if (this._peripheral.protocol === "spike3") {
        return this._peripheral.sendCommand("scratch.sound_beep", {
          frequency: freq,
          duration: ms,
          volume: this._peripheral.volume,
        });
      }
      // Use the most compatible 3-parameter syntax
      return this._peripheral.sendPythonCommand(
        `import hub; hub.sound.beep(${freq}, ${ms}, hub.sound.SOUND_SIN)`
      );
    }
    playWaveBeep(args) {
      const waveform = Cast.toString(args.WAVEFORM);
      const frequency = Cast.toNumber(args.FREQUENCY);
      const duration = Cast.toNumber(args.DURATION);
      const waveformCode = SoundWaveforms[waveform] || SoundWaveforms.sin;
      if (this._peripheral.protocol === "spike3") {
        return this._peripheral.sendCommand("scratch.sound_wave", {
          frequency,
          duration,
          volume: this._peripheral.volume,
          waveform,
        });
      }
      return this._peripheral.sendPythonCommand(
        `import hub; hub.sound.beep(${frequency}, ${duration}, ${waveformCode})`
      );
    }
    setVolume(args) {
      const volume = Cast.toNumber(args.VOLUME);
      this._peripheral._volume = MathUtil.clamp(volume, 0, 100);
      if (this._peripheral.protocol === "spike3") {
        return this._peripheral.sendCommand("scratch.sound_volume", {
          volume: this._peripheral._volume,
        });
      }
      return this._peripheral.sendPythonCommand(`hub.sound.volume(${volume})`);
    }
    stopSound() {
      return this._peripheral.stopSound();
    }

    // Status & Temperature & Power
    getBatteryLevel() {
      return typeof this._peripheral.battery === "number"
        ? this._peripheral.battery
        : "";
    }
    // The `|| 25` here was reporting room temperature for a hub that had
    // never sent one — a fabricated reading is worse than a blank, because it
    // looks like a measurement. The 3.x device notifications carry no
    // temperature or power channel at all, so on that firmware these are
    // blank rather than plausible.
    getBatteryTemperature() {
      if (this._peripheral.protocol === "spike3") return "";
      return typeof this._peripheral.temperature === "number"
        ? this._peripheral.temperature
        : "";
    }
    getHubTemperature() {
      if (!this._needs("hub-temperature")) return "";
      return typeof this._peripheral.hubTemp === "number"
        ? this._peripheral.hubTemp
        : "";
    }
    getHubCurrent() {
      if (!this._needs("hub-power")) return "";
      return typeof this._peripheral.power.current === "number"
        ? this._peripheral.power.current
        : "";
    }
    getHubVoltage() {
      if (!this._needs("hub-power")) return "";
      return typeof this._peripheral.power.voltage === "number"
        ? this._peripheral.power.voltage
        : "";
    }

    // Timer
    getTimer() {
      return this._peripheral.timer;
    }
    resetTimer() {
      this._peripheral._timer.start = Date.now();
      this._peripheral._timer.current = 0;
    }

    // Sensors
    _hasFreshPortReading(portData, port = portData?.port, measurement = null) {
      return this._hasFreshModeReading(portData, portData?.receivedAt, port, measurement);
    }
    _hasFreshModeReading(portData, receivedAt, port = portData?.port, measurement = null) {
      return this._peripheral.isSensorReadingUsable(port, portData, measurement, receivedAt);
    }
    _forceSensorValue(portData, port) {
      if (
        portData?.type !== "force" ||
        !this._hasFreshPortReading(portData, port, "force") ||
        !Number.isFinite(portData.force) ||
        portData.force < 0 ||
        portData.force > 100
      ) return null;
      return portData.force;
    }
    _compareNumber(actual, operator, threshold) {
      if (!Number.isFinite(actual) || !Number.isFinite(threshold)) return false;
      switch (operator) {
        case "<": return actual < threshold;
        case "=": return actual === threshold;
        case ">": return actual > threshold;
        default: return false;
      }
    }
    getDistance(args) {
      const port = Cast.toString(args.PORT).trim().toUpperCase();
      const portData = this._peripheral.portValues[port];
      if (
        portData?.type === "distance" &&
        typeof portData.distance === "number" &&
        this._hasFreshPortReading(portData, port, "distance")
      ) {
        return portData.distance;
      }
      return "";
    }
    isDistanceCompared(args) {
      const port = Cast.toString(args.PORT).trim().toUpperCase();
      const reading = this._peripheral.portValues[port];
      if (
        reading?.type !== "distance" ||
        !this._hasFreshPortReading(reading, port, "distance") ||
        !Number.isFinite(reading.distance) ||
        reading.distance < 0
      ) return false;
      const actual = this.getDistanceIn({PORT: port, UNIT: args.UNIT});
      const threshold = Cast.toNumber(args.DISTANCE);
      const relation = Cast.toString(args.RELATION).toLowerCase();
      if (!Number.isFinite(actual) || !Number.isFinite(threshold)) return false;
      if (relation === "near") return actual < threshold;
      if (relation === "far") return actual > threshold;
      return false;
    }
    setDistanceLights(args) {
      const port = Cast.toString(args.PORT).trim().toUpperCase();
      const tl = MathUtil.clamp(Cast.toNumber(args.TL), 0, 9);
      const tr = MathUtil.clamp(Cast.toNumber(args.TR), 0, 9);
      const bl = MathUtil.clamp(Cast.toNumber(args.BL), 0, 9);
      const br = MathUtil.clamp(Cast.toNumber(args.BR), 0, 9);
      if (this._peripheral.protocol === "spike3") {
        return this._peripheral.sendCommand("scratch.distance_lights", {
          port,
          pixels: [tl, tr, bl, br].map((value) =>
            Math.round((value / 9) * 100)
          ),
        });
      }
      return this._peripheral.sendPythonCommand(
        `import hub; dist_sensor = hub.port.${port}.device; dist_sensor.mode(5, bytes([${tl}, ${tr}, ${bl}, ${br}]))`
      );
    }
    getColor(args) {
      const port = Cast.toString(args.PORT).trim().toUpperCase();
      const portData = this._peripheral.portValues[port];
      const colorReceivedAt = Object.prototype.hasOwnProperty.call(
        portData || {}, "colorReceivedAt"
      ) ? portData.colorReceivedAt : portData?.receivedAt;
      const freshColor = this._hasFreshModeReading(portData, colorReceivedAt, port, "color");
      if (portData?.type === "color" && freshColor) {
        const color = normalizeSpikeColorId(portData.color);
        return color === null ? "" : color;
      }
      return "";
    }
    getReflection(args) {
      if (!this._needs("reflection")) return "";
      const port = Cast.toString(args.PORT).trim().toUpperCase();
      const portData = this._peripheral.portValues[port];
      return this._hasFreshModeReading(portData, portData?.reflectionReceivedAt, port, "reflection") &&
        typeof portData?.reflection === "number"
        ? portData.reflection
        : "";
    }
    isReflectionCompared(args) {
      const actual = this.getReflection(args);
      if (actual === "") return false;
      return this._compareNumber(
        actual,
        Cast.toString(args.OPERATOR),
        Number(args.THRESHOLD)
      );
    }
    getAmbientLight(args) {
      if (!this._needs("ambient")) return "";
      const port = Cast.toString(args.PORT).trim().toUpperCase();
      const portData = this._peripheral.portValues[port];
      return this._hasFreshPortReading(portData, port, "ambient") &&
        typeof portData?.ambient === "number"
        ? portData.ambient
        : "";
    }
    getColorRGB(args) {
      const port = Cast.toString(args.PORT).trim().toUpperCase();
      const channel = Cast.toString(args.CHANNEL).toLowerCase();
      if (!["red", "green", "blue"].includes(channel)) return "";
      const portData = this._peripheral.portValues[port];
      const colorRawReceivedAt = portData?.colorChannelReceivedAt?.[channel] ??
        (Object.prototype.hasOwnProperty.call(portData || {}, "colorRawReceivedAt")
          ? portData.colorRawReceivedAt
          : portData?.receivedAt);
      const freshRawColor = this._hasFreshModeReading(portData, colorRawReceivedAt, port, "colorRaw");
      return freshRawColor &&
        typeof portData?.[channel] === "number"
        ? portData[channel]
        : "";
    }
    getRawColor255(args) {
      const port = Cast.toString(args.PORT).trim().toUpperCase();
      const channel = Cast.toString(args.CHANNEL).toLowerCase();
      if (!['red', 'green', 'blue'].includes(channel)) return "";
      const portData = this._peripheral.portValues[port];
      const colorRawReceivedAt = portData?.colorChannelReceivedAt?.[channel] ??
        (Object.prototype.hasOwnProperty.call(portData || {}, "colorRawReceivedAt")
          ? portData.colorRawReceivedAt
          : portData?.receivedAt);
      const freshRawColor = this._hasFreshModeReading(portData, colorRawReceivedAt, port, "colorRaw");
      const raw = freshRawColor &&
        typeof portData?.[channel] === "number" ? portData[channel] : "";
      if (raw === "" || !Number.isFinite(Number(raw))) return "";
      return rawColorTo255(Number(raw));
    }
    getForce(args) {
      const port = Cast.toString(args.PORT).trim().toUpperCase();
      const portData = this._peripheral.portValues[port];
      const raw = this._forceSensorValue(portData);
      if (raw === null) return "";
      return Cast.toString(args.UNIT || "%").trim().toLowerCase() === "n"
        ? Number.isFinite(portData.forceNewtons) ? portData.forceNewtons : raw / 10
        : raw;
    }
    isForceSensorPressed(args) {
      const port = Cast.toString(args.PORT).trim().toUpperCase();
      const portData = this._peripheral.portValues[port];
      const force = this._forceSensorValue(portData);
      if (force === null) return false;
      const state = Cast.toString(args.STATE || "pressed").trim().toLowerCase();
      const pressed = typeof portData.pressed === "boolean"
        ? portData.pressed
        : force > 0;
      if (state === "pressed") return pressed;
      if (state === "released") return !pressed;
      if (state === "hard pressed") return force > 8;
      return false;
    }
    whenColor(args) {
      const port = Cast.toString(args.PORT).trim().toUpperCase();
      if (this._peripheral.protocol !== "spike3") return this.isColor(args);
      const portData = this._peripheral.portValues[port];
      const colorReceivedAt = Object.prototype.hasOwnProperty.call(
        portData || {}, "colorReceivedAt"
      ) ? portData.colorReceivedAt : portData?.receivedAt;
      if (!this._hasFreshModeReading(portData, colorReceivedAt, port, "color")) return false;
      const color = normalizeSpikeColorId(args.COLOR);
      if (color === null) return false;
      return this._peripheral._consumeSensorEdge(`color:${port}:${color}`);
    }
    isColor(args) {
      const port = Cast.toString(args.PORT).trim().toUpperCase();
      const expectedColor = normalizeSpikeColorId(args.COLOR);
      if (expectedColor === null) return false;
      const portData = this._peripheral.portValues[port];
      const colorReceivedAt = Object.prototype.hasOwnProperty.call(
        portData || {}, "colorReceivedAt"
      ) ? portData.colorReceivedAt : portData?.receivedAt;
      const freshColor = this._hasFreshModeReading(portData, colorReceivedAt, port, "color");
      if (portData?.type === "color" && freshColor) {
        return normalizeSpikeColorId(portData.color) === expectedColor;
      }
      return false;
    }
    whenForceSensor(args) {
      const port = Cast.toString(args.PORT).trim().toUpperCase();
      const state = Cast.toString(args.STATE);
      const portData = this._peripheral.portValues[port];
      if (this._peripheral.protocol === "spike3") {
        if (!["pressed", "released", "hard pressed"].includes(state))
          return false;
        return this._peripheral._consumeSensorEdge(`force:${port}:${state}`);
      }
      if (portData && portData.type === "force" &&
        this._hasFreshPortReading(portData, port, "force")) {
        switch (state) {
          case "pressed":
            return portData.pressed;
          case "hard pressed":
            return portData.force > 8;
          case "released":
            return !portData.pressed;
        }
      }
      return false;
    }

    // Buttons
    isButtonPressed(args) {
      if (!this._hasFreshPrimeControllerReading()) return false;
      const button = Cast.toString(args.BUTTON).toLowerCase();
      const buttonIndex = { left: 0, center: 1, right: 2 }[button];
      if (buttonIndex !== undefined) {
        const value = this._peripheral._sensors.buttons[buttonIndex];
        if (value !== 0 && value !== 1) return false;
        const state = Cast.toString(args.STATE || "pressed").toLowerCase();
        if (state === "pressed") return value === 1;
        if (state === "released") return value === 0;
        return false;
      }
      return false;
    }
    whenButtonPressed(args) {
      const name = Cast.toString(args.BUTTON).toLowerCase();
      if (this._peripheral.protocol === "spike3") {
        return this._peripheral._consumeSensorEdge(`button:${name}`);
      }
      return this.isButtonPressed(args);
    }

    // File System
    _normalizeLogFilename(value) {
      const filename = Cast.toString(value).trim();
      if (
        !filename ||
        filename.length > 40 ||
        filename === "." ||
        filename === ".." ||
        !/^[a-zA-Z0-9._-]+$/.test(filename)
      ) {
        throw new Error(t("invalidLogFilename"));
      }
      return filename;
    }

    _utf8Chunks(value, maximumBytes = 192) {
      const chunks = [];
      let current = "";
      let currentBytes = 0;
      const encoder = new TextEncoder();
      for (const character of value) {
        const bytes = encoder.encode(character).length;
        if (bytes > maximumBytes) throw new Error(t("fileChunkTooLarge"));
        if (currentBytes + bytes > maximumBytes) {
          chunks.push(current);
          current = "";
          currentBytes = 0;
        }
        current += character;
        currentBytes += bytes;
      }
      if (current || chunks.length === 0) chunks.push(current);
      return chunks;
    }

    _fileService(operation, filename, values = {}) {
      return this._peripheral.sendCommand(`scratch.file_${operation}`, {
        filename,
        ...values,
      });
    }

    writeLogFile(args) {
      const text = Cast.toString(args.TEXT) + "\n";
      if (this._peripheral.protocol !== "spike3") {
        const filename = Cast.toString(args.FILENAME).replace(
          /[^a-zA-Z0-9._-]/g,
          ""
        );
        return this._peripheral.sendPythonCommand(
          `with open(${pyStringLiteral(filename)}, "a") as f: f.write(${pyStringLiteral(text)})`
        );
      }
      let filename;
      let chunks;
      try {
        filename = this._normalizeLogFilename(args.FILENAME);
        chunks = this._utf8Chunks(text);
      } catch (error) {
        return this._rejectOperation(error);
      }
      return chunks
        .reduce(
          (promise, chunk) =>
            promise.then(() =>
              this._fileService("write", filename, { text: chunk })
            ),
          Promise.resolve()
        )
        .catch((error) => {
          this._peripheral.active?._recordCommunicationError?.(error);
          throw error;
        });
    }

    readLogFile(args) {
      if (this._peripheral.protocol !== "spike3") {
        const filename = Cast.toString(args.FILENAME).replace(
          /[^a-zA-Z0-9._-]/g,
          ""
        );
        return this._peripheral.sendPythonCommand(
          `with open(${pyStringLiteral(filename)}, "r") as f: print(f.read())`
        );
      }
      let filename;
      try {
        filename = this._normalizeLogFilename(args.FILENAME);
      } catch (error) {
        return this._rejectOperation(error);
      }
      const readNext = async (offset, parts) => {
        const result = await this._fileService("read", filename, {
          offset,
          limit: 192,
        });
        if (
          !result ||
          result.state !== "read" ||
          typeof result.text !== "string"
        ) {
          throw new Error("Hub returned an invalid log-file response");
        }
        parts.push(result.text);
        if (result.eof) return parts.join("");
        if (
          !Number.isInteger(result.next_offset) ||
          result.next_offset <= offset
        ) {
          throw new Error("Hub log-file read did not advance its byte offset");
        }
        if (result.next_offset > 1048576)
          throw new Error("Log file exceeds the 1 MiB read limit");
        return readNext(result.next_offset, parts);
      };
      return readNext(0, [])
        .then((text) => {
          this._peripheral._replOutput = text;
          return text;
        })
        .catch((error) => {
          this._peripheral.active?._recordCommunicationError?.(error);
          throw error;
        });
    }

    deleteLogFile(args) {
      if (this._peripheral.protocol !== "spike3") {
        const filename = Cast.toString(args.FILENAME).replace(
          /[^a-zA-Z0-9._-]/g,
          ""
        );
        return this._peripheral.sendPythonCommand(
          `import uos; uos.remove(${pyStringLiteral(filename)})`
        );
      }
      let filename;
      try {
        filename = this._normalizeLogFilename(args.FILENAME);
      } catch (error) {
        return this._rejectOperation(error);
      }
      return this._fileService("delete", filename).catch((error) => {
        this._peripheral.active?._recordCommunicationError?.(error);
        throw error;
      });
    }

    listFiles() {
      if (this._peripheral.protocol === "spike3") {
        return this._fileService("list", "logs")
          .then((result) => {
            if (
              !result ||
              result.state !== "listed" ||
              !Array.isArray(result.files)
            ) {
              throw new Error("Hub returned an invalid log-file list");
            }
            const files = result.files.map((path) =>
              path.replace(/^brickwright-log-/, "")
            );
            this._peripheral._replOutput = files.join(", ");
            return files.join(", ");
          })
          .catch((error) => {
            this._peripheral.active?._recordCommunicationError?.(error);
            throw error;
          });
      }
      return this._peripheral.sendReplCommand(
        'import uos; print(", ".join(uos.listdir()))'
      );
    }

    // Python REPL
    runReplCommand(args) {
      const code = Cast.toString(args.CODE);
      return this._peripheral.sendReplCommand(code);
    }
    getReplOutput() {
      return this._peripheral.replOutput || "";
    }
    clearReplOutput() {
      this._peripheral._replOutput = "";
    }
    getReplHistory(args) {
      const index = Cast.toNumber(args.INDEX);
      const history = this._peripheral.replHistory;
      if (index === -1) {
        return history[history.length - 1] || "";
      } else if (index >= 0 && index < history.length) {
        return history[index] || "";
      }
      return "";
    }

    // Advanced Python
    runPythonCommand(args) {
      const code = Cast.toString(args.CODE);
      return this._peripheral.sendPythonCommand(code);
    }
    runHubCommand(args) {
      const code = Cast.toString(args.CODE);
      const pythonCode = `import hub; ${code}`;
      return this._peripheral.sendPythonCommand(pythonCode);
    }
    exitScript() {
      if (this._peripheral.protocol === "spike3")
        return this.stopRunningScript();
      return this._peripheral.sendPythonCommand("raise SystemExit");
    }

    runStartupProbe(args) {
      if (!isStartupProbeDeveloperMode()) {
        return Promise.reject(
          new Error("SPIKE startup probes are available only in developer mode")
        );
      }
      const probeId = Cast.toString(args.PROBE);
      const slot = Cast.toNumber(args.SLOT);
      const probe = SPIKE_STARTUP_PROBES[probeId];
      if (!probe || !Number.isInteger(slot) || slot < 0 || slot > 19) {
        return this._rejectOperation(new Error(t("startupProbeInvalid")));
      }
      if (!this._peripheral.isConnected()) {
        return this._rejectOperation(new Error(t("notConnected")));
      }
      if (this._peripheral.protocol !== "spike3") {
        return this._rejectOperation(new Error(t("controllerUnsupported")));
      }

      return askYesNo(
        t(
          "startupProbeConfirmOverwrite",
          slot,
          probeId,
          t(probe.labelKey),
          probe.fileName
        )
      ).then((confirmed) => {
        if (!confirmed) return undefined;
        return this._peripheral.active
          .runStartupProbe(probeId, slot)
          .then((result) => {
            return result;
          })
          .catch((error) => {
            this._peripheral.active?._recordCommunicationError?.(error);
            throw error;
          });
      });
    }

    // ========================================================================
    // CONNECTION
    //
    // The status button remains the ordinary way to connect. These exist
    // because the four extensions folded in here let a project connect from
    // inside a script, and dropping that would be losing a feature even
    // though the palette looks fuller without it.
    // ========================================================================

    installHubController(args) {
      if (!this._peripheral.isConnected()) {
        return this._rejectOperation(new Error(t("notConnected")));
      }
      if (this._peripheral.active?.standaloneCapable !== true) {
        const error = new Error(t("controllerUnsupported"));
        error.code = "ERR_UNSUPPORTED_HUB_COMMAND";
        return this._rejectOperation(error);
      }
      const slot = Math.trunc(Cast.toNumber(args.SLOT));
      if (slot < 0 || slot > 19) {
        const error = new Error(t("controllerInvalidSlot"));
        error.code = "ERR_CONTROLLER_INVALID_SLOT";
        return this._rejectOperation(error);
      }

      // Resolves only after the controller's hello response verifies readiness.
      return this._peripheral.active
        .installController(slot)
        .catch((error) => {
          this._peripheral.active?._recordCommunicationError?.(error);
          throw error;
        })
        .then((result) => {
          this._writeControllerSlot(slot);
          return result;
        });
    }

    checkHubController() {
      if (!this._peripheral.isConnected()) {
        return this._rejectOperation(new Error(t("notConnected")));
      }
      if (this._peripheral.active?.standaloneCapable !== true) {
        const error = new Error(t("controllerUnsupported"));
        error.code = "ERR_UNSUPPORTED_HUB_COMMAND";
        return this._rejectOperation(error);
      }
      return this._peripheral.active
        .ensureControllerReady(true)
        .catch((error) => {
          this._peripheral.active?._recordCommunicationError?.(error);
          throw error;
        });
    }

    async _prepareControllerAfterScratchConnection(result) {
      const hub = this._peripheral.active;
      if (
        hub &&
        this._peripheral.isConnected() &&
        this._peripheral._activeProtocol === "spike3"
      ) {
        await hub._waitForInfoResponse();
        if (
          this._peripheral.active === hub &&
          this._peripheral.effectiveHubModel === "prime"
        ) {
          await this.prepareInternalControllerForScratch(
            "scratch-connect-block"
          );
        }
      }
      return result;
    }

    connectHub() {
      return this._peripheral
        .scan()
        .then((result) =>
          this._prepareControllerAfterScratchConnection(result)
        );
    }

    connectHubAt(args) {
      this._peripheral.setBridgeURL(Cast.toString(args.URL));
      this._peripheral.setMode("bridge");
      return this._peripheral
        .scan()
        .then((result) =>
          this._prepareControllerAfterScratchConnection(result)
        );
    }

    disconnectHub() {
      this._peripheral.disconnect();
    }

    isConnected() {
      return this._peripheral.isConnected();
    }

    /**
     * What the hub said it is — never a guess from the advertised name, which
     * the user can rename. Empty until the hub has answered.
     */
    getHubType() {
      return this._peripheral.hubDescription;
    }

    getFirmwareVersion() {
      return this._peripheral.firmwareVersion;
    }

    /**
     * The route in use once connected, or the route that would be tried. The
     * difference matters: before connecting, "auto" is a policy; after, it is
     * a fact.
     */
    getConnectionMode() {
      return this._peripheral.resolvedMode || this._peripheral.mode;
    }

    getCommunicationDiagnostics() {
      return JSON.stringify(this._peripheral.getCommunicationDiagnostics());
    }

    openCommunicationDiagnosticsLog() {
      if (typeof document === "undefined" || !document.body) {
        throw new Error(t("diagnosticsDialogUnavailable"));
      }
      if (this._diagnosticsDialog) {
        this._diagnosticsDialog.focus();
        return;
      }

      const diagnosticsJson = this.getCommunicationDiagnostics();
      const formattedJson = JSON.stringify(
        JSON.parse(diagnosticsJson),
        null,
        2
      );
      const overlay = document.createElement("div");
      overlay.setAttribute("role", "dialog");
      overlay.setAttribute("aria-modal", "true");
      overlay.setAttribute("aria-label", t("diagnosticsDialogTitle"));
      overlay.tabIndex = -1;
      Object.assign(overlay.style, {
        alignItems: "center",
        background: "rgba(0, 0, 0, 0.65)",
        boxSizing: "border-box",
        display: "flex",
        inset: "0",
        justifyContent: "center",
        padding: "20px",
        position: "fixed",
        zIndex: "100000",
      });

      const panel = document.createElement("section");
      Object.assign(panel.style, {
        background: "#ffffff",
        border: "1px solid #9ca3af",
        borderRadius: "8px",
        boxSizing: "border-box",
        color: "#111827",
        display: "flex",
        flexDirection: "column",
        gap: "12px",
        height: "min(900px, 90vh)",
        maxWidth: "1000px",
        padding: "16px",
        width: "100%",
      });

      const header = document.createElement("div");
      Object.assign(header.style, {
        alignItems: "center",
        display: "flex",
        flex: "0 0 auto",
        gap: "12px",
        justifyContent: "space-between",
      });

      const title = document.createElement("h2");
      title.textContent = t("diagnosticsDialogTitle");
      Object.assign(title.style, {
        fontSize: "20px",
        margin: "0",
      });

      const makeButton = (label) => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        Object.assign(button.style, {
          background: "#f3f4f6",
          border: "1px solid #9ca3af",
          borderRadius: "4px",
          color: "#111827",
          cursor: "pointer",
          font: "inherit",
          padding: "8px 12px",
        });
        return button;
      };

      const closeButton = makeButton(t("close"));
      closeButton.setAttribute("aria-label", t("close"));

      const textarea = document.createElement("textarea");
      textarea.readOnly = true;
      textarea.spellcheck = false;
      textarea.value = formattedJson;
      textarea.setAttribute("aria-label", t("diagnosticsDialogTitle"));
      Object.assign(textarea.style, {
        backgroundColor: "#f9fafb",
        border: "1px solid #d1d5db",
        borderRadius: "4px",
        boxSizing: "border-box",
        color: "#111827",
        colorScheme: "light",
        flex: "1 1 auto",
        fontFamily: "Consolas, Monaco, monospace",
        fontSize: "13px",
        lineHeight: "1.5",
        minHeight: "0",
        overflow: "auto",
        resize: "vertical",
        scrollbarColor: "#9ca3af #f9fafb",
        scrollbarWidth: "thin",
        whiteSpace: "pre",
        width: "100%",
      });

      const actions = document.createElement("div");
      Object.assign(actions.style, {
        display: "flex",
        flex: "0 0 auto",
        flexWrap: "wrap",
        gap: "8px",
      });
      const copyButton = makeButton(t("diagnosticsCopyJson"));
      const saveButton = makeButton(t("diagnosticsSaveJson"));
      const status = document.createElement("div");
      status.setAttribute("role", "status");
      status.setAttribute("aria-live", "polite");
      Object.assign(status.style, {
        flex: "0 0 auto",
        minHeight: "1.4em",
      });

      const closeDialog = () => {
        if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
        if (this._diagnosticsDialog === overlay) {
          this._diagnosticsDialog = null;
        }
      };

      closeButton.addEventListener("click", closeDialog);
      overlay.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          closeDialog();
        }
      });
      overlay.addEventListener("click", (event) => {
        if (event.target === overlay) closeDialog();
      });
      copyButton.addEventListener("click", async () => {
        const fullJson = textarea.value;
        try {
          if (
            typeof navigator !== "undefined" &&
            navigator.clipboard &&
            typeof navigator.clipboard.writeText === "function"
          ) {
            await navigator.clipboard.writeText(fullJson);
            status.textContent = t("diagnosticsJsonCopied");
            return;
          }
        } catch (error) {
          // The selected textarea remains available for manual copying below.
        }

        textarea.focus();
        textarea.select();
        if (typeof textarea.setSelectionRange === "function") {
          textarea.setSelectionRange(0, fullJson.length);
        }
        let copied = false;
        try {
          copied =
            typeof document.execCommand === "function" &&
            document.execCommand("copy");
        } catch (error) {
          copied = false;
        }
        status.textContent = copied
          ? t("diagnosticsJsonCopied")
          : t("diagnosticsManualCopy");
      });
      saveButton.addEventListener("click", () => {
        let objectUrl = null;
        try {
          const blob = new Blob([textarea.value], {
            type: "application/json;charset=utf-8",
          });
          objectUrl = URL.createObjectURL(blob);
          const download = document.createElement("a");
          download.href = objectUrl;
          download.download = "spikeprime-communication-diagnostics.json";
          download.style.display = "none";
          document.body.appendChild(download);
          download.click();
          document.body.removeChild(download);
          setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
          status.textContent = t("diagnosticsJsonSaved");
        } catch (error) {
          if (objectUrl) URL.revokeObjectURL(objectUrl);
          status.textContent = t("diagnosticsJsonSaveFailed");
        }
      });

      header.appendChild(title);
      header.appendChild(closeButton);
      actions.appendChild(copyButton);
      actions.appendChild(saveButton);
      panel.appendChild(header);
      panel.appendChild(textarea);
      panel.appendChild(actions);
      panel.appendChild(status);
      overlay.appendChild(panel);
      document.body.appendChild(overlay);
      this._diagnosticsDialog = overlay;
      closeButton.focus();
    }

    getCommunicationDiagnosticsSummary() {
      const diagnostics = this._peripheral.getCommunicationDiagnostics();
      const unavailable = t("diag.unavailable");
      const notApplicable = t("diag.notApplicable");
      const notificationStatus = diagnostics.notificationRequest?.status;
      const notificationLabel =
        diagnostics.protocol === "spike3"
          ? t(`diag.notification.${notificationStatus}`)
          : notApplicable;
      const imuReceived = diagnostics.imuReceived === true;
      const angles = diagnostics.angles || {};
      const angleSummary = imuReceived
        ? `${t("diag.pitch")} ${angles.pitch}°, ${t("diag.roll")} ${angles.roll}°, ${t("diag.yaw")} ${angles.yaw}°`
        : unavailable;
      const motorPorts = diagnostics.motorPorts || {};
      const motorSummary = Object.entries(motorPorts)
        .map(
          ([port, values]) =>
            `${port}: ${t("diag.motorPosition")} ${values.relativePosition}°, ${t("diag.motorAbsolutePosition")} ${values.absolutePosition}°, ${t("diag.motorSpeed")} ${values.speed}`
        )
        .join("; ");
      const formatTimestamp = (timestamp) =>
        timestamp === null || timestamp === undefined
          ? unavailable
          : new Date(timestamp).toLocaleString();
      const localizeStage = (stage) =>
        stage ? t(`diag.controllerStage.${stage}`) : unavailable;
      const attempt = diagnostics.controllerInstallAttempt;
      const stopAttempt = diagnostics.lastStopAttempt;
      const lastWrite = diagnostics.lastWrite;
      const lastDisconnect = diagnostics.lastDisconnect;
      const recentEvents = (diagnostics.recentEvents || [])
        .slice(-8)
        .map((event) => {
          const details =
            event.message ||
            event.stage ||
            event.reason ||
            event.action ||
            event.origin ||
            event.messageName ||
            "";
          return `${formatTimestamp(event.timestamp)} ${event.type}${details ? `: ${details}` : ""}`;
        })
        .join("\n");
      const transportError = diagnostics.lastTransportError;
      const transportErrorSummary = transportError
        ? `${transportError.name}: ${transportError.message}${transportError.stack ? `\n${transportError.stack}` : ""}`
        : "";
      return [
        `${t("diag.connection")}: ${diagnostics.connected ? t("diag.connected") : t("diag.disconnected")}`,
        `${t("diag.firmware")}: ${diagnostics.firmwareVersion || diagnostics.lastFirmwareVersion || unavailable}`,
        `${t("diag.notification")}: ${notificationLabel}`,
        `${t("diag.controller")}: ${diagnostics.protocol === "spike3" ? t(`diag.controllerStatus.${diagnostics.controllerStatus || "not-installed"}`) : notApplicable}`,
        `${t("diag.controllerVersion")}: ${diagnostics.controllerVersion || diagnostics.lastKnownControllerVersion || unavailable}`,
        `${t("diag.lastControllerStage")}: ${localizeStage(attempt?.stage)}${attempt?.outcome ? ` (${t(`diag.controllerOutcome.${attempt.outcome}`)})` : ""}`,
        `${t("diag.lastSuccessfulControllerStage")}: ${localizeStage(diagnostics.lastSuccessfulControllerStage?.stage)}`,
        `${t("diag.lastStopAttempt")}: ${stopAttempt ? `${t(`diag.stopOutcome.${stopAttempt.outcome}`)} (slot ${stopAttempt.slot ?? unavailable})` : unavailable}`,
        `${t("diag.lastDisconnectOrigin")}: ${lastDisconnect ? `${t(`diag.disconnectOrigin.${lastDisconnect.origin}`)} (${lastDisconnect.origin}) — ${formatTimestamp(lastDisconnect.timestamp)}` : unavailable}`,
        `${t("diag.lastWrite")}: ${lastWrite ? `${lastWrite.messageName} (0x${lastWrite.messageType.toString(16)}), ${t(`diag.writeStatus.${lastWrite.status}`)}` : unavailable}`,
        `${t("diag.imuCount")}: ${diagnostics.imuNotificationCount ?? notApplicable}`,
        `${t("diag.lastImu")}: ${formatTimestamp(diagnostics.lastImuReceivedAt)}`,
        `${t("diag.angles")}: ${angleSummary}`,
        `${t("diag.motorPorts")}: ${motorSummary || t("diag.noMotorPorts")}`,
        `${t("diag.cobsErrors")}: ${diagnostics.cobsDecodeFailureCount ?? notApplicable}`,
        `${t("diag.unsupportedRecords")}: ${diagnostics.unsupportedRecordCount ?? notApplicable}`,
        `${t("diag.lastConsoleOutput")}: ${diagnostics.recentConsoleOutput || unavailable}`,
        `${t("diag.lastError")}: ${diagnostics.lastCommunicationError ? summarizeCommunicationError(diagnostics.lastCommunicationError) : t("diag.none")}`,
        ...(diagnostics.lastCommunicationError
          ? [
              `${t("diag.technicalDetail")}: ${diagnostics.lastCommunicationError}`,
            ]
          : []),
        ...(transportErrorSummary
          ? [`${t("diag.lastWriteError")}: ${transportErrorSummary}`]
          : []),
        `${t("diag.recentEvents")}:\n${recentEvents || t("diag.none")}`,
      ].join("\n");
    }

    _sendPythonFallback(error, fallbackCommand) {
      if (this._peripheral.protocol === "spike3") {
        throw error;
      }
      return fallbackCommand();
    }

    setConnectionMode(args) {
      this._peripheral.setMode(Cast.toString(args.MODE));
    }

    /**
     * Streaming is the 3.x hub pushing sensor records on an interval. Turning
     * it off freezes the sensor reporters at their last value, which is what
     * `legospikeprimeBLE` offered it for. The 2.x hub streams through its
     * Python sensor loop instead and has no equivalent switch, so this reports
     * unsupported there rather than silently doing nothing.
     */
    enableStreamingMode() {
      if (!this._peripheral.supports("streaming")) return;
      return this._peripheral.active.setDeviceNotifications(true);
    }

    disableStreamingMode() {
      if (!this._peripheral.supports("streaming")) return;
      return this._peripheral.active.setDeviceNotifications(false);
    }

    // ========================================================================
    // MOTORS (blocks carried over from the BLE extensions)
    // ========================================================================

    /**
     * Set the speed and start turning in one step.
     *
     * Native command first, Python second — the same chain every other motor
     * block here uses. On a 3.x hub the native path is the JSON tunnel command
     * both BLE extensions sent; on a 2.x hub it is the JSON-RPC verb; if
     * neither verb is known, the generated MicroPython still works.
     */
    startMotor(args) {
      const ports = this._validatePorts(Cast.toString(args.PORT));
      const speed = MathUtil.clamp(Cast.toNumber(args.SPEED), -100, 100);
      const promises = ports.map((port) => {
        this._peripheral.motorSettings[port].speed = Math.abs(speed);
        return this._peripheral
          .sendCommand("scratch.motor_start", { port: port, speed: speed })
          .catch((error) =>
            this._sendPythonFallback(error, () =>
              this._peripheral.sendPythonCommand(
                `import hub; hub.port.${port}.motor.run_at_speed(${Math.round(speed * 9.3)})`
              )
            )
          );
      });
      return Promise.all(promises).then(() => {});
    }

    /** Start at a bounded unregulated duty cycle through the controller. */
    motorStartPower(args) {
      const ports = this._validatePorts(Cast.toString(args.PORT));
      const power = MathUtil.clamp(Cast.toNumber(args.POWER), -100, 100);
      const dutyCycle = Math.round(power * 100);
      const promises = ports.map((port) =>
        this._peripheral
          .sendCommand("scratch.motor_power", { port, power: dutyCycle })
          .catch((error) =>
            this._sendPythonFallback(error, () =>
              this._peripheral.sendPythonCommand(
                `import hub; hub.port.${port}.motor.pwm(${Math.round(power)})`
              )
            )
          )
      );
      return Promise.all(promises).then(() => {});
    }

    /** Stop with an explicitly named stop action. */
    stopMotor(args) {
      const ports = this._validatePorts(Cast.toString(args.PORT));
      const action = Cast.toString(args.ACTION).trim().toLowerCase();
      const call =
        action === "coast"
          ? "float()"
          : action === "hold"
            ? "hold()"
            : "brake()";
      const promises = ports.map((port) =>
        this._peripheral
          .sendCommand("scratch.motor_stop", { port: port, stop: action })
          .catch((error) =>
            this._sendPythonFallback(error, () =>
              this._peripheral.sendPythonCommand(
                `import hub; hub.port.${port}.motor.pwm(0); hub.port.${port}.motor.${call}`
              )
            )
          )
      );
      return Promise.all(promises).then(() => {});
    }

    /** Steer and set the pair speed together. */
    motorPairMove(args) {
      const steering = MathUtil.clamp(Cast.toNumber(args.STEERING), -100, 100);
      const speed = MathUtil.clamp(Cast.toNumber(args.SPEED), -100, 100);
      if (this._peripheral.protocol === "spike3") {
        return this._peripheral.sendCommand("scratch.motor_pair_move", {
          steering,
          speed,
        });
      }
      const [left, right] = this._peripheral.movementMotors;
      // Steering biases one wheel against the other: at +100 the inner wheel
      // reverses, which is what turns the model on the spot.
      const leftSpeed = Math.round(
        speed * (steering > 0 ? 1 : 1 + steering / 50) * 9.3
      );
      const rightSpeed = Math.round(
        speed * (steering < 0 ? 1 : 1 - steering / 50) * 9.3
      );
      return this._peripheral
        .sendPythonCommand(
          `import hub; hub.port.${left}.motor.run_at_speed(${leftSpeed}); ` +
            `hub.port.${right}.motor.run_at_speed(${rightSpeed})`
        )
        .then(() => {});
    }

    // ========================================================================
    // DISPLAY
    // ========================================================================

    /** One of the hub's built-in images, addressed by number. */
    displayShowImage(args) {
      const image = Math.round(Cast.toNumber(args.IMAGE));
      if (this._peripheral.protocol === "spike3") {
        if (image < 1 || image > 67) {
          return this._rejectOperation(new Error(t("controllerInvalidImage")));
        }
        return this._peripheral.sendCommand("scratch.display_image", {
          image_id: image,
        });
      }
      if (image < 1)
        return this._rejectOperation(new Error(t("controllerInvalidImage")));
      return this._peripheral.sendPythonCommand(
        `import hub; hub.display.show(hub.Image(hub.Image.ALL_IMAGES[${image - 1}]) ` +
          `if ${image} <= len(hub.Image.ALL_IMAGES) else hub.Image.HAPPY)`
      );
    }

    /**
     * One pixel of a 3x3 colour matrix accessory on a port. Not the hub's own
     * 5x5 display — that is setPixel.
     */
    setLightMatrixPixel(args) {
      const port = Cast.toString(args.PORT).trim().toUpperCase();
      const x = Math.round(Cast.toNumber(args.X)) - 1;
      const y = Math.round(Cast.toNumber(args.Y)) - 1;
      if (!this._validatePort(port) || x < 0 || x > 2 || y < 0 || y > 2) {
        return this._rejectOperation(
          new Error(t("controllerInvalidMatrixPixel"))
        );
      }
      const brightness = MathUtil.clamp(
        Math.round(Cast.toNumber(args.BRIGHTNESS)),
        0,
        100
      );
      const index = y * 3 + x;
      const level = Math.round((brightness / 100) * 10);
      if (this._peripheral.protocol === "spike3") {
        return this._peripheral.sendCommand("scratch.matrix3_pixel", {
          port,
          x,
          y,
          intensity: level,
        });
      }
      return this._peripheral.sendPythonCommand(
        `import hub; _m = hub.port.${port}.device; _p = list(_m.get(5) or [0]*9); ` +
          `_p[${index}] = ${level}; _m.mode(5, bytes(_p))`
      );
    }

    // ========================================================================
    // SENSORS
    // ========================================================================

    /** Which face of the hub points up, as a name. */
    getFaceUp() {
      // Only the 3.x IMU record carries a face index. The 2.x REPL reports an
      // orientation state instead, which getOrientation gives; answering
      // "top" here would be inventing one.
      if (!this._needs("face-up")) return "";
      if (!this._hasFreshPrimeImuReading()) return "";
      return this._peripheral.faceUp;
    }

    /**
     * The distance sensor in a unit the project names.
     *
     * The driver holds centimetres (and, on 3.x, the raw millimetres it was
     * given), so every unit here is a conversion of a measured figure rather
     * than a re-reading of the sensor.
     */
    getDistanceIn(args) {
      const port = Cast.toString(args.PORT).trim().toUpperCase();
      const portData = this._peripheral.portValues[port];
      if (
        !portData ||
        portData.type !== "distance" ||
        typeof portData.distance !== "number" ||
        !this._hasFreshPortReading(portData, port, "distance")
      )
        return "";
      const cm = portData.distance;
      switch (Cast.toString(args.UNIT).trim().toLowerCase()) {
        case "mm":
          // Prefer the figure the 3.x hub actually sent over cm*10, so a
          // millimetre reader gets the sensor's own resolution back.
          return portData.distanceMM === undefined
            ? cm * 10
            : portData.distanceMM;
        case "in":
          return cm / 2.54;
        case "%":
          // The SPIKE distance sensor's useful range is 0-200 cm; the percent
          // form is what the official app shows.
          return MathUtil.clamp((cm / 200) * 100, 0, 100);
        default:
          return cm;
      }
    }

    // Utility

    /**
     * What a reporter returns when the connected firmware has no such reading.
     *
     * Empty, not zero. "0 %% reflected light" is a measurement and a learner
     * will act on it; blank is visibly the absence of one. The palette does not
     * hide blocks the hub cannot do — a block set that reshuffles on connect is
     * harder to learn from than one that stays put and explains itself — so
     * this is what "explains itself" amounts to for a reporter.
     *
     * Boolean blocks have no room for a third answer and report false.
     * docs/SPIKE-CONSOLIDATION.md carries the per-firmware table.
     */
    _needs(capability) {
      return this._peripheral.supports(capability);
    }

    _noteToFrequency(note) {
      return Math.pow(2, (note - 69) / 12) * 440;
    }
    /**
     * One motor port, A to F, or "" when the argument names none. A block
     * whose port menu arrives empty (a project that stored the port where the
     * editor does not read it) or holding a reporter's odd value does
     * nothing, as a multi-port block already does with no valid port
     * (_validatePorts), rather than throwing on motorSettings[port].
     */
    _validatePort(value) {
      const port = Cast.toString(value).trim().toUpperCase();
      if (/^[A-F]$/.test(port)) return port;
      console.warn(
        `[SPIKE] no motor port "${Cast.toString(value)}": the block does nothing`
      );
      return "";
    }

    _validatePorts(text) {
      const value = Cast.toString(text).trim().toUpperCase();
      if (!/^[A-F](?:\+?[A-F])*$/.test(value)) {
        console.warn(
          `[SPIKE] invalid motor port selection "${value}": the block does nothing`
        );
        return [];
      }
      const letters = value.replace(/\+/g, "");
      if ([...letters].some((port, index) => port <= letters[index - 1])) {
        console.warn(
          `[SPIKE] non-canonical motor port selection "${value}": the block does nothing`
        );
        return [];
      }
      return [...letters];
    }
  }

  Scratch.extensions.register(new SpikePrimeExtension());
})(Scratch);
