
import { BrowserWindow, screen } from "electron"
import { AppState } from "main"
import path from "node:path"
import { logger } from "./StealthLogger"

const isDev = process.env.NODE_ENV === "development"

const startUrl = isDev
  ? "http://localhost:5180"
  : `file://${path.join(__dirname, "../dist/index.html")}`

export class WindowHelper {
  private mainWindow: BrowserWindow | null = null
  private isWindowVisible: boolean = false
  private windowPosition: { x: number; y: number } | null = null
  private windowSize: { width: number; height: number } | null = null
  private appState: AppState

  // Initialize with explicit number type and 0 value
  private screenWidth: number = 0
  private screenHeight: number = 0
  private step: number = 0
  private currentX: number = 0
  private currentY: number = 0
  private interactionTimeout: ReturnType<typeof setTimeout> | null = null
  private isInteractionEnabled: boolean = false
  private readonly IDLE_TIMEOUT_MS = 50000 // 50 seconds idle → ghost mode

  constructor(appState: AppState) {
    this.appState = appState
  }

  public setWindowDimensions(width: number, height: number): void {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) return

    // Get current window position
    const [currentX, currentY] = this.mainWindow.getPosition()

    // Get screen dimensions
    const primaryDisplay = screen.getPrimaryDisplay()
    const workArea = primaryDisplay.workAreaSize

    // Use 75% width if debugging has occurred, otherwise use 60%
    const maxAllowedWidth = Math.floor(
      workArea.width * (this.appState.getHasDebugged() ? 0.75 : 0.5)
    )

    // Ensure width doesn't exceed max allowed width and height is reasonable
    const newWidth = Math.min(width + 32, maxAllowedWidth)
    const newHeight = Math.ceil(height)

    // Center the window horizontally if it would go off screen
    const maxX = workArea.width - newWidth
    const newX = Math.min(Math.max(currentX, 0), maxX)

    // Update window bounds
    this.mainWindow.setBounds({
      x: newX,
      y: currentY,
      width: newWidth,
      height: newHeight
    })

