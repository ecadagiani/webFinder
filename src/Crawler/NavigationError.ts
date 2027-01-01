import type { Answer } from '../types.ts';

/**
 * The browser could not load a page, or the server has answered with a temporary error
 */
export class NavigationError extends Error {
    /** null when the server has not answered */
    readonly httpStatus: Answer['httpStatus'];

    constructor(
        message: string,
        {
            httpStatus = null,
            cause,
        }: Partial<Pick<Answer, 'httpStatus'>> & ErrorOptions = {},
    ) {
        super(message, { cause });
        this.httpStatus = httpStatus;
    }
}
