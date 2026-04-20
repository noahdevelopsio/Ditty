import { globalShortcut, app } from "electron"
import { AppState } from "./main"
import { logger } from "./StealthLogger"

export class ShortcutsHelper {
  private appState: AppState
  private isPanicMode: boolean = false

  constructor(appState: AppState) {
    this.appState = appState
  }

  public registerGlobalShortcuts(): void {
    // STEALTH: Show/center window — same shortcut, less logging
    globalShortcut.register("CommandOrControl+Shift+Space", () => {
      logger.log("Show/Center window shortcut pressed...")
      if (this.isPanicMode) {
        // Recover from panic mode
        this.isPanicMode = false
      }
      this.appState.centerAndShowWindow()
    })

    // STEALTH: Changed from Ctrl+H (conflicts with browser Help) to Ctrl+Shift+X
    globalShortcut.register("CommandOrControl+Shift+X", async () => {
      const mainWindow = this.appState.getMainWindow()
      if (mainWindow) {
        logger.log("Taking screenshot...")
        try {
          const screenshotPath = await this.appState.takeScreenshot()
          const preview = await this.appState.getImagePreview(screenshotPath)
          mainWindow.webContents.send("screenshot-taken", {
            path: screenshotPath,
            preview
          })
        } catch (error) {
          logger.error("Error capturing screenshot:", error)
        }
      }
    })

    // STEALTH: Changed from Ctrl+Enter to Ctrl+Shift+Enter
    globalShortcut.register("CommandOrControl+Shift+Enter", async () => {
      await this.appState.processingHelper.processScreenshots()
    })

    // STEALTH: Changed from Ctrl+R (conflicts with browser Refresh) to Ctrl+Shift+R  
    globalShortcut.register("CommandOrControl+Shift+R", () => {
      logger.log("Reset shortcut pressed. Canceling requests and resetting queues...")

      // Cancel ongoing API requests
      this.appState.processingHelper.cancelOngoingRequests()

      // Clear both screenshot queues
      this.appState.clearQueues()

      logger.log("Cleared queues.")

      // Update the view state to 'queue'
      this.appState.setView("queue")

      // Notify renderer process to switch view to 'queue'
      const mainWindow = this.appState.getMainWindow()
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("reset-view")
      }
    })

    // STEALTH: Window movement with Shift modifier — Ctrl+Shift+Arrow
    // This avoids hijacking common OS/browser shortcuts
    globalShortcut.register("CommandOrControl+Shift+Left", () => {
      logger.log("Moving window left.")
      this.appState.moveWindowLeft()
    })

    globalShortcut.register("CommandOrControl+Shift+Right", () => {
      logger.log("Moving window right.")
      this.appState.moveWindowRight()
    })

    globalShortcut.register("CommandOrControl+Shift+Down", () => {
      logger.log("Moving window down.")
      this.appState.moveWindowDown()
    })

    globalShortcut.register("CommandOrControl+Shift+Up", () => {
      logger.log("Moving window up.")
      this.appState.moveWindowUp()
    })

    // STEALTH: Toggle visibility — changed from Ctrl+B to Ctrl+Shift+B
    globalShortcut.register("CommandOrControl+Shift+B", () => {
      this.appState.toggleMainWindow()
      const mainWindow = this.appState.getMainWindow()
      if (mainWindow && this.appState.isVisible()) {
        // Enable interaction when showing
        this.appState.enableInteraction()
      }
    })

    // ===== STEALTH: PANIC KEY =====
    // Ctrl+Shift+Escape — INSTANT kill switch
    // Immediately hides window, clears all screenshots, suppresses processing
    globalShortcut.register("CommandOrControl+Shift+Escape", () => {
      logger.log("PANIC KEY ACTIVATED")
      this.isPanicMode = true

      // 1. Immediately hide the window
      this.appState.hideMainWindow()
      this.appState.disableInteraction()

      // 2. Cancel any ongoing AI processing
      this.appState.processingHelper.cancelOngoingRequests()

      // 3. Clear all screenshot queues and files
      this.appState.clearQueues()

      // 4. Secure cleanup of screenshot directories
      this.appState.getScreenshotHelper().cleanupOnExit()

      // 5. Reset view state
      this.appState.setView("queue")
      const mainWindow = this.appState.getMainWindow()
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("reset-view")
      }

      logger.log("Panic cleanup complete — app is invisible")
    })

    // ===== STEALTH: Wake-up interaction shortcut =====
    // Ctrl+Shift+A — enable interaction (exit ghost mode)
    globalShortcut.register("CommandOrControl+Shift+A", () => {
      if (this.appState.isVisible()) {
        this.appState.enableInteraction()
        logger.log("Interaction re-enabled via shortcut")
      }
    })

    // Unregister shortcuts when quitting
    app.on("will-quit", () => {
      globalShortcut.unregisterAll()
    })
  }
}
