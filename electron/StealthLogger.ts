// StealthLogger.ts — Silent-by-default logger for stealth mode
// When STEALTH_MODE is enabled, ALL console output is suppressed
// to prevent proctoring tools from capturing identifiable log strings.

const STEALTH_MODE = process.env.NODE_ENV !== "development"

class StealthLoggerClass {
  private enabled: boolean

  constructor() {
    // In production (stealth mode), logging is completely disabled
    // In development mode, logging works normally
    this.enabled = !STEALTH_MODE
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled
  }

  public isEnabled(): boolean {
    return this.enabled
  }

  public log(...args: any[]): void {
    if (this.enabled) {
      console.log(...args)
    }
  }

  public error(...args: any[]): void {
    if (this.enabled) {
      console.error(...args)
    }
  }

  public warn(...args: any[]): void {
    if (this.enabled) {
      console.warn(...args)
    }
  }

  public info(...args: any[]): void {
    if (this.enabled) {
      console.info(...args)
    }
  }

  public debug(...args: any[]): void {
    if (this.enabled) {
      console.debug(...args)
    }
  }
}

// Singleton export
export const logger = new StealthLoggerClass()
