# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

A single-file Tampermonkey userscript that adds a floating timestamp panel to YouTube watch and live pages. There is no build step, package manager, linter or test suite. The `.user.js` file is both the source and what gets installed.

The version lives in the `@version` header, which Tampermonkey uses to detect updates. The filename ends with the same version, so rename the file when bumping it. Keep `@name` free of version numbers: Tampermonkey identifies the script by it.

## Commands

The filename contains spaces, so quote it:

```sh
node --check "YouTube Live Timestamp Pro-9.2.0.user.js"   # syntax check
```

To try a change for real, paste the script into Tampermonkey and open a YouTube video. For panel UI logic, the script also runs on a blank page in headless Chrome if `GM_getValue`, `GM_setValue` and `unsafeWindow` are stubbed on `window` first. That does not cover YouTube's CSP, Trusted Types or Firefox behaviour.

## Architecture

Everything is in one IIFE: guards (iframe, duplicate instance) → `waitForBody` → `mainInit`, which builds the DOM, then defines state and functions, then starts observers and timers.

- **State:** `timestamps` is an array of `{time, desc}` with `time` as a display string, stored through `GM_setValue` under `savedTimestamps_<videoId>`. After changing it, call `sortAndSaveTimestamps()` and then `refreshList()`. List rows are rebuilt each time and refer to entries by array index (`data-index`), with clicks delegated from the list.
- **SPA navigation:** YouTube doesn't reload between videos. A body `MutationObserver` watches `location.href` and calls `initializeOrReinitialize()`, which loads the new video's timestamps and restarts the timer. A separate interval re-inserts the panel if YouTube removes it.
- **Quick Texts:** `QUICK_TEXTS` holds ready-made Turkish chat messages, copied on click. `QUICK_TEXT_PREFIX` is added to each one, and YouTube live chat's 200-character limit includes that prefix.
- **Panel sizing:** opening Quick Texts raises the container's `min-height`, so the resize handler reads the computed minimum. Don't hardcode it.

## Constraints

- **Styles are inline, set from JS** (`style.cssText`), not `GM_addStyle` or a stylesheet, because of CSP problems on Firefox. Hover effects therefore use mouse listeners.
- **Don't use `innerHTML`.** Trusted Types blocks it; use `createElement` and `textContent`.
- **Read the video through `pageDoc` and `getVideoCurrentTime()`.** Firefox's Xray wrappers can make `currentTime` read as 0 through the sandboxed `document`.
- **Text inputs must stop `keydown` and `keyup` propagation**, or typing triggers YouTube's shortcuts.
- **Use `setInterval` for the timer, not `requestAnimationFrame`**, which is throttled in background tabs.
- The code is written in ES5 style (`var`, `function`); match it.
