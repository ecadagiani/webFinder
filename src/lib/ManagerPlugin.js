// For the plugins in CommonJS: require('../lib/ManagerPlugin') gives the class itself
export {
    ManagerPlugin,
    ManagerPlugin as 'module.exports',
} from './ManagerPlugin.ts';
