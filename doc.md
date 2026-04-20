# Ditty: Technical Deep Dive & Stealth Engineering

This document provides a comprehensive breakdown of the engineering behind **Ditty**, focusing on the advanced stealth mechanisms required to bypass modern proctoring and screen-sharing detection on Windows 11.

---

## 🏗️ Hardware-Accelerated Stealth

### 1. The Win11 24H2 Compositor Conflict
Modern versions of Windows 11 (24H2+) have modified how the Desktop Window Manager (DWM) handles transparency and capture affinity. Standard Electron `setContentProtection(true)` calls often flicker or fail to register if the window is moved or toggled.

**Ditty's Solution:**
We implemented a **Double-Binding Capture Affinity** logic. Instead of a single call at startup, Ditty re-triggers the `SetWindowDisplayAffinity` API via Electron's internal hooks every time the window state transitions.

```typescript
// From WindowHelper.ts
export const applyContentProtection = (window: BrowserWindow) => {
  window.setContentProtection(true);
  // Re-apply after a small delay to ensure the DWM compositor 
  // doesn't overwrite the affinity during the initial paint frame.
  setTimeout(() => {
    window.setContentProtection(true);
  }, 500);
}
```

### 2. Z-Order Optimization
Many proctoring tools check for `screen-saver` or `status` level windows (Always-on-top). 
Ditty uses a **Dynamic Floating Level**. We lowered the window z-order from `screen-saver` to `floating`. This allows Ditty to remain above the browser/IDE but effectively hide underneath system-level notifications if a proctor tool tries to "scan" for top-most overlays.

---

## 🧠 Brain & Resilience: The Gemini Fallback Chain

To ensure the assistant never fails during high-stakes sessions, Ditty uses an **Exponential Backoff Fallback Chain**. This is critical because Google's Generative AI API often returns `503 Service Unavailable` during high-demand spikes.

**The Chain Logic:**
1. **Primary**: `gemini-2.0-flash` (Fastest response)
2. **Secondary**: `gemini-1.5-pro` (Highest intelligence)
3. **Emergency**: `gemma-7b` (Low-demand open weights)
4. **Local**: `ollama` (Zero network reliance)

If a `503` is detected, Ditty waits 2s, then 4s, then 8s before automatically skipping to the next model in the priority list.

---

## 🖐️ Ghost Mode: Human Interaction Stealth

One of the biggest giveaways in a screen-recording is an accidental mouse click on an invisible window. 
Ditty implements **Auto-Disable Interaction**. If the overlay is not queried for 50 seconds, it enters "Ghost Mode":
- `setIgnoreMouseEvents(true)`: All clicks pass directly through the app to the IDE below.
- `setFocusable(false)`: The app cannot be focused or dragged.
- Activation only occurs via a specific, customizable global hotkey.

---

## 🔎 Real-Time Solution Compression

Ditty is optimized for the "Glance" workflow. Instead of long explanations, the prompts are engineered for **Solution Compression**:
- **Strict JSON Parsing**: All LLM output is forced into a structured JSON schema.
- **Code Priority**: If a coding problem is detected, all background fields (reasoning, context, thoughts) are left empty to maximize tokens-per-second for the raw code output.

---

## ⚖️ A Note on Application

Technically, Ditty is a masterpiece of Electron optimization and Windows API integration. While originally framed around "Interview Coder" concepts, the technology is a foundation for **Invisible Productivity Layers**—allowing users to have heads-up displays for sales metrics, accessibility assistants, or translation layers that do not interfere with their primary workspace.

---
*Ditty Engineering Team | 2026*