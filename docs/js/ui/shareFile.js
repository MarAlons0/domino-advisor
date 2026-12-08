/**
 * Hand a file to the user: the share sheet on phones and tablets (so it can go
 * straight to Messages, Mail, WhatsApp...), a download everywhere else.
 *
 * The share sheet is used only when the device has a touch screen as its main
 * pointer and the browser can share this file. A computer, or a browser that
 * can't share files (or this file type), gets the download. Cancelling the
 * share sheet does nothing; any other share failure falls back to the download.
 */

/** True when this file should go to the share sheet rather than a download. */
export function canShareFile(file, nav = globalThis.navigator, win = globalThis.window) {
    try {
        if (!nav || typeof nav.share !== 'function' || typeof nav.canShare !== 'function') return false;
        const touch = !!win?.matchMedia?.('(pointer: coarse)')?.matches;
        return touch && nav.canShare({ files: [file] });
    } catch {
        return false;
    }
}

/** Download text as a file through a temporary link. */
export function downloadFile(name, text, type, doc = globalThis.document) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = doc.createElement('a');
    a.href = url;
    a.download = name;
    doc.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/**
 * Share or download. Resolves to 'shared', 'cancelled' or 'downloaded'.
 * Call it straight from the click: the share sheet needs the tap.
 */
export async function shareOrDownload(name, text, type = 'application/json', env = {}) {
    const nav = env.navigator ?? globalThis.navigator;
    const win = env.window ?? globalThis.window;
    const download = env.download ?? downloadFile;
    let file = null;
    try {
        file = new File([text], name, { type });
    } catch {
        file = null;
    }
    if (file && canShareFile(file, nav, win)) {
        try {
            await nav.share({ files: [file] });
            return 'shared';
        } catch (e) {
            if (e?.name === 'AbortError') return 'cancelled';
            // Not allowed, or the share failed: fall back to the download.
        }
    }
    download(name, text, type);
    return 'downloaded';
}
