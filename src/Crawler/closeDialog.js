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

module.exports = { closeDialog };
