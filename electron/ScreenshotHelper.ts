// ScreenshotHelper.ts

import path from "node:path"
import fs from "node:fs"
import os from "node:os"
import { app } from "electron"
import { v4 as uuidv4 } from "uuid"
import screenshot from "screenshot-desktop"
import { logger } from "./StealthLogger"

export class ScreenshotHelper {
  private screenshotQueue: string[] = []
  private extraScreenshotQueue: string[] = []
  private readonly MAX_SCREENSHOTS = 5

  private readonly screenshotDir: string
  private readonly extraScreenshotDir: string

  private view: "queue" | "solutions" = "queue"

  constructor(view: "queue" | "solutions" = "queue") {
    this.view = view

    // STEALTH: Use OS temp directory instead of predictable userData path
    // This makes forensic analysis harder since temp dirs are regularly cleaned
    const tempBase = path.join(os.tmpdir(), `.svc-${process.pid}`)
    this.screenshotDir = path.join(tempBase, "a")
    this.extraScreenshotDir = path.join(tempBase, "b")

    // Create directories if they don't exist
    if (!fs.existsSync(this.screenshotDir)) {
      fs.mkdirSync(this.screenshotDir, { recursive: true })
    }
    if (!fs.existsSync(this.extraScreenshotDir)) {
      fs.mkdirSync(this.extraScreenshotDir, { recursive: true })
    }
  }

  public getView(): "queue" | "solutions" {
    return this.view
  }

  public setView(view: "queue" | "solutions"): void {
    this.view = view
  }

  public getScreenshotQueue(): string[] {
    return this.screenshotQueue
  }

  public getExtraScreenshotQueue(): string[] {
    return this.extraScreenshotQueue
  }

  public clearQueues(): void {
    // Clear screenshotQueue
    this.screenshotQueue.forEach((screenshotPath) => {
      this.secureDelete(screenshotPath)
    })
    this.screenshotQueue = []

    // Clear extraScreenshotQueue
    this.extraScreenshotQueue.forEach((screenshotPath) => {
      this.secureDelete(screenshotPath)
    })
    this.extraScreenshotQueue = []
  }

  public async takeScreenshot(
    hideMainWindow: () => void,
    showMainWindow: () => void
  ): Promise<string> {
    try {
      hideMainWindow()
      
      // Add a small delay to ensure window is hidden
      await new Promise(resolve => setTimeout(resolve, 100))
      
      let screenshotPath = ""

      if (this.view === "queue") {
        screenshotPath = path.join(this.screenshotDir, `${uuidv4()}.png`)
        await screenshot({ filename: screenshotPath })

        this.screenshotQueue.push(screenshotPath)
        if (this.screenshotQueue.length > this.MAX_SCREENSHOTS) {
          const removedPath = this.screenshotQueue.shift()
          if (removedPath) {
            this.secureDelete(removedPath)
          }
        }
      } else {
        screenshotPath = path.join(this.extraScreenshotDir, `${uuidv4()}.png`)
        await screenshot({ filename: screenshotPath })

        this.extraScreenshotQueue.push(screenshotPath)
        if (this.extraScreenshotQueue.length > this.MAX_SCREENSHOTS) {
          const removedPath = this.extraScreenshotQueue.shift()
          if (removedPath) {
            this.secureDelete(removedPath)
          }
        }
      }

      return screenshotPath
    } catch (error) {
      logger.error("Error taking screenshot:", error)
      throw new Error(`Failed to take screenshot: ${error.message}`)
    } finally {
      // Ensure window is always shown again
      showMainWindow()
    }
  }

  public async getImagePreview(filepath: string): Promise<string> {
    try {
      const data = await fs.promises.readFile(filepath)
      return `data:image/png;base64,${data.toString("base64")}`
    } catch (error) {
      logger.error("Error reading image:", error)
      throw error
    }
  }

  public async deleteScreenshot(
    path: string
  ): Promise<{ success: boolean; error?: string }> {
    try {
      this.secureDelete(path)
      if (this.view === "queue") {
        this.screenshotQueue = this.screenshotQueue.filter(
          (filePath) => filePath !== path
        )
      } else {
        this.extraScreenshotQueue = this.extraScreenshotQueue.filter(
          (filePath) => filePath !== path
        )
      }
      return { success: true }
    } catch (error) {
      logger.error("Error deleting file:", error)
      return { success: false, error: error.message }
    }
  }

  // ===== STEALTH: Secure file deletion =====
  // Overwrites file contents with zeros before deleting to prevent forensic recovery
  private secureDelete(filePath: string): void {
    try {
      if (fs.existsSync(filePath)) {
        // Get file size
        const stats = fs.statSync(filePath)
        // Overwrite with zeros
        const fd = fs.openSync(filePath, "w")
        const zeros = Buffer.alloc(stats.size, 0)
        fs.writeSync(fd, zeros)
        fs.closeSync(fd)
        // Now delete
        fs.unlinkSync(filePath)
      }
    } catch (error) {
      // Fallback: try normal delete
      try {
        fs.unlinkSync(filePath)
      } catch (e) {
        logger.error("Failed to delete file:", filePath)
      }
    }
  }

  // ===== STEALTH: Full cleanup on exit =====
  // Securely deletes ALL screenshot files and removes directories
  public cleanupOnExit(): void {
    logger.log("Performing secure cleanup of all screenshot files...")

    // Delete all files in screenshot directory
    this.deleteDirectoryContents(this.screenshotDir)
    // Delete all files in extra screenshot directory
    this.deleteDirectoryContents(this.extraScreenshotDir)

    // Try to remove the directories themselves
    try {
      if (fs.existsSync(this.screenshotDir)) {
        fs.rmSync(this.screenshotDir, { recursive: true, force: true })
      }
      if (fs.existsSync(this.extraScreenshotDir)) {
        fs.rmSync(this.extraScreenshotDir, { recursive: true, force: true })
      }
      // Remove parent temp directory
      const parentDir = path.dirname(this.screenshotDir)
      if (fs.existsSync(parentDir)) {
        fs.rmSync(parentDir, { recursive: true, force: true })
      }
    } catch (error) {
      logger.error("Error removing directories:", error)
    }

    // Clear queues
    this.screenshotQueue = []
    this.extraScreenshotQueue = []

    logger.log("Cleanup complete — all forensic traces removed")
  }

  private deleteDirectoryContents(dirPath: string): void {
    try {
      if (!fs.existsSync(dirPath)) return
      const files = fs.readdirSync(dirPath)
      for (const file of files) {
        const filePath = path.join(dirPath, file)
        const stat = fs.statSync(filePath)
        if (stat.isFile()) {
          this.secureDelete(filePath)
        }
      }
    } catch (error) {
      logger.error("Error cleaning directory:", error)
    }
  }
}
