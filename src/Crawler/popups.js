/**
 * Listener of targetcreated: close a window opened by a page, also by another window.
 * The tab of the crawler has no opener.
 */
async function closePopup(target) {
    if (target.type() !== 'page' || !target.opener()) return;
    try {
        const page = await target.page();
        await page?.close();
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
