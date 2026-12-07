const defaultMessage = `To my favorite person,

Somehow, every ordinary day feels a little brighter with you in it. Thank you for the laughter, the kindness, and all the little moments that mean so much.

I hope you never forget how loved and appreciated you are. Today, tomorrow, and all the days after.

Always yours,`;

// ---------------------------------------------------------------------------
// Sender identity
// Every person who opens the plain site gets a unique sender ID on their
// device. Their draft is saved under that ID so no two senders ever share
// or overwrite each other's letter.
// ---------------------------------------------------------------------------

const SENDER_ID_KEY = "alll-sender-id";

function getOrCreateSenderId() {
    let id = localStorage.getItem(SENDER_ID_KEY);
    if (!id) {
        // crypto.randomUUID is widely supported; fall back to Math.random
        id = typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
        localStorage.setItem(SENDER_ID_KEY, id);
    }
    return id;
}

// ---------------------------------------------------------------------------
// Link encoding — letter data lives in the URL hash, never in query params.
// Format: #v1.<base64url(JSON)>
// The hash is never sent to the server, so the content stays private.
// ---------------------------------------------------------------------------

function encodePayload(data) {
    const json = JSON.stringify(data);
    const bytes = new TextEncoder().encode(json);
    let binary = "";
    bytes.forEach((b) => { binary += String.fromCharCode(b); });
    return "v1." + btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodePayload(hash) {
    try {
        const raw = hash.replace(/^#/, "");
        if (!raw.startsWith("v1.")) return null;
        const b64 = raw.slice(3).replace(/-/g, "+").replace(/_/g, "/");
        const binary = atob(b64);
        const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
        return JSON.parse(new TextDecoder().decode(bytes));
    } catch {
        return null;
    }
}

// ---------------------------------------------------------------------------
// Determine view mode on load
// ---------------------------------------------------------------------------

const hashPayload = decodePayload(window.location.hash);
const isRecipientView = hashPayload !== null && hashPayload.shared === true;

// Legacy: handle old ?shared=1 query-param links gracefully
const sharedParams = new URLSearchParams(window.location.search);
const isLegacyShare = sharedParams.get("shared") === "1";

// Sender draft storage key — unique per sender, ignored in recipient view
const senderId = isRecipientView ? null : getOrCreateSenderId();
const draftKey = senderId ? `alll-draft-${senderId}` : null;

// ---------------------------------------------------------------------------
// DOM references
// ---------------------------------------------------------------------------

const messageInput  = document.querySelector("#message-input");
const fontSelect    = document.querySelector("#font-select");
const letterContent = document.querySelector("#letter-content");
const letterPaper   = document.querySelector("#letter-paper");
const letterOverlay = document.querySelector("#letter-overlay");
const envelope      = document.querySelector("#open-letter");
const envelopeHint  = document.querySelector("#envelope-hint");
const settingsPanel = document.querySelector("#settings-panel");
const settingsTrigger   = document.querySelector("#settings-trigger");
const settingsBackdrop  = document.querySelector("#settings-backdrop");
const musicInput    = document.querySelector("#music-input");
const musicUrlInput = document.querySelector("#music-url-input");
const musicLabel    = document.querySelector("#music-label");
const musicStatus   = document.querySelector("#music-status");
const music         = document.querySelector("#letter-music");
const removeMusic   = document.querySelector("#remove-music");
const shareLinkOutput  = document.querySelector("#share-link-output");
const shareLinkBox     = document.querySelector("#share-link-box");
const copyLinkBtn      = document.querySelector("#copy-link-btn");
const copyIcon         = document.querySelector("#copy-icon");
const shareLinkCopied  = document.querySelector("#share-link-copied");
const scrollHint    = document.querySelector("#scroll-hint");

let musicUrl = null;
let externalMusicUrl = "";
let scrollFrame = 0;
let scrollDelay = 0;
let scrollStartedAt = 0;
let userHasScrolled = false;

// ---------------------------------------------------------------------------
// Recipient (read-only) mode — hide the entire settings UI
// ---------------------------------------------------------------------------

if (isRecipientView || isLegacyShare) {
    settingsTrigger.hidden = true;
    settingsTrigger.setAttribute("aria-hidden", "true");
    settingsPanel.setAttribute("aria-hidden", "true");
    settingsPanel.inert = true;
    settingsBackdrop.hidden = true;
}

// ---------------------------------------------------------------------------
// Render + save
// ---------------------------------------------------------------------------

function renderMessage(message) {
    letterContent.replaceChildren();
    message.split(/\n\s*\n/).forEach((text) => {
        const p = document.createElement("p");
        p.textContent = text;
        letterContent.append(p);
    });
}

function saveSettings() {
    const settings = { message: messageInput.value, font: fontSelect.value };

    // Only save to localStorage when in sender mode
    if (draftKey) {
        try {
            localStorage.setItem(draftKey, JSON.stringify(settings));
        } catch (error) {
            musicStatus.textContent = "Your browser couldn't save these changes. They will last until you close this page.";
            console.error("Could not save letter settings.", error);
        }
    }

    renderMessage(settings.message);
    letterPaper.classList.remove("font-playfair", "font-dancing", "font-baskerville");
    letterPaper.classList.add(`font-${settings.font}`);
}

// ---------------------------------------------------------------------------
// Load initial content — priority: hash payload > legacy params > sender draft
// ---------------------------------------------------------------------------

if (isRecipientView) {
    // Recipient: read straight from the encoded link, never touch localStorage
    messageInput.value = typeof hashPayload.message === "string" ? hashPayload.message : defaultMessage;
    if (["playfair", "dancing", "baskerville"].includes(hashPayload.font)) {
        fontSelect.value = hashPayload.font;
    }
} else if (isLegacyShare) {
    // Old-style link
    if (sharedParams.has("message")) messageInput.value = sharedParams.get("message");
    if (["playfair", "dancing", "baskerville"].includes(sharedParams.get("font"))) {
        fontSelect.value = sharedParams.get("font");
    }
} else {
    // Sender: load their own draft, keyed to their unique sender ID
    try {
        const saved = JSON.parse(localStorage.getItem(draftKey) || "null");
        messageInput.value = typeof saved?.message === "string" ? saved.message : defaultMessage;
        if (["playfair", "dancing", "baskerville"].includes(saved?.font)) {
            fontSelect.value = saved.font;
        }
    } catch (error) {
        messageInput.value = defaultMessage;
        console.error("Could not read saved letter settings.", error);
    }
}

saveSettings();

messageInput.addEventListener("input", saveSettings);
fontSelect.addEventListener("change", saveSettings);

// ---------------------------------------------------------------------------
// Settings panel open/close
// ---------------------------------------------------------------------------

function setSettingsOpen(isOpen) {
    settingsPanel.classList.toggle("is-open", isOpen);
    settingsPanel.setAttribute("aria-hidden", String(!isOpen));
    settingsPanel.inert = !isOpen;
    settingsTrigger.setAttribute("aria-expanded", String(isOpen));
    settingsBackdrop.hidden = !isOpen;
    settingsBackdrop.classList.toggle("is-visible", isOpen);

    if (isOpen) {
        document.querySelector("#close-settings").focus();
    } else {
        settingsTrigger.focus();
    }
}

settingsTrigger.addEventListener("click", () => setSettingsOpen(true));
document.querySelector("#close-settings").addEventListener("click", () => setSettingsOpen(false));
document.querySelector("#done-settings").addEventListener("click", () => setSettingsOpen(false));
settingsBackdrop.addEventListener("click", () => setSettingsOpen(false));

// Help box toggle
const helpTrigger = document.querySelector("#help-trigger");
const helpBox     = document.querySelector("#help-box");

helpTrigger.addEventListener("click", () => {
    const isOpen = !helpBox.hidden;
    helpBox.hidden = isOpen;
    helpTrigger.setAttribute("aria-expanded", String(!isOpen));
    helpTrigger.classList.toggle("is-active", !isOpen);
});

// ---------------------------------------------------------------------------
// Auto-scroll
// ---------------------------------------------------------------------------

function stopAutoScroll() {
    window.clearTimeout(scrollDelay);
    scrollDelay = 0;
    if (scrollFrame) {
        cancelAnimationFrame(scrollFrame);
        scrollFrame = 0;
    }
    scrollHint.classList.remove("is-visible");
}

function animateLetterScroll(timestamp) {
    if (!scrollStartedAt) scrollStartedAt = timestamp;
    const elapsed = timestamp - scrollStartedAt;
    scrollStartedAt = timestamp;
    letterPaper.scrollTop += elapsed * 0.022;

    if (letterPaper.scrollTop + letterPaper.clientHeight < letterPaper.scrollHeight - 1) {
        scrollFrame = requestAnimationFrame(animateLetterScroll);
    } else {
        scrollFrame = 0;
        scrollHint.classList.remove("is-visible");
    }
}

function startAutoScroll() {
    stopAutoScroll();
    userHasScrolled = false;
    letterPaper.scrollTop = 0;

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    scrollHint.classList.add("is-visible");
    scrollDelay = window.setTimeout(() => {
        scrollDelay = 0;
        if (letterOverlay.classList.contains("is-open") && !userHasScrolled) {
            scrollStartedAt = 0;
            scrollFrame = requestAnimationFrame(animateLetterScroll);
        }
    }, 1400);
}

["wheel", "touchstart", "pointerdown"].forEach((eventName) => {
    letterPaper.addEventListener(eventName, () => {
        userHasScrolled = true;
        stopAutoScroll();
    }, { passive: true });
});

letterPaper.addEventListener("keydown", (event) => {
    if (["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " "].includes(event.key)) {
        userHasScrolled = true;
        stopAutoScroll();
    }
});

// ---------------------------------------------------------------------------
// Envelope open / close
// ---------------------------------------------------------------------------

function openLetter() {
    envelope.classList.add("is-open");
    envelopeHint.classList.add("is-hidden");
    letterOverlay.classList.add("is-open");
    letterOverlay.setAttribute("aria-hidden", "false");
    letterOverlay.inert = false;
    document.querySelector("#close-letter").focus();
    startAutoScroll();

    if (music.src) {
        music.play().catch((error) => {
            musicStatus.textContent = "Your browser couldn't play this song. Try a different audio file.";
            console.error("Could not play the selected song.", error);
        });
    }
}

function closeLetter() {
    stopAutoScroll();
    letterOverlay.classList.remove("is-open");
    letterOverlay.setAttribute("aria-hidden", "true");
    letterOverlay.inert = true;
    envelope.classList.remove("is-open");
    envelopeHint.classList.remove("is-hidden");
    envelope.focus();
    music.pause();
}

envelope.addEventListener("click", openLetter);
document.querySelector("#close-letter").addEventListener("click", closeLetter);
letterOverlay.addEventListener("click", (event) => {
    if (event.target === letterOverlay) closeLetter();
});

// ---------------------------------------------------------------------------
// Music
// ---------------------------------------------------------------------------

musicInput.addEventListener("change", () => {
    const [file] = musicInput.files || [];
    if (!file) return;

    if (file.type && !file.type.startsWith("audio/")) {
        musicStatus.textContent = "Please choose an audio file.";
        musicInput.value = "";
        return;
    }

    if (musicUrl) URL.revokeObjectURL(musicUrl);
    music.pause();
    musicUrl = URL.createObjectURL(file);
    externalMusicUrl = "";
    musicUrlInput.value = "";
    music.src = musicUrl;
    musicLabel.textContent = file.name;
    musicStatus.textContent = "Song ready. It will play when the envelope opens.";
    removeMusic.hidden = false;
});

function clearMusic(statusMessage = "Song removed.") {
    music.pause();
    music.removeAttribute("src");
    music.load();
    if (musicUrl) URL.revokeObjectURL(musicUrl);
    musicUrl = null;
    externalMusicUrl = "";
    musicInput.value = "";
    musicUrlInput.value = "";
    musicLabel.textContent = "Choose an audio file";
    musicStatus.textContent = statusMessage;
    removeMusic.hidden = true;
}

function setHostedMusic(rawUrl) {
    let parsedUrl;
    try {
        parsedUrl = new URL(rawUrl);
    } catch {
        musicStatus.textContent = "Enter a valid song URL beginning with http:// or https://.";
        return false;
    }

    if (!["http:", "https:"].includes(parsedUrl.protocol)) {
        musicStatus.textContent = "Song links must begin with http:// or https://.";
        return false;
    }

    if (musicUrl) URL.revokeObjectURL(musicUrl);
    musicUrl = null;
    musicInput.value = "";
    music.pause();
    externalMusicUrl = parsedUrl.href;
    music.src = externalMusicUrl;
    musicStatus.textContent = "Hosted song ready. It will play when the envelope opens.";
    removeMusic.hidden = false;
    return true;
}

musicUrlInput.addEventListener("change", () => {
    const value = musicUrlInput.value.trim();
    if (value) {
        setHostedMusic(value);
    } else if (externalMusicUrl) {
        clearMusic();
    }
});

removeMusic.addEventListener("click", () => clearMusic());

// Load music from shared link if present
const linkedMusic = isRecipientView
    ? (hashPayload.music || null)
    : (isLegacyShare ? sharedParams.get("music") : null);

if (linkedMusic) {
    musicUrlInput.value = linkedMusic;
    if (setHostedMusic(linkedMusic)) {
        musicStatus.textContent = "Shared song ready. It will play when the envelope opens.";
    }
}

// ---------------------------------------------------------------------------
// Share link generation
// ---------------------------------------------------------------------------

document.querySelector("#share-letter").addEventListener("click", () => {
    const enteredMusicUrl = musicUrlInput.value.trim();
    if (enteredMusicUrl && enteredMusicUrl !== externalMusicUrl && !setHostedMusic(enteredMusicUrl)) return;

    saveSettings();

    const payload = {
        shared: true,
        message: messageInput.value,
        font: fontSelect.value,
    };
    if (externalMusicUrl) payload.music = externalMusicUrl;

    const shareUrl = new URL(window.location.href);
    shareUrl.search = "";
    shareUrl.hash = encodePayload(payload);

    shareLinkOutput.value = shareUrl.href;
    shareLinkBox.hidden = false;
    shareLinkCopied.hidden = true;

    if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(shareUrl.href).then(showCopied).catch(() => {
            shareLinkOutput.focus();
            shareLinkOutput.select();
        });
    } else {
        shareLinkOutput.focus();
        shareLinkOutput.select();
    }
});

copyLinkBtn.addEventListener("click", () => {
    if (!shareLinkOutput.value) return;
    if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(shareLinkOutput.value).then(showCopied).catch(() => {
            shareLinkOutput.focus();
            shareLinkOutput.select();
        });
    } else {
        shareLinkOutput.focus();
        shareLinkOutput.select();
        showCopied();
    }
});

function showCopied() {
    shareLinkCopied.hidden = false;
    copyIcon.textContent = "✓";
    setTimeout(() => {
        shareLinkCopied.hidden = true;
        copyIcon.textContent = "⎘";
    }, 2200);
}

// ---------------------------------------------------------------------------
// Misc
// ---------------------------------------------------------------------------

music.addEventListener("error", () => {
    if (music.src) musicStatus.textContent = "This audio file couldn't be played. Try a different file.";
});

document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (settingsPanel.classList.contains("is-open")) {
        setSettingsOpen(false);
    } else if (letterOverlay.classList.contains("is-open")) {
        closeLetter();
    }
});

window.addEventListener("beforeunload", () => {
    if (musicUrl) URL.revokeObjectURL(musicUrl);
});
