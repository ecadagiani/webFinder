/** The name that a robots.txt can use to give its own rules to webFinder */
const PRODUCT_TOKEN = 'webfinder';
// a site chooses the number of its rules and, with a redirection, the length of the path
const MAX_PATH_LENGTH = 2000;

export interface RobotsRule {
    /** start of a path, where * is any text, and $ at the end is the end of the path */
    pattern: string;
    isAllowed: boolean;
}

/**
 * Read a robots.txt, as described by https://www.rfc-editor.org/rfc/rfc9309.html
 * @return the rules for webFinder if the site has some, or else those for every crawler
 */
export function parseRobotsTxt(content: string): RobotsRule[] {
    const rulesByAgent = new Map<string, RobotsRule[]>();
    const agents = new Set<string>();
    let isInRules = false;

    for (const line of content.split(/[\r\n]+/)) {
        const [, name, value] = /^\s*([\w-]+)\s*:([^#]*)/.exec(line) ?? [];
        switch (name?.toLowerCase()) {
            case 'user-agent': {
                // several names in a row share the rules that follow
                if (isInRules) agents.clear();
                isInRules = false;
                const agent = getProductToken(value);
                if (![PRODUCT_TOKEN, '*'].includes(agent)) break;
                agents.add(agent);
                // without any rule, the agent can go everywhere
                if (!rulesByAgent.has(agent)) rulesByAgent.set(agent, []);
                break;
            }
            case 'allow':
            case 'disallow': {
                isInRules = true;
                const pattern = normalizePattern(value.trim());
                if (pattern === '') break; // "Disallow:" refuses nothing
                const isAllowed = name.toLowerCase() === 'allow';
                for (const agent of agents)
                    rulesByAgent.get(agent)!.push({ pattern, isAllowed });
            }
        }
    }
    return rulesByAgent.get(PRODUCT_TOKEN) ?? rulesByAgent.get('*') ?? [];
}

/**
 * The longest pattern wins, and the one that allows when two have the same length
 * @param path - of a url, with its query
 */
export function isPathAllowed(rules: RobotsRule[], path: string) {
    const normalizedPath = encodeCharacters(
        normalizePath(path.slice(0, MAX_PATH_LENGTH)),
        /[*$]/g,
    );
    let bestRule: RobotsRule = { pattern: '', isAllowed: true };
    for (const rule of rules) {
        const lengthGain = rule.pattern.length - bestRule.pattern.length;
        const isBetter = lengthGain > 0 || (lengthGain === 0 && rule.isAllowed);
        if (isBetter && matchesPattern(normalizedPath, rule.pattern))
            bestRule = rule;
    }
    return bestRule.isAllowed;
}

/**
 * @return in lower case, without the version that some files add
 */
function getProductToken(value: string) {
    const name = value.trim().toLowerCase();
    return /^[a-z_-]+/.exec(name)?.[0] ?? name;
}

function encodeCharacters(text: string, characters: RegExp) {
    return text.replace(
        characters,
        (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
    );
}

/**
 * In a pattern, * and the $ of the end are not characters of the path
 */
function normalizePattern(pattern: string) {
    return encodeCharacters(normalizePath(pattern), /\$(?!$)/g);
}

/**
 * One form for the characters that can be written with or without a percent-encoding
 */
function normalizePath(path: string) {
    const encodedPath = path.replace(/[^\x21-\x7e]+/g, encodeURIComponent);
    return encodeCharacters(encodedPath, /["'<>[\\\]^`{|}]/g).replace(
        /%[0-9a-f]{2}/gi,
        (code) => {
            const character = String.fromCharCode(
                Number.parseInt(code.slice(1), 16),
            );
            return /[\w.~-]/.test(character) ? character : code.toUpperCase();
        },
    );
}

/**
 * Without a regular expression: a site could write a pattern that takes it hours
 */
function matchesPattern(path: string, pattern: string) {
    const isWholePath = pattern.endsWith('$');
    const parts = (isWholePath ? pattern.slice(0, -1) : pattern).split('*');
    const [start, ...nextParts] = parts;
    if (!path.startsWith(start)) return false;
    if (isWholePath && nextParts.length === 0) return path === start;

    const end = isWholePath ? nextParts.pop()! : '';
    let position = start.length;
    for (const part of nextParts) {
        const index = path.indexOf(part, position);
        if (index === -1) return false;
        position = index + part.length;
    }
    return path.length - end.length >= position && path.endsWith(end);
}
