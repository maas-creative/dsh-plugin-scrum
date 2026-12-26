import {randomUUID} from 'node:crypto';
import {roles} from './roles.mjs';
import {categories} from './categories.mjs';
import {saveModel,resolveWorkerRoute} from './models.mjs';
function declaresModel(catalog,route){return Array.isArray(catalog)&&catalog.length<=100&&catalog.some(provider=>provider?.provider===route.provider&&Array.isArray(provider.models)&&provider.models.length<=10000&&provider.models.some(model=>model?.id===route.model));}
// The caller must enforce master/session ownership before invoking this API.
// Native CLI validates actual provider capabilities; an available host catalog is
// checked independently before accepting the forwarded route declaration.
export function installNativeConfiguration(store,args,ownerSessionId,{hostCatalog}={}){
 if(typeof ownerSessionId!=='string'||!ownerSessionId||ownerSessionId.length>256)throw Error('Native installer owner session required');
 const route=resolveWorkerRoute();
 if(!declaresModel(args?.catalog,route))throw Error('Native installer catalog lacks required fixed model');
 if(hostCatalog!==undefined&&!declaresModel(hostCatalog,route))throw Error('Host provider catalog lacks required fixed model');
 return installNativeModels(store,hostCatalog??args.catalog,ownerSessionId);
}
export function installNativeModels(store,catalog,ownerSessionId){
 const defaultModel=resolveWorkerRoute();
 if(!declaresModel(catalog,defaultModel))throw Error('Configured native provider catalog lacks required default model');
 const backupKey='scrumInstallerBackup:'+ownerSessionId+':'+randomUUID();
 return store.tx(()=>{const previous=store.setting('workerModels',null);store.set(backupKey,{ownerSessionId,createdAt:new Date().toISOString(),workerModels:previous});if(!previous?.default)saveModel(store,{model:defaultModel},catalog);const addedRoles=Object.keys(roles).filter(role=>!previous?.roles?.[role]);for(const role of addedRoles){const route=resolveWorkerRoute({role});saveModel(store,{role,model:declaresModel(catalog,route)?route:defaultModel},catalog);}const addedCategories=Object.keys(categories).filter(category=>!previous?.categories?.[category]);for(const category of addedCategories)saveModel(store,{category,model:defaultModel},catalog);return {backupKey,categories:addedCategories,default:store.setting('workerModels',{}).default,roles:addedRoles,preservedCustomSettings:true,persisted:true,settingsKey:'workerModels'};});
}
