// For the plugins in CommonJS: require('../lib/CrawlerPlugin') gives the class itself
export {
    CrawlerPlugin,
    CrawlerPlugin as 'module.exports',
} from './CrawlerPlugin.ts';
