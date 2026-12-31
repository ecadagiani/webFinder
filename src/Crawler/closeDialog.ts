import type { Dialog } from 'puppeteer-core';

/**
 * Listener of dialog. The answer to beforeunload is yes: with no, the crawler could never leave the page.
 */
export async function closeDialog(dialog: Dialog) {
    try {
        if (dialog.type() === 'beforeunload') await dialog.accept();
        else await dialog.dismiss();
    } catch {
        // closed with its page
    }
}
