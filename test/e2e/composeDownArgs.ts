// Removes a stack at once, with the anonymous volumes that the mongo image declares
export default ['down', '--volumes', '--timeout=0'];
