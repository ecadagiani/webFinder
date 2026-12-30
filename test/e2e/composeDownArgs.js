// Removes a stack at once, with the anonymous volumes that the mongo image declares
module.exports = ['down', '--volumes', '--timeout=0'];
