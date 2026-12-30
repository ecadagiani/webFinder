/**
 * Listener of targetcreated: close every window that the crawler has not opened.
 * The opener alone is not enough: a page can hide it, or be closed before its window is announced.
 * @param {Target} target
 * @param {boolean} isOpeningTab - the crawler opens its own tab, which has no opener
 */
async function closePopup(target, isOpeningTab) {
    if (target.type() !== 'page' || (isOpeningTab && !target.opener())) return;
    try {
        // not target.page().close(): it waits for a window whose script never ends
        await target.close();
    } catch {
        // already closed
    }
}

/**
 * Listener of dialog. The answer to beforeunload is yes: with no, the crawler could never leave the page.
 */
async function closeDialog(dialog) {
    try {
        if (dialog.type() === 'beforeunload') await dialog.accept();
        else await dialog.dismiss();
    } catch {
        // closed with its page
    }
}

module.exports = { closePopup, closeDialog };
