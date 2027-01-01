const DUPLICATE_KEY = 11000;

export function isDuplicateKeyError(err: unknown): err is Error {
    return (err as { code?: unknown } | null)?.code === DUPLICATE_KEY;
}

/**
 * Two concurrent upserts of the same key can both try to insert: the loser gets a duplicate key error.
 * The document exists by then, so the second try finds it.
 */
export async function retryOnDuplicateKey<T>(upsert: () => Promise<T>) {
    try {
        return await upsert();
    } catch (err) {
        if (!isDuplicateKeyError(err)) throw err;
        return upsert();
    }
}