    // Update internal state
    this.windowPosition = { x: newX, y: currentY }
    this.windowSize = { width: newWidth, height: newHeight }
    this.currentX = newX
  }

  public createWindow(): void {
    if (this.mainWindow !== null) return

    const primaryDisplay = screen.getPrimaryDisplay()
    const workArea = primaryDisplay.workAreaSize
    this.screenWidth = workArea.width
    this.screenHeight = workArea.height


    const windowSettings: Electron.BrowserWindowConstructorOptions = {
      width: 400,
      height: 600,
      minWidth: 300,
      minHeight: 200,
      webPreferences: {
        nodeIntegration: true,
        contextIsolation: true,
        preload: path.join(__dirname, "preload.js")
      },
      show: false,
      alwaysOnTop: true,
      frame: false,
      transparent: true,
      fullscreenable: false,
      hasShadow: false,
      backgroundColor: "#00000000",
      focusable: false, // STEALTH: Start unfocusable — invisible to Alt+Tab
      resizable: true,
      movable: true,
      skipTaskbar: true,   // STEALTH: Never show in taskbar
      title: "",           // STEALTH: Empty title prevents window enumeration
      x: 100,
      y: 100
    }

    this.mainWindow = new BrowserWindow(windowSettings)
    // this.mainWindow.webContents.openDevTools()

    // STEALTH: Apply content protection immediately after window creation
    this.applyContentProtection()

    if (process.platform === "darwin") {
      this.mainWindow.setVisibleOnAllWorkspaces(true, {
        visibleOnFullScreen: true
      })
      this.mainWindow.setHiddenInMissionControl(true)
      this.mainWindow.setAlwaysOnTop(true, "floating")
    }
    if (process.platform === "linux") {
      if (this.mainWindow.setHasShadow) {
        this.mainWindow.setHasShadow(false)
      }
      this.mainWindow.setFocusable(false)
    }
    if (process.platform === "win32") {
      // STEALTH: Use floating level on Windows — screen-saver level interferes
      // with SetWindowDisplayAffinity(WDA_EXCLUDEFROMCAPTURE) on Win11 24H2
      this.mainWindow.setAlwaysOnTop(true, "floating")
    }
    this.mainWindow.setSkipTaskbar(true)
    // STEALTH: Start click-through — window is invisible to mouse event detectors
    this.mainWindow.setIgnoreMouseEvents(true, { forward: true })

    this.mainWindow.loadURL(startUrl).catch((err) => {
      logger.error("Failed to load URL:", err)
    })

    // Show window after loading URL and center it
    this.mainWindow.once('ready-to-show', () => {
      if (this.mainWindow) {
        this.centerWindow()
        this.mainWindow.show()
        // STEALTH CRITICAL: Re-apply content protection AFTER show() —
        // Windows 11 DWM compositor can reset SetWindowDisplayAffinity
        // when the window transitions from hidden to visible.
        this.applyContentProtection()
        this.enableInteraction()
        this.mainWindow.setAlwaysOnTop(true, "floating")
        logger.log("Window is now visible and centered")
      }
    })

    const bounds = this.mainWindow.getBounds()
    this.windowPosition = { x: bounds.x, y: bounds.y }
    this.windowSize = { width: bounds.width, height: bounds.height }
    this.currentX = bounds.x
    this.currentY = bounds.y

    this.setupWindowListeners()
    this.isWindowVisible = true
  }

  private setupWindowListeners(): void {
    if (!this.mainWindow) return

    this.mainWindow.on("move", () => {
      if (this.mainWindow) {
        const bounds = this.mainWindow.getBounds()
        this.windowPosition = { x: bounds.x, y: bounds.y }
        this.currentX = bounds.x
        this.currentY = bounds.y
      }
    })

    this.mainWindow.on("resize", () => {
      if (this.mainWindow) {
        const bounds = this.mainWindow.getBounds()
        this.windowSize = { width: bounds.width, height: bounds.height }
      }
    })

    this.mainWindow.on("closed", () => {
      this.mainWindow = null
      this.isWindowVisible = false
      this.windowPosition = null
      this.windowSize = null
    })
  }

  public getMainWindow(): BrowserWindow | null {
    return this.mainWindow
  }

  public isVisible(): boolean {
    return this.isWindowVisible
  }

  public hideMainWindow(): void {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) {
      logger.warn("Main window does not exist or is destroyed.")
      return
    }

    const bounds = this.mainWindow.getBounds()
    this.windowPosition = { x: bounds.x, y: bounds.y }
    this.windowSize = { width: bounds.width, height: bounds.height }
    this.mainWindow.hide()
    this.isWindowVisible = false
  }

  public showMainWindow(): void {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) {
      logger.warn("Main window does not exist or is destroyed.")
      return
    }

    if (this.windowPosition && this.windowSize) {
      this.mainWindow.setBounds({
        x: this.windowPosition.x,
        y: this.windowPosition.y,
        width: this.windowSize.width,
        height: this.windowSize.height
      })
    }

    this.mainWindow.showInactive()
    // STEALTH CRITICAL: Re-apply after every show — DWM can reset it on Win11
    this.applyContentProtection()
    this.isWindowVisible = true
  }

  public toggleMainWindow(): void {
    if (this.isWindowVisible) {
      this.hideMainWindow()
    } else {
      this.showMainWindow()
    }
  }

  private centerWindow(): void {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) {
      return
    }

    const primaryDisplay = screen.getPrimaryDisplay()
    const workArea = primaryDisplay.workAreaSize

    // Get current window size or use defaults
    const windowBounds = this.mainWindow.getBounds()
    const windowWidth = windowBounds.width || 400
    const windowHeight = windowBounds.height || 600

    // Calculate center position
    const centerX = Math.floor((workArea.width - windowWidth) / 2)
    const centerY = Math.floor((workArea.height - windowHeight) / 2)

    // Set window position
    this.mainWindow.setBounds({
      x: centerX,
      y: centerY,
      width: windowWidth,
      height: windowHeight
    })

    // Update internal state
    this.windowPosition = { x: centerX, y: centerY }
    this.windowSize = { width: windowWidth, height: windowHeight }
    this.currentX = centerX
    this.currentY = centerY
  }

  public centerAndShowWindow(): void {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) {
      logger.warn("Main window does not exist or is destroyed.")
      return
    }

    this.centerWindow()
    this.mainWindow.show()
    // STEALTH CRITICAL: Re-apply after every show — DWM can reset it on Win11
    this.applyContentProtection()
    this.enableInteraction()
    this.mainWindow.setAlwaysOnTop(true, "floating")
    this.isWindowVisible = true

    logger.log(`Window centered and shown`)
  }

  // STEALTH: Central method to apply and re-apply content protection.
  // Must be called after every show() because Windows 11 DWM resets
  // SetWindowDisplayAffinity(WDA_EXCLUDEFROMCAPTURE) on window state transitions.
  private applyContentProtection(): void {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) return
    this.mainWindow.setContentProtection(true)
    // Double-call with a short delay — Win11 24H2 compositor sometimes needs
    // a second application after the first render frame is committed.
    setTimeout(() => {
      if (this.mainWindow && !this.mainWindow.isDestroyed()) {
        this.mainWindow.setContentProtection(true)
      }
    }, 500)
  }

  // ===== STEALTH: Dynamic Focus Management =====
  // These methods toggle the window between "ghost mode" (click-through, unfocusable)
  // and "interactive mode" (normal behavior). Ghost mode makes the window
  // completely invisible to the OS — it doesn't appear in Alt+Tab, window pickers,
  // or screen share selection dialogs.

  public enableInteraction(): void {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) return
    if (this.isInteractionEnabled) {
      // Reset the idle timer
      this.resetIdleTimeout()
      return
    }

    this.mainWindow.setIgnoreMouseEvents(false)
    this.mainWindow.setFocusable(true)
    this.mainWindow.focus()
    this.isInteractionEnabled = true
    logger.log("Interaction enabled")

    // Start idle timer — auto-disable after IDLE_TIMEOUT_MS
    this.resetIdleTimeout()
  }

  public disableInteraction(): void {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) return
    if (!this.isInteractionEnabled) return

    this.mainWindow.setIgnoreMouseEvents(true, { forward: true })
    this.mainWindow.setFocusable(false)
    this.isInteractionEnabled = false
    this.clearIdleTimeout()
    logger.log("Interaction disabled — ghost mode active")
  }

  private resetIdleTimeout(): void {
    this.clearIdleTimeout()
    this.interactionTimeout = setTimeout(() => {
      this.disableInteraction()
    }, this.IDLE_TIMEOUT_MS)
  }

  private clearIdleTimeout(): void {
    if (this.interactionTimeout) {
      clearTimeout(this.interactionTimeout)
      this.interactionTimeout = null
    }
  }

  // New methods for window movement
  public moveWindowRight(): void {
    if (!this.mainWindow) return

    const windowWidth = this.windowSize?.width || 0
    const halfWidth = windowWidth / 2

    // Ensure currentX and currentY are numbers
    this.currentX = Number(this.currentX) || 0
    this.currentY = Number(this.currentY) || 0

    this.currentX = Math.min(
      this.screenWidth - halfWidth,
      this.currentX + this.step
    )
    this.mainWindow.setPosition(
      Math.round(this.currentX),
      Math.round(this.currentY)
    )
  }

  public moveWindowLeft(): void {
    if (!this.mainWindow) return

    const windowWidth = this.windowSize?.width || 0
    const halfWidth = windowWidth / 2

    // Ensure currentX and currentY are numbers
    this.currentX = Number(this.currentX) || 0
    this.currentY = Number(this.currentY) || 0

    this.currentX = Math.max(-halfWidth, this.currentX - this.step)
    this.mainWindow.setPosition(
      Math.round(this.currentX),
      Math.round(this.currentY)
    )
  }

  public moveWindowDown(): void {
    if (!this.mainWindow) return

    const windowHeight = this.windowSize?.height || 0
    const halfHeight = windowHeight / 2

    // Ensure currentX and currentY are numbers
    this.currentX = Number(this.currentX) || 0
    this.currentY = Number(this.currentY) || 0

    this.currentY = Math.min(
      this.screenHeight - halfHeight,
      this.currentY + this.step
    )
    this.mainWindow.setPosition(
      Math.round(this.currentX),
      Math.round(this.currentY)
    )
  }

  public moveWindowUp(): void {
    if (!this.mainWindow) return

    const windowHeight = this.windowSize?.height || 0
    const halfHeight = windowHeight / 2

    // Ensure currentX and currentY are numbers
    this.currentX = Number(this.currentX) || 0
    this.currentY = Number(this.currentY) || 0

    this.currentY = Math.max(-halfHeight, this.currentY - this.step)
    this.mainWindow.setPosition(
      Math.round(this.currentX),
      Math.round(this.currentY)
    )
  }
}
