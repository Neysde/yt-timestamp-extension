// ==UserScript==
// @name         YouTube Live Timestamp Pro (Patched v8.5.0)
// @namespace    http://tampermonkey.net/
// @version      9.2.0
// @description  Reliable live timer & flexible MM:SS time editing. Professional timestamp manager for live streams with one-click copy.
// @match        https://www.youtube.com/watch*
// @match        https://www.youtube.com/live/*
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        unsafeWindow
// @run-at       document-idle
// ==/UserScript==

(function() {
    'use strict';

    // --- Debug logging prefix ---
    var LOG_PREFIX = '[TimestampPro]';
    console.log(LOG_PREFIX, 'Script loaded, starting execution...');

    // --- Prevent script from running in iframes & multiple instances ---
    if (window.self !== window.top) {
        console.log(LOG_PREFIX, 'Running in iframe, aborting.');
        return;
    }
    if (document.getElementById('timestampContainerGlobalMarker')) {
        console.log(LOG_PREFIX, 'Already initialized (marker found), aborting.');
        return;
    }

    console.log(LOG_PREFIX, 'Passed guard checks, waiting for body...');

    // --- Wait for document.body to be available (Firefox can fire document-idle early) ---
    function waitForBody(callback) {
        if (document.body) {
            console.log(LOG_PREFIX, 'document.body is available.');
            callback();
            return;
        }
        console.log(LOG_PREFIX, 'document.body not available, waiting...');
        var bodyObserver = new MutationObserver(function() {
            if (document.body) {
                bodyObserver.disconnect();
                console.log(LOG_PREFIX, 'document.body became available.');
                callback();
            }
        });
        bodyObserver.observe(document.documentElement, { childList: true });
        // Fallback: also try polling in case MutationObserver misses it
        var pollId = setInterval(function() {
            if (document.body) {
                clearInterval(pollId);
                bodyObserver.disconnect();
                callback();
            }
        }, 200);
    }

    waitForBody(mainInit);

    function mainInit() {
        console.log(LOG_PREFIX, 'mainInit() called.');

        // --- Global marker to prevent duplicate instances ---
        if (document.getElementById('timestampContainerGlobalMarker')) {
            console.log(LOG_PREFIX, 'Marker already exists in mainInit, aborting duplicate.');
            return;
        }
        var globalMarker = document.createElement('div');
        globalMarker.id = 'timestampContainerGlobalMarker';
        globalMarker.style.display = 'none';
        document.body.appendChild(globalMarker);

        // --- Quick Texts: ready-made chat messages ---
        // The megaphone emoji + space is added automatically to every text.
        // YouTube live chat allows at most 200 characters per message, prefix included.
        var QUICK_TEXT_PREFIX = '\uD83D\uDCE3 '; // 📣 + space
        var QUICK_TEXTS = [
            'İlan paylaşmak veya soru sormak için formu doldurabilirsiniz: https://forms.gle/cMPQVqLyFYM4rENp9',
            'İlanınız hemen incelensin sorunuz hemen cevaplansın isterseniz 2000TL ve üzeri superchatler ile ilanlarınızı gönderebilirsiniz. İlanınızı form ile veya \'123x45x67\' formatında burada paylaşabilrsinz',
            'Bu yayınlarda ücretsiz ilan göndermek için E39 M5 veya F-Type seviyesinden üye olabilirsiniz. Aynı zamanda katıl özel tüm içeriklere de erişebileceksiniz.',
            'Kanala katılmak ve üyelere özel videoları izlemek için: https://www.youtube.com/andmcetin/join',
            'E39 M5 ve F-Type kanal üyeleri, kanalın GÖNDERİLER kısmında paylaşılan form aracılığıyla ücretsiz ilan gönderebilir/soru sorabilirler. Katılmak için: https://www.youtube.com/andmcetin/join',
            'Selamlar, son değişiklik ile superchatlere 2000 TL limit geldi. Desteğinizi 2000 TL\'ye tamamlarsanız öncelikli listeye alabilirim.'
        ].map(function(text) { return QUICK_TEXT_PREFIX + text; });

        // =====================================================
        // ALL STYLES ARE APPLIED INLINE VIA JAVASCRIPT.
        // This avoids CSP issues with GM_addStyle on Firefox.
        // =====================================================

        // --- Container & UI Elements Setup ---
        var container = document.createElement('div');
        container.id = 'timestampContainer';

        // Critical inline styles — CSP cannot block element.style
        container.style.cssText = [
            'position: fixed',
            'top: 70px',
            'left: 20px',
            'z-index: 2147483647',
            'background: rgba(0, 0, 0, 0.97)',
            'color: #00ff00',
            'padding: 0',
            'border-radius: 6px',
            'width: 380px',
            'box-sizing: border-box',
            'min-width: 300px',
            'min-height: 250px',
            'max-height: 90vh',
            'overflow: hidden',
            'display: flex',
            'flex-direction: column',
            'pointer-events: all',
            'isolation: isolate',
            'box-shadow: 0 0 15px rgba(0,0,0,0.7)',
            'border: 1px solid rgba(0, 255, 0, 0.33)',
            'font-family: Arial, sans-serif',
            'font-size: 14px',
            'line-height: 1.4',
            'opacity: 1',
            'visibility: visible'
        ].join(' !important; ') + ' !important;';

        // --- Drag handle / title bar ---
        var dragHandle = document.createElement('div');
        dragHandle.id = 'timestampDragHandle';
        dragHandle.style.cssText = [
            'cursor: move',
            'background: linear-gradient(180deg, rgba(0,255,0,0.15) 0%, rgba(0,255,0,0.05) 100%)',
            'padding: 6px 12px',
            'display: flex',
            'align-items: center',
            'justify-content: space-between',
            'flex-shrink: 0',
            'border-bottom: 1px solid rgba(0,255,0,0.2)',
            'user-select: none',
            '-moz-user-select: none',
            'border-radius: 6px 6px 0 0'
        ].join('; ') + ';';
        var dragTitle = document.createElement('span');
        dragTitle.textContent = 'Timestamp';
        dragTitle.style.cssText = 'font-size: 12px; color: #00ff00; opacity: 0.7; font-weight: bold; letter-spacing: 0.5px;';
        var dragDots = document.createElement('span');
        dragDots.textContent = '\u2630'; // ☰ hamburger icon for visual drag affordance
        dragDots.style.cssText = 'font-size: 14px; color: #00ff00; opacity: 0.4;';
        dragHandle.appendChild(dragTitle);
        dragHandle.appendChild(dragDots);

        // --- Content wrapper (holds all content with padding) ---
        var contentWrapper = document.createElement('div');
        contentWrapper.style.cssText = [
            'padding: 12px 15px 15px 15px',
            'display: flex',
            'flex-direction: column',
            'flex: 1',
            'overflow: hidden',
            'min-height: 0'
        ].join('; ') + ';';

        // --- Build inner HTML structure ---
        // Timer display
        var timerDisplay = document.createElement('div');
        timerDisplay.id = 'preciseLiveTimer';
        timerDisplay.textContent = 'Elapsed: 00:00:00';
        timerDisplay.style.cssText = [
            "font-family: 'Courier New', monospace",
            'font-size: 22px',
            'margin-bottom: 12px',
            'letter-spacing: 1px',
            'text-align: center',
            'flex-shrink: 0',
            'color: #00ff00'
        ].join('; ') + ';';

        // Controls container
        var controlsDiv = document.createElement('div');
        controlsDiv.id = 'timestampControls';
        controlsDiv.style.cssText = 'display: flex; gap: 8px; margin-bottom: 12px; flex-shrink: 0; min-width: 0; align-items: stretch;';

        // Description input
        var descriptionInput = document.createElement('input');
        descriptionInput.type = 'text';
        descriptionInput.id = 'descriptionInput';
        descriptionInput.placeholder = 'Add description...';
        descriptionInput.style.cssText = [
            'flex: 2',
            'min-width: 0',
            'background: #111',
            'border: 1px solid #00ff00',
            'color: #00ff00',
            'padding: 8px',
            'font-size: 14px',
            'border-radius: 3px',
            'outline: none',
            'font-family: Arial, sans-serif',
            'box-sizing: border-box'
        ].join('; ') + ';';

        // Save button
        var saveButton = document.createElement('button');
        saveButton.id = 'saveTimestamp';
        saveButton.textContent = 'Add Timestamp';
        saveButton.style.cssText = [
            'flex: 1',
            'background: #00ff00',
            'color: #000',
            'border: none',
            'padding: 8px 4px',
            'cursor: pointer',
            'font-weight: bold',
            'border-radius: 3px',
            'transition: all 0.2s',
            'font-family: Arial, sans-serif',
            'font-size: 13px',
            'white-space: nowrap',
            'box-sizing: border-box',
            'text-align: center'
        ].join('; ') + ';';

        // Copy all button
        var copyAllButton = document.createElement('button');
        copyAllButton.id = 'copyAllTimestamps';
        copyAllButton.title = 'Copy all timestamps to clipboard';
        copyAllButton.textContent = 'Copy All';
        copyAllButton.style.cssText = [
            'flex: 1',
            'background: #00aaff',
            'color: #000',
            'border: none',
            'padding: 8px 4px',
            'cursor: pointer',
            'font-weight: bold',
            'border-radius: 3px',
            'transition: all 0.2s',
            'font-family: Arial, sans-serif',
            'font-size: 13px',
            'white-space: nowrap',
            'box-sizing: border-box',
            'text-align: center'
        ].join('; ') + ';';

        // Quick Texts section (collapsible list of ready-made messages)
        var quickSection = document.createElement('div');
        quickSection.id = 'quickTextsSection';
        quickSection.style.cssText = 'display: flex; flex-direction: column; flex: 0 1 auto; min-height: 28px;';

        var quickToggle = document.createElement('button');
        quickToggle.id = 'quickTextsToggle';
        quickToggle.title = 'Show/hide ready-made messages';
        quickToggle.style.cssText = [
            'display: flex',
            'align-items: center',
            'justify-content: space-between',
            'width: 100%',
            'height: 28px',
            'flex-shrink: 0',
            'background: rgba(0,255,0,0.08)',
            'color: #00ff00',
            'border: 1px solid rgba(0,255,0,0.2)',
            'padding: 0 8px',
            'cursor: pointer',
            'font-weight: bold',
            'border-radius: 3px',
            'transition: all 0.2s',
            'font-family: Arial, sans-serif',
            'font-size: 12px',
            'box-sizing: border-box'
        ].join('; ') + ';';
        var quickToggleLabel = document.createElement('span');
        quickToggleLabel.textContent = 'Quick Texts';
        var quickToggleArrow = document.createElement('span');
        quickToggleArrow.textContent = '\u25B8'; // ▸ (closed)
        quickToggle.appendChild(quickToggleLabel);
        quickToggle.appendChild(quickToggleArrow);

        var quickList = document.createElement('ul');
        quickList.id = 'quickTextsList';
        quickList.style.cssText = [
            'display: none',
            'list-style: none',
            'padding: 0 5px 0 0',
            'margin: 4px 0 0 0',
            'overflow-y: auto',
            'max-height: 170px',
            'min-height: 0',
            'scrollbar-width: thin',
            'scrollbar-color: #00ff00 rgba(0,0,0,0.2)'
        ].join('; ') + ';';
        QUICK_TEXTS.forEach(function(text, index) {
            var li = document.createElement('li');
            li.className = 'quickTextItem';
            li.dataset.index = index;
            li.title = text; // Full message on hover
            li.textContent = text;
            li.style.cssText = [
                'margin: 4px 0',
                'padding: 6px 8px',
                'background: rgba(255,255,255,0.03)',
                'color: #00ff00',
                'border-radius: 3px',
                'transition: background 0.2s',
                'list-style: none',
                'cursor: pointer',
                'font-size: 13px',
                'overflow: hidden',
                'text-overflow: ellipsis',
                'white-space: nowrap'
            ].join('; ') + ';';
            quickList.appendChild(li);
        });
        quickSection.appendChild(quickToggle);
        quickSection.appendChild(quickList);

        // Timestamp list
        var timestampList = document.createElement('ul');
        timestampList.id = 'timestampList';
        timestampList.style.cssText = [
            'list-style: none',
            'padding: 0 5px 0 0',
            'margin: 0',
            'overflow-y: auto',
            'flex: 1 1000 auto',                              // Give up space before Quick Texts does
            'min-height: 60px',
            'scroll-behavior: smooth',
            'border-top: 1px solid rgba(0, 255, 0, 0.2)',
            'margin-top: 8px',
            'padding-top: 5px',
            'scrollbar-width: thin',                          // Firefox scrollbar
            'scrollbar-color: #00ff00 rgba(0,0,0,0.2)'       // Firefox scrollbar colors
        ].join('; ') + ';';

        // --- Resize handle (bottom-right corner) ---
        var resizeHandle = document.createElement('div');
        resizeHandle.id = 'timestampResizeHandle';
        resizeHandle.style.cssText = [
            'position: absolute',
            'bottom: 0',
            'right: 0',
            'width: 18px',
            'height: 18px',
            'cursor: nwse-resize',
            'z-index: 10',
            'opacity: 0.5',
            'transition: opacity 0.2s'
        ].join('; ') + ';';
        // Draw resize grip lines using a pseudo-element alternative (inline SVG-like approach)
        var gripLine1 = document.createElement('div');
        gripLine1.style.cssText = 'position:absolute; bottom:4px; right:4px; width:10px; height:1px; background:#00ff00; transform:rotate(-45deg); transform-origin:right bottom;';
        var gripLine2 = document.createElement('div');
        gripLine2.style.cssText = 'position:absolute; bottom:4px; right:4px; width:6px; height:1px; background:#00ff00; transform:rotate(-45deg); transform-origin:right bottom; margin-bottom: 3px; bottom: 7px;';
        resizeHandle.appendChild(gripLine1);
        resizeHandle.appendChild(gripLine2);
        resizeHandle.addEventListener('mouseenter', function() { resizeHandle.style.opacity = '1'; });
        resizeHandle.addEventListener('mouseleave', function() { resizeHandle.style.opacity = '0.5'; });

        // --- Assemble the DOM ---
        controlsDiv.appendChild(descriptionInput);
        controlsDiv.appendChild(saveButton);
        controlsDiv.appendChild(copyAllButton);
        contentWrapper.appendChild(timerDisplay);
        contentWrapper.appendChild(controlsDiv);
        contentWrapper.appendChild(quickSection);
        contentWrapper.appendChild(timestampList);
        container.appendChild(dragHandle);
        container.appendChild(contentWrapper);
        container.appendChild(resizeHandle);
        // Make container position:relative for resize handle positioning
        container.style.position = 'fixed';

        // --- Append to page ---
        try {
            document.body.appendChild(container);
            console.log(LOG_PREFIX, 'Container appended to document.body.');
        } catch (e) {
            console.warn(LOG_PREFIX, 'Failed to append to body, trying documentElement.', e);
            document.documentElement.appendChild(container);
        }

        // --- Periodic check: re-insert container if YouTube removes it ---
        setInterval(function() {
            if (!document.getElementById('timestampContainer')) {
                console.warn(LOG_PREFIX, 'Container was removed from DOM, re-inserting...');
                try { document.body.appendChild(container); }
                catch(e) { document.documentElement.appendChild(container); }
            }
        }, 3000);

        // --- State ---
        var videoElement = null;
        var timestamps = [];
        var liveCheckInterval = null;
        var timerIntervalId = null;
        var currentVideoId = null;

        // --- Helper Functions ---
        // Convert time string (HH:MM:SS or MM:SS) to total seconds
        function timeToSeconds(timeStr) {
            timeStr = timeStr || '00:00:00';
            return timeStr.split(':').map(Number).reduce(function(acc, val, i, arr) {
                return acc + val * Math.pow(60, arr.length - 1 - i);
            }, 0);
        }

        // Validate time format (MM:SS or HH:MM:SS)
        function isValidTimeFormat(timeStr) {
            if (typeof timeStr !== 'string') return false;
            var parts = timeStr.split(':');
            if (parts.length < 2 || parts.length > 3) return false;
            if (!parts.every(function(p) { return /^\d+$/.test(p.trim()) && Number(p) >= 0; })) return false;
            var nums = parts.map(Number);
            if (nums.length === 2) return nums[0] < 60 && nums[1] < 60; // MM:SS
            if (nums.length === 3) return nums[1] < 60 && nums[2] < 60; // HH:MM:SS
            return false;
        }

        // Sort timestamps by time and persist to storage
        function sortAndSaveTimestamps() {
            timestamps.sort(function(a, b) { return timeToSeconds(a.time) - timeToSeconds(b.time); });
            if (currentVideoId) GM_setValue('savedTimestamps_' + currentVideoId, timestamps);
        }

        // --- Core Functions ---
        // Get the document object that bypasses Firefox Xray wrappers.
        // In Firefox + Tampermonkey with @grant, DOM elements are wrapped in "Xray wrappers"
        // which cause media properties (currentTime, duration, etc.) to return 0/NaN.
        // Using unsafeWindow.document returns unwrapped native elements.
        function getPageDocument() {
            try {
                if (typeof unsafeWindow !== 'undefined' && unsafeWindow.document) {
                    return unsafeWindow.document;
                }
            } catch (e) {}
            return document;
        }
        var pageDoc = getPageDocument();
        console.log(LOG_PREFIX, 'Using', (pageDoc === document ? 'sandboxed document' : 'unsafeWindow.document'), 'for element queries.');

        // Safely read video.currentTime — handles Xray wrappers on Firefox
        function getVideoCurrentTime(video) {
            if (!video) return 0;
            try {
                // Try direct access first
                var t = video.currentTime;
                if (typeof t === 'number' && t > 0) return t;
                // If 0, try wrappedJSObject (Firefox Xray unwrapping)
                if (video.wrappedJSObject) {
                    t = video.wrappedJSObject.currentTime;
                    if (typeof t === 'number' && t > 0) return t;
                }
                // If still 0, try through unsafeWindow query
                var uwVideo = pageDoc.querySelector('video.html5-main-video') ||
                              pageDoc.querySelector('video');
                if (uwVideo && uwVideo !== video) {
                    t = uwVideo.currentTime;
                    if (typeof t === 'number' && t > 0) return t;
                }
                return video.currentTime || 0;
            } catch (e) {
                return 0;
            }
        }

        // Find the main video element on the page using multiple fallback selectors
        function findVideoElement() {
            // Return cached element if still in DOM and has valid time
            if (videoElement) {
                try {
                    // Check element is still in DOM (use both document contexts)
                    var inDom = document.body.contains(videoElement) ||
                                (pageDoc !== document && pageDoc.body && pageDoc.body.contains(videoElement));
                    if (inDom) return videoElement;
                } catch(e) {}
            }
            // Try multiple selectors — YouTube changes class names across updates
            var selectors = [
                'video.html5-main-video',          // Classic YouTube video element
                'video.video-stream',              // Alternative class name
                '#movie_player video',             // Video inside the movie player
                'ytd-player video',                // Video inside ytd-player component
                'video'                            // Last resort: any video element
            ];
            // IMPORTANT: Query through pageDoc (unsafeWindow.document) to bypass Xray wrappers
            // so that video.currentTime returns the real value, not 0
            for (var i = 0; i < selectors.length; i++) {
                try {
                    var el = pageDoc.querySelector(selectors[i]);
                    if (el) {
                        videoElement = el;
                        var ct = getVideoCurrentTime(el);
                        console.log(LOG_PREFIX, 'Video element found with selector:', selectors[i],
                                    '| currentTime:', ct, '| duration:', el.duration);
                        return videoElement;
                    }
                } catch (e) {
                    console.warn(LOG_PREFIX, 'Selector failed:', selectors[i], e);
                }
            }
            console.warn(LOG_PREFIX, 'No video element found with any selector.');
            return null;
        }

        // Detect if the current video is a live stream using multiple methods
        function isLiveStream() {
            // Method 1: Try YouTube's player API via unsafeWindow (bypasses sandbox)
            try {
                var moviePlayer = document.getElementById('movie_player');
                if (moviePlayer) {
                    // Use unsafeWindow to access page-level methods that Tampermonkey sandbox blocks
                    var uwPlayer = unsafeWindow.document.getElementById('movie_player');
                    if (uwPlayer && typeof uwPlayer.getVideoData === 'function') {
                        var vd = uwPlayer.getVideoData();
                        if (vd && vd.isLive) return true;
                    }
                }
            } catch (e) {
                // unsafeWindow access failed — continue to fallback methods
            }

            // Method 2: Check video duration (live streams report Infinity)
            var video = findVideoElement();
            if (!video) return false;
            if (video.duration === Infinity) return true;

            // Method 3: Check for live badge in the player UI
            if (document.querySelector('.ytp-live-badge:not([disabled])')) return true;
            // Alternative live badge selectors
            if (document.querySelector('.ytp-live')) return true;
            if (document.querySelector('[class*="live-badge"]')) return true;

            // Method 4: Check movie_player class list
            var mp = document.getElementById('movie_player');
            if (mp && mp.classList.contains('playing-mode') && mp.classList.contains('ytp-live')) return true;

            // Method 5: Check seekable range (live streams have a seekable range near currentTime)
            if (video.seekable && video.seekable.length > 0) {
                var liveEdge = video.seekable.end(video.seekable.length - 1);
                if (Math.abs(liveEdge - video.currentTime) < 30) return true;
            }

            // Method 6: Check page content for live indicators
            var liveBadge = document.querySelector('.ytp-live-badge');
            if (liveBadge && !liveBadge.hasAttribute('disabled')) return true;

            return false;
        }

        // Format seconds to H:MM:SS or MM:SS string
        // Hours are NOT zero-padded (1:05:30, not 01:05:30)
        function formatTime(totalSeconds) {
            if (!isFinite(totalSeconds) || totalSeconds < 0) totalSeconds = 0;
            var h = Math.floor(totalSeconds / 3600);
            var m = Math.floor((totalSeconds % 3600) / 60);
            var s = Math.floor(totalSeconds % 60);
            var m_str = String(m).padStart(2, '0');
            var s_str = String(s).padStart(2, '0');
            return h > 0
                ? h + ':' + m_str + ':' + s_str
                : m_str + ':' + s_str;
        }

        // Apply inline styles to a timestamp list item
        function styleTimestampItem(li) {
            li.style.cssText = [
                'display: flex',
                'gap: 8px',
                'margin: 6px 0',
                'align-items: center',
                'padding: 6px 8px',
                'background: rgba(255,255,255,0.03)',
                'border-radius: 3px',
                'transition: background 0.2s',
                'list-style: none',
                'min-width: 0'              // Allow flex children to shrink below content size
            ].join('; ') + ';';
        }

        // Apply inline styles to a time span element
        function styleTimeSpan(span) {
            span.style.cssText = [
                'min-width: 85px',
                "font-family: 'Courier New', monospace",
                'flex-shrink: 0',
                'cursor: pointer',
                'padding: 4px 8px',
                'border: 1px solid transparent',
                'border-radius: 3px',
                'transition: all 0.2s',
                'color: #00ff00'
            ].join('; ') + ';';
        }

        // Apply inline styles to a description span
        // Truncates long text with ellipsis; on hover, title attribute shows full text
        function styleDescSpan(span) {
            span.style.cssText = [
                'cursor: text',
                'padding: 4px 8px',
                'border: 1px solid transparent',
                'flex: 1',
                'min-width: 0',                 // Critical: allows flex item to shrink below its content width
                'overflow: hidden',
                'text-overflow: ellipsis',
                'white-space: nowrap',
                'transition: all 0.2s',
                'border-radius: 3px',
                'color: #00ff00',
                'box-sizing: border-box'
            ].join('; ') + ';';
        }

        // Apply inline styles to a delete button
        function styleDeleteButton(btn) {
            btn.style.cssText = [
                'background: #ff4444',
                'color: white',
                'border: none',
                'border-radius: 50%',
                'width: 22px',
                'height: 22px',
                'cursor: pointer',
                'font-size: 14px',
                'line-height: 22px',
                'text-align: center',
                'flex-shrink: 0',
                'transition: all 0.2s'
            ].join('; ') + ';';
        }

        // Apply inline styles to an edit input field
        // Shows full text content when editing
        function styleEditInput(input, isMono) {
            input.style.cssText = [
                'width: 100%',
                'padding: 2px 6px',
                "font-family: " + (isMono ? "'Courier New', monospace" : "Arial, sans-serif"),
                'font-size: inherit',
                'color: #00ff00',
                'background: #1a1a1a',
                'border: 1px solid #00ff00',
                'border-radius: 3px',
                'outline: none',
                'box-sizing: border-box',
                isMono ? 'text-align: center' : ''
            ].join('; ') + ';';
        }

        // Rebuild the timestamp list display
        function refreshList() {
            if (!timestampList) return;
            var wasScrolledToBottom = timestampList.scrollHeight - timestampList.clientHeight <= timestampList.scrollTop + 10;
            timestampList.textContent = ''; // Clear list — textContent is CSP-safe (innerHTML is blocked by Trusted Types)
            timestamps.forEach(function(ts, index) {
                // List item
                var li = document.createElement('li');
                li.className = 'timestampItem';
                li.dataset.index = index;
                styleTimestampItem(li);

                // Time span (editable on click)
                var timeSpan = document.createElement('span');
                timeSpan.className = 'timestampTime editableTime';
                timeSpan.title = 'Edit Time';
                timeSpan.textContent = ts.time;
                styleTimeSpan(timeSpan);

                // Description span (editable on click)
                var descSpan = document.createElement('span');
                descSpan.className = 'editableDesc';
                descSpan.title = 'Edit Description';
                descSpan.textContent = ts.desc;
                styleDescSpan(descSpan);

                // Actions container with delete button
                var actionsDiv = document.createElement('div');
                actionsDiv.style.cssText = 'display: flex; gap: 6px; margin-left: auto; flex-shrink: 0;';
                var deleteBtn = document.createElement('button');
                deleteBtn.className = 'deleteButton';
                deleteBtn.title = 'Delete Timestamp';
                deleteBtn.textContent = '\u00D7'; // × character
                styleDeleteButton(deleteBtn);
                actionsDiv.appendChild(deleteBtn);

                li.appendChild(timeSpan);
                li.appendChild(descSpan);
                li.appendChild(actionsDiv);
                timestampList.appendChild(li);
            });
            // Auto-scroll to bottom
            if (wasScrolledToBottom || timestamps.length <= 4) {
                setTimeout(function() { if (timestampList) timestampList.scrollTop = timestampList.scrollHeight; }, 0);
            }
        }

        // Add a new timestamp at the current video time
        function addTimestamp() {
            console.log(LOG_PREFIX, 'addTimestamp() clicked.');
            var video = findVideoElement();
            if (!video) {
                alert('Timestamp Pro: Video player not found.');
                console.error(LOG_PREFIX, 'addTimestamp failed: no video element.');
                return;
            }
            var currentTime = getVideoCurrentTime(video);
            console.log(LOG_PREFIX, 'Adding timestamp at', currentTime, 'seconds');
            timestamps.push({
                time: formatTime(currentTime),
                desc: descriptionInput.value.trim() || 'No description'
            });
            sortAndSaveTimestamps(); // Sort after adding to place it correctly
            refreshList();
            descriptionInput.value = '';
            descriptionInput.focus();
        }

        // Copy text to clipboard, with a textarea fallback. Calls onSuccess only if the copy worked.
        function copyToClipboard(text, onSuccess) {
            function fallbackCopy(err) {
                console.error(LOG_PREFIX, 'Clipboard API failed, using fallback:', err);
                var previousFocus = document.activeElement;
                var ta = document.createElement('textarea');
                ta.value = text;
                ta.style.cssText = 'position:fixed;left:-9999px;';
                document.body.appendChild(ta);
                ta.select();
                var copied = false;
                try { copied = document.execCommand('copy'); } catch (e) {}
                document.body.removeChild(ta);
                // Give focus back so the next keys typed don't trigger YouTube shortcuts
                if (previousFocus && previousFocus.focus) previousFocus.focus();
                if (copied) onSuccess();
                else alert('Failed to copy. See console for details.');
            }
            if (!navigator.clipboard) { fallbackCopy('not available'); return; }
            navigator.clipboard.writeText(text).then(onSuccess, fallbackCopy);
        }

        // Show "Copied!" on an element for 2 seconds, then restore its text
        function flashCopied(el, originalText) {
            clearTimeout(el._copiedTimer);
            el.textContent = 'Copied!';
            el._copiedTimer = setTimeout(function() { el.textContent = originalText; }, 2000);
        }

        // Copy all timestamps to clipboard
        function copyAllTimestamps() {
            console.log(LOG_PREFIX, 'copyAllTimestamps() clicked.');
            if (timestamps.length === 0) {
                alert('No timestamps to copy.');
                return;
            }
            var formattedTimestamps = timestamps.map(function(ts) {
                return ts.time + ' ' + ts.desc;
            }).join('\n');
            copyToClipboard(formattedTimestamps, function() { flashCopied(copyAllButton, 'Copy All'); });
        }

        // Expand or collapse the Quick Texts list
        function toggleQuickTexts() {
            var open = quickList.style.display === 'none';
            quickList.style.display = open ? 'block' : 'none';
            quickToggleArrow.textContent = open ? '\u25BE' : '\u25B8'; // ▾ / ▸
            // Keep room for both lists while open, even if the panel was resized small
            container.style.minHeight = open ? 'min(350px, 90vh)' : '250px';
            // Move the panel up if opening pushed its bottom off-screen
            if (open) {
                var rect = container.getBoundingClientRect();
                if (rect.bottom > window.innerHeight - 5) {
                    container.style.top = Math.max(0, window.innerHeight - rect.height - 5) + 'px';
                }
            }
        }

        // Enable inline editing of a timestamp's time value
        function editTimestampTime(spanElement, index) {
            if (spanElement.classList.contains('editing') || index < 0 || index >= timestamps.length) return;
            spanElement.classList.add('editing');
            var originalTime = timestamps[index].time;
            spanElement.textContent = '';
            var input = document.createElement('input');
            input.type = 'text';
            input.value = originalTime;
            styleEditInput(input, true);
            spanElement.appendChild(input);
            input.focus();
            input.select();
            var saveEdit = function() {
                if (!document.body.contains(input) || !spanElement.classList.contains('editing')) return;
                var newTime = input.value.trim();
                if (isValidTimeFormat(newTime)) {
                    timestamps[index].time = newTime;
                    sortAndSaveTimestamps();
                    refreshList();
                } else {
                    alert('Invalid time format: "' + newTime + '". Please use HH:MM:SS or MM:SS.');
                    spanElement.textContent = originalTime;
                    spanElement.classList.remove('editing');
                    styleTimeSpan(spanElement); // Re-apply styles
                }
            };
            input.addEventListener('keypress', function(e) { if (e.key === 'Enter') { e.preventDefault(); saveEdit(); } });
            input.addEventListener('blur', function() { setTimeout(saveEdit, 150); });
            input.addEventListener('keyup', function(e) { e.stopPropagation(); });
            input.addEventListener('keydown', function(e) {
                e.stopPropagation(); // Keep YouTube shortcuts from firing while editing
                if (e.key === 'Escape') {
                    spanElement.textContent = originalTime;
                    spanElement.classList.remove('editing');
                    styleTimeSpan(spanElement);
                }
            });
        }

        // Delete a timestamp by index
        function deleteTimestamp(index) {
            if (index >= 0 && index < timestamps.length) {
                timestamps.splice(index, 1);
                sortAndSaveTimestamps();
                refreshList();
            }
        }

        // Enable inline editing of a timestamp's description
        function editDescription(spanEl, index) {
            if (spanEl.classList.contains('editing') || index < 0 || index >= timestamps.length) return;
            spanEl.classList.add('editing');
            var originalText = timestamps[index].desc;
            spanEl.textContent = '';
            var input = document.createElement('input');
            input.type = 'text';
            input.value = originalText === 'No description' ? '' : originalText;
            input.placeholder = 'Enter description...';
            styleEditInput(input, false);
            spanEl.appendChild(input);
            input.focus();
            input.select();
            var saveEdit = function() {
                if (!document.body.contains(input) || !spanEl.classList.contains('editing')) return;
                timestamps[index].desc = input.value.trim() || 'No description';
                sortAndSaveTimestamps(); // Just saves, does not reorder unless a time was changed
                spanEl.textContent = timestamps[index].desc;
                spanEl.title = timestamps[index].desc;
                spanEl.classList.remove('editing');
                styleDescSpan(spanEl); // Re-apply styles after textContent change
            };
            input.addEventListener('keypress', function(e) { if (e.key === 'Enter') { e.preventDefault(); saveEdit(); } });
            input.addEventListener('blur', function() { setTimeout(saveEdit, 150); });
            input.addEventListener('keyup', function(e) { e.stopPropagation(); });
            input.addEventListener('keydown', function(e) {
                e.stopPropagation(); // Keep YouTube shortcuts from firing while editing
                if (e.key === 'Escape') {
                    spanEl.textContent = originalText;
                    spanEl.classList.remove('editing');
                    styleDescSpan(spanEl);
                }
            });
        }

        // --- Main Logic: Initialization and Event Handling ---
        // Extract video ID from URL
        function getVideoId() {
            return new URLSearchParams(window.location.search).get('v') ||
                (window.location.pathname.startsWith('/live/') ? window.location.pathname.split('/')[2] : null);
        }

        // Initialize or reinitialize when video/navigation changes
        function initializeOrReinitialize() {
            console.log(LOG_PREFIX, 'initializeOrReinitialize() called. URL:', location.href);
            try {
                var newVideoId = getVideoId();
                if (newVideoId && newVideoId !== currentVideoId) {
                    currentVideoId = newVideoId;
                    timestamps = GM_getValue('savedTimestamps_' + currentVideoId, []);
                    sortAndSaveTimestamps();
                    refreshList();
                    console.log(LOG_PREFIX, 'Loaded', timestamps.length, 'timestamps for video', currentVideoId);
                } else if (!newVideoId) {
                    currentVideoId = null;
                    timestamps = [];
                    refreshList();
                }
            } catch (e) {
                console.error(LOG_PREFIX, 'Error in initializeOrReinitialize:', e);
            }

            // Start the timer — ALWAYS runs regardless of errors above.
            // Uses setInterval instead of requestAnimationFrame (rAF is throttled in background tabs).
            startTimer();
        }

        // Timer that ALWAYS shows current video time.
        // Does not depend on isLiveStream() — the timestamp tool is useful for any video.
        function startTimer() {
            // Clear any existing timer
            if (timerIntervalId) {
                clearInterval(timerIntervalId);
                timerIntervalId = null;
            }
            console.log(LOG_PREFIX, 'Starting timer...');

            // Log initial video state for diagnostics
            var initVideo = findVideoElement();
            if (initVideo) {
                var ct = getVideoCurrentTime(initVideo);
                console.log(LOG_PREFIX, 'Timer init — video found. currentTime:', ct,
                            '| duration:', initVideo.duration,
                            '| paused:', initVideo.paused,
                            '| readyState:', initVideo.readyState);
            } else {
                console.warn(LOG_PREFIX, 'Timer init — no video element yet.');
            }

            // Update every 250ms — reliable across all Firefox contexts
            timerIntervalId = setInterval(function() {
                var video = findVideoElement();
                if (video) {
                    var currentTime = getVideoCurrentTime(video);
                    if (isFinite(currentTime)) {
                        timerDisplay.textContent = 'Elapsed: ' + formatTime(currentTime);
                    } else {
                        timerDisplay.textContent = 'Elapsed: --:--:-- (loading)';
                    }
                } else {
                    timerDisplay.textContent = 'Elapsed: --:--:-- (no video)';
                }
            }, 250);
        }

        // Set up all event listeners
        function setupEventListeners() {
            // Add timestamp on button click
            saveButton.addEventListener('click', function(e) {
                e.preventDefault();
                e.stopPropagation();
                addTimestamp();
            });
            // Copy all timestamps on button click
            copyAllButton.addEventListener('click', function(e) {
                e.preventDefault();
                e.stopPropagation();
                copyAllTimestamps();
            });
            // Expand/collapse Quick Texts
            quickToggle.addEventListener('click', function(e) {
                e.preventDefault();
                e.stopPropagation();
                toggleQuickTexts();
            });
            // Copy a quick text on click
            quickList.addEventListener('click', function(e) {
                e.stopPropagation();
                var item = e.target.closest('.quickTextItem');
                if (!item) return;
                var text = QUICK_TEXTS[parseInt(item.dataset.index, 10)];
                copyToClipboard(text, function() { flashCopied(item, text); });
            });
            // Add timestamp on Enter key in description input
            descriptionInput.addEventListener('keypress', function(e) {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    addTimestamp();
                }
            });
            // Prevent YouTube from capturing keyboard events inside our input
            descriptionInput.addEventListener('keydown', function(e) {
                e.stopPropagation();
            });
            descriptionInput.addEventListener('keyup', function(e) {
                e.stopPropagation();
            });
            // Delegated event handling for list items (edit time, edit desc, delete)
            timestampList.addEventListener('click', function(e) {
                e.stopPropagation();
                var listItem = e.target.closest('.timestampItem');
                if (!listItem) return;
                var index = parseInt(listItem.dataset.index, 10);
                if (isNaN(index) || index < 0 || index >= timestamps.length) { refreshList(); return; }
                var target = e.target;
                if (target.classList.contains('deleteButton')) deleteTimestamp(index);
                else if (target.classList.contains('editableTime') && !target.querySelector('input')) editTimestampTime(target, index);
                else if (target.classList.contains('editableDesc') && !target.querySelector('input')) editDescription(target, index);
            });
            // Hover effects via JS (since we can't use :hover in inline styles)
            saveButton.addEventListener('mouseenter', function() { saveButton.style.background = '#00cc00'; saveButton.style.boxShadow = '0 0 5px #00ff00'; });
            saveButton.addEventListener('mouseleave', function() { saveButton.style.background = '#00ff00'; saveButton.style.boxShadow = 'none'; });
            copyAllButton.addEventListener('mouseenter', function() { copyAllButton.style.background = '#0088cc'; copyAllButton.style.boxShadow = '0 0 5px #00aaff'; });
            copyAllButton.addEventListener('mouseleave', function() { copyAllButton.style.background = '#00aaff'; copyAllButton.style.boxShadow = 'none'; });
            quickToggle.addEventListener('mouseenter', function() { quickToggle.style.background = 'rgba(0,255,0,0.18)'; });
            quickToggle.addEventListener('mouseleave', function() { quickToggle.style.background = 'rgba(0,255,0,0.08)'; });
            Array.prototype.forEach.call(quickList.children, function(item) {
                item.addEventListener('mouseenter', function() { item.style.background = 'rgba(0,255,0,0.15)'; });
                item.addEventListener('mouseleave', function() { item.style.background = 'rgba(255,255,255,0.03)'; });
            });
        }

        // --- Drag-to-move functionality ---
        // Allows moving the panel by dragging the title bar
        (function setupDrag() {
            var isDragging = false;
            var dragStartX = 0, dragStartY = 0;
            var containerStartX = 0, containerStartY = 0;

            dragHandle.addEventListener('mousedown', function(e) {
                // Only respond to left mouse button
                if (e.button !== 0) return;
                e.preventDefault();
                e.stopPropagation();
                isDragging = true;
                dragStartX = e.clientX;
                dragStartY = e.clientY;
                // Get current position from computed style
                var rect = container.getBoundingClientRect();
                containerStartX = rect.left;
                containerStartY = rect.top;
                // Visual feedback
                dragHandle.style.background = 'linear-gradient(180deg, rgba(0,255,0,0.25) 0%, rgba(0,255,0,0.1) 100%)';
                container.style.opacity = '0.9';
            });

            document.addEventListener('mousemove', function(e) {
                if (!isDragging) return;
                e.preventDefault();
                var dx = e.clientX - dragStartX;
                var dy = e.clientY - dragStartY;
                var newLeft = containerStartX + dx;
                var newTop = containerStartY + dy;
                // Clamp to viewport boundaries (keep at least 50px visible)
                var maxLeft = window.innerWidth - 50;
                var maxTop = window.innerHeight - 50;
                newLeft = Math.max(-container.offsetWidth + 50, Math.min(newLeft, maxLeft));
                newTop = Math.max(0, Math.min(newTop, maxTop));
                container.style.left = newLeft + 'px';
                container.style.top = newTop + 'px';
            });

            document.addEventListener('mouseup', function() {
                if (!isDragging) return;
                isDragging = false;
                // Restore visual feedback
                dragHandle.style.background = 'linear-gradient(180deg, rgba(0,255,0,0.15) 0%, rgba(0,255,0,0.05) 100%)';
                container.style.opacity = '1';
            });
        })();

        // --- Resize functionality ---
        // Allows resizing the panel by dragging the bottom-right corner handle
        (function setupResize() {
            var isResizing = false;
            var resizeStartX = 0, resizeStartY = 0;
            var startWidth = 0, startHeight = 0;

            resizeHandle.addEventListener('mousedown', function(e) {
                if (e.button !== 0) return;
                e.preventDefault();
                e.stopPropagation();
                isResizing = true;
                resizeStartX = e.clientX;
                resizeStartY = e.clientY;
                startWidth = container.offsetWidth;
                startHeight = container.offsetHeight;
                // Visual feedback
                container.style.opacity = '0.9';
            });

            document.addEventListener('mousemove', function(e) {
                if (!isResizing) return;
                e.preventDefault();
                var dx = e.clientX - resizeStartX;
                var dy = e.clientY - resizeStartY;
                // Apply new dimensions with min constraints
                var newWidth = Math.max(300, startWidth + dx);
                // The minimum height is larger while Quick Texts is open, so read the live value
                var minHeight = parseFloat(getComputedStyle(container).minHeight) || 250;
                var newHeight = Math.max(minHeight, startHeight + dy);
                // Clamp to viewport
                var rect = container.getBoundingClientRect();
                var maxWidth = window.innerWidth - rect.left - 5;
                var maxHeight = window.innerHeight - rect.top - 5;
                newWidth = Math.min(newWidth, maxWidth);
                if (maxHeight < minHeight) {
                    // Not enough room below: move the panel up so its bottom edge stays on screen
                    container.style.top = Math.max(0, window.innerHeight - minHeight - 5) + 'px';
                    maxHeight = minHeight;
                }
                newHeight = Math.min(newHeight, maxHeight);
                container.style.width = newWidth + 'px';
                container.style.height = newHeight + 'px';
                container.style.maxHeight = newHeight + 'px';
            });

            document.addEventListener('mouseup', function() {
                if (!isResizing) return;
                isResizing = false;
                container.style.opacity = '1';
            });
        })();

        // --- Navigation observer for YouTube SPA ---
        var lastUrl = location.href;
        var navigationObserver = new MutationObserver(function() {
            if (location.href !== lastUrl) {
                lastUrl = location.href;
                videoElement = null;
                if (timerIntervalId) { clearInterval(timerIntervalId); timerIntervalId = null; }
                console.log(LOG_PREFIX, 'Navigation detected, reinitializing...');
                initializeOrReinitialize();
            }
        });

        // --- Start Script ---
        console.log(LOG_PREFIX, 'Starting observers and event listeners...');
        navigationObserver.observe(document.body, { childList: true, subtree: true });
        setupEventListeners();
        // Shorter initial delay — 500ms should be enough, with a retry at 2000ms
        setTimeout(function() {
            console.log(LOG_PREFIX, 'First init attempt (500ms)...');
            initializeOrReinitialize();
        }, 500);
        setTimeout(function() {
            // Retry in case video wasn't ready at 500ms
            if (!findVideoElement()) {
                console.log(LOG_PREFIX, 'Retry init (2000ms) — video not found on first attempt.');
                initializeOrReinitialize();
            }
        }, 2000);
        console.log(LOG_PREFIX, 'Initialization complete. Panel should be visible.');

    } // end mainInit
})();