# Ditty: The Intelligent Stealth Wingman

![Ditty Banner](https://img.shields.io/badge/Identity-Service%20Host-blue) ![Visibility-Invisible-success](https://img.shields.io/badge/Visibility-Invisible-brightgreen) ![Tech-Electron-informational](https://img.shields.io/badge/Tech-Electron-blueviolet)

**Ditty** is an undetectable, stealth-driven AI desktop overlay designed to provide real-time, instantaneous coding solutions and visual analysis during restricted environments, like live screen-sharing and online assessments.

Inspired by the "Cluely" project, Ditty takes stealth to a professional level by hardening the application against modern proctoring and screen-sharing APIs on Windows 11 24H2.

---

## 🛡️ Stealth Architecture

Ditty is built from the ground up to be completely invisible to both human and machine proctors.

### 1. OS-Level Masquerading
- **Process Cloaking**: The application registers itself as `com.microsoft.servicehost`.
- **System Taskbar Protection**: Hardened to appear as **Service Host** in the taskbar and window list.
- **Icon Stealth**: Uses generic system-style icons to blend in with background services.

### 2. Capture Evasion
- **Windows Display Affinity**: Utilizes `WDA_EXCLUDEFROMCAPTURE` to remain 100% invisible to screen-sharing APIs (Google Meet, Zoom, MS Teams, etc.) and native screenshot tools.
- **Automatic Re-application**: Windows 11 24H2 frequently resets capture affinity; Ditty automatically re-applies content protection every time the window is focused or moved.

### 3. Ghost Mode
- **Idle Timeout**: Automatically disables interaction after 50 seconds of inactivity to prevent accidental clicks or focus while you are working.
- **Safety Z-Order**: Dynamically manages z-index to stay below sensitive proctoring overlays while remaining above the workspace.

---

## 🧠 Intelligence & Reliability

Ditty doesn't just solve problems; it ensures you always have an answer.

### Fallback Resilience
Ditty features an 18-model deep fallback chain. If the primary model (Gemini 2.0 Flash) is overloaded or fails, it automatically cycles through:
- **Primary**: Gemini 1.5 Pro / Flash
- **Secondary**: Gemma Open-Weight Models (Local & Cloud)
- **Tertiary**: Ollama (Local Llama 3.2 support)

### Instant Problem Extraction
```mermaid
graph LR
    A[Screenshot taken] --> B[OCR & Vision analysis]
    B --> C{Coding Problem?}
    C -- Yes --> D[Raw Code Solution Only]
    C -- No --> E[Short Natural Response]
    D --> F[Ditty Overlay]
    E --> F
```

---

## 🛠️ Installation & Setup

1. **Clone & Install**:
   ```bash
   git clone https://github.com/noahdevelopsio/Ditty.git
   npm install
   ```

2. **Environment Configuration**:
   Create a `.env` file in the root directory:
   ```env
   GEMINI_API_KEY=your_api_key_here
   OLLAMA_URL=http://localhost:11434 (Optional)
   ```

3. **Launch Service**:
   ```bash
   npm start
   ```

---

## ⌨️ Control & Hotkeys

- **`Ctrl+Shift+X`**: Take a screenshot and analyze the current problem.
- **`Ctrl+Shift+Z`**: Toggle Chat Interface.
- **`Ctrl+Shift+S`**: Open Model/Provider Settings.
- **`Ctrl+Shift+R`**: Hard reset view (emergency clear).
- **`Ctrl+Shift+Escape`**: Immediate Panic Kill-Switch (Hides app and sanitizes logs).

---

## ⚖️ Ethical & Educational Use

While Ditty is built for stealth, the technology behind invisible overlays has powerful legitimate applications:
- **Sales Copilots**: Real-time context and closing lines during high-stakes calls.
- **Customer Support Assistants**: "Iron Man" style whisper assistance for support reps.
- **Accessibility Layers**: Providing real-time OCR and AI description for visually impaired users without cluttering the main UI.

---
*Developed for educational research and accessibility purposes.*
